using System.Text;
using System.Threading.RateLimiting;
using FluentValidation;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Hybrid;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;
using ZipGrip.Api.Common;
using ZipGrip.Api.Data;
using ZipGrip.Api.Features.Admin;
using ZipGrip.Api.Features.Auth;
using ZipGrip.Api.Features.Cart;
using ZipGrip.Api.Features.Orders;

var builder = WebApplication.CreateBuilder(args);

// ---------------------------------------------------------------------------
// Configuration & options
// ---------------------------------------------------------------------------
var jwtOptions = builder.Configuration.GetSection(JwtOptions.SectionName).Get<JwtOptions>() ?? new JwtOptions();
if (string.IsNullOrWhiteSpace(jwtOptions.SigningKey) || Encoding.UTF8.GetByteCount(jwtOptions.SigningKey) < 32)
{
    throw new InvalidOperationException(
        "Jwt:SigningKey must be configured with at least 32 bytes. Set it via user secrets, environment variables (Jwt__SigningKey), or appsettings.Development.json.");
}

builder.Services.Configure<JwtOptions>(builder.Configuration.GetSection(JwtOptions.SectionName));

var connectionString = builder.Configuration.GetConnectionString("Default") ?? "Data Source=zipgrip.db";
var redisConnection = builder.Configuration["Redis:ConnectionString"];
var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? ["http://localhost:3000"];
var authPermitLimit = builder.Configuration.GetValue("RateLimiting:AuthPermitLimit", 20);
var checkoutPermitLimit = builder.Configuration.GetValue("RateLimiting:CheckoutPermitLimit", 10);
var cartPermitLimit = builder.Configuration.GetValue("RateLimiting:CartPermitLimit", 120);

// ---------------------------------------------------------------------------
// Data, caching, and application services
// ---------------------------------------------------------------------------
builder.Services.AddDbContext<AppDbContext>(options => options.UseSqlite(connectionString));

if (!string.IsNullOrWhiteSpace(redisConnection))
{
    builder.Services.AddStackExchangeRedisCache(options =>
    {
        options.Configuration = redisConnection;
        options.InstanceName = "zipgrip:";
    });
}

// HybridCache uses the registered IDistributedCache (Redis when configured) and an in-process L1 cache.
builder.Services.AddHybridCache(options =>
{
    options.DefaultEntryOptions = new HybridCacheEntryOptions
    {
        Expiration = TimeSpan.FromMinutes(5),
        LocalCacheExpiration = TimeSpan.FromMinutes(1)
    };
});

builder.Services.AddScoped<ITenantContext, TenantContext>();
builder.Services.AddScoped<IPasswordHasher, PasswordHasher>();
builder.Services.AddSingleton<JwtTokenService>();
builder.Services.AddScoped<AuthSessionService>();
builder.Services.AddScoped<IValidator<CreateOrderRequest>, CreateOrderRequestValidator>();
builder.Services.AddScoped<IValidator<UpdateCartRequest>, UpdateCartRequestValidator>();
builder.Services.AddScoped<IValidator<LoginRequest>, LoginRequestValidator>();
builder.Services.AddScoped<IValidator<RegisterRequest>, RegisterRequestValidator>();
builder.Services.AddScoped<IValidator<CreateTeamUserRequest>, CreateTeamUserRequestValidator>();
builder.Services.AddScoped<IValidator<UpdateTeamUserRequest>, UpdateTeamUserRequestValidator>();
builder.Services.AddScoped<IValidator<AdjustStockRequest>, AdjustStockRequestValidator>();
builder.Services.AddSingleton<IAuthorizationHandler, CapabilityAuthorizationHandler>();
builder.Services.AddSingleton<IAuthorizationMiddlewareResultHandler, ProblemDetailsAuthorizationResultHandler>();

builder.Services.AddProblemDetails();

// ---------------------------------------------------------------------------
// Compression: Brotli + Gzip for JSON, problem details, and static text assets
// ---------------------------------------------------------------------------
builder.Services.AddResponseCompression(options =>
{
    options.EnableForHttps = true;
    options.Providers.Add<Microsoft.AspNetCore.ResponseCompression.BrotliCompressionProvider>();
    options.Providers.Add<Microsoft.AspNetCore.ResponseCompression.GzipCompressionProvider>();
    options.MimeTypes =
        Microsoft.AspNetCore.ResponseCompression.ResponseCompressionDefaults.MimeTypes.Concat(
            ["application/json", "application/problem+json", "application/javascript", "text/javascript"]);
});
builder.Services.Configure<Microsoft.AspNetCore.ResponseCompression.BrotliCompressionProviderOptions>(options =>
{
    options.Level = System.IO.Compression.CompressionLevel.Fastest;
});

// ---------------------------------------------------------------------------
// Output caching for public catalog reads (vary by tenant + query string)
// ---------------------------------------------------------------------------
builder.Services.AddOutputCache(options =>
{
    options.AddPolicy("public-catalog", policy => policy
        .Expire(TimeSpan.FromSeconds(60))
        .SetVaryByHeader("X-Tenant-Id")
        .SetVaryByQuery("*")
        .Tag("catalog"));
});

// ---------------------------------------------------------------------------
// Security: strict CORS, rate limiting, JWT bearer authentication
// ---------------------------------------------------------------------------
builder.Services.AddCors(options =>
{
    options.AddPolicy("Spa", policy => policy
        .WithOrigins(allowedOrigins)
        .WithMethods("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS")
        .WithHeaders("Content-Type", "Accept", "Authorization", "X-Tenant-Id", "X-Cart-Id")
        .WithExposedHeaders("Location", "Retry-After")
        .AllowCredentials());
});

builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.OnRejected = async (context, cancellationToken) =>
    {
        if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
        {
            context.HttpContext.Response.Headers.RetryAfter = Math.Ceiling(retryAfter.TotalSeconds).ToString(System.Globalization.CultureInfo.InvariantCulture);
        }

        context.HttpContext.Response.StatusCode = StatusCodes.Status429TooManyRequests;
        await context.HttpContext.Response.WriteAsJsonAsync(
            new ProblemDetails
            {
                Type = "https://tools.ietf.org/html/rfc6585#section-4",
                Title = "Too many requests",
                Status = StatusCodes.Status429TooManyRequests,
                Detail = "Please wait a moment before trying again.",
                Instance = context.HttpContext.Request.Path
            },
            options: null,
            contentType: "application/problem+json",
            cancellationToken: cancellationToken);
    };

    options.AddPolicy("auth", httpContext => RateLimitPartition.GetFixedWindowLimiter(
        PartitionKey(httpContext),
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = Math.Max(1, authPermitLimit),
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0,
            AutoReplenishment = true
        }));

    options.AddPolicy("checkout", httpContext => RateLimitPartition.GetFixedWindowLimiter(
        PartitionKey(httpContext),
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = Math.Max(1, checkoutPermitLimit),
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0,
            AutoReplenishment = true
        }));

    options.AddPolicy("cart", httpContext => RateLimitPartition.GetFixedWindowLimiter(
        PartitionKey(httpContext),
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = Math.Max(1, cartPermitLimit),
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0,
            AutoReplenishment = true
        }));
});

builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.MapInboundClaims = false;
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuer = jwtOptions.Issuer,
            ValidateAudience = true,
            ValidAudience = jwtOptions.Audience,
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtOptions.SigningKey)),
            ValidateLifetime = true,
            ClockSkew = TimeSpan.FromSeconds(30),
            NameClaimType = "sub"
        };
        options.Events = new JwtBearerEvents
        {
            OnChallenge = async context =>
            {
                context.HandleResponse();
                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                await context.Response.WriteAsJsonAsync(new ProblemDetails
                {
                    Type = "https://tools.ietf.org/html/rfc9110#section-15.5.2",
                    Title = "Unauthorized",
                    Status = StatusCodes.Status401Unauthorized,
                    Detail = "A valid bearer access token is required.",
                    Instance = context.Request.Path
                },
                options: null,
                contentType: "application/problem+json");
            }
        };
    });
builder.Services.AddAuthorization(options =>
{
    foreach (var capability in Capabilities.All)
    {
        options.AddPolicy(capability, policy => policy.Requirements.Add(new CapabilityRequirement(capability)));
    }
});

// ---------------------------------------------------------------------------
// Health checks & OpenAPI
// ---------------------------------------------------------------------------
builder.Services.AddHealthChecks()
    .AddDbContextCheck<AppDbContext>("database", tags: ["ready"]);

builder.Services.AddOpenApi(options =>
{
    options.AddDocumentTransformer((document, _, _) =>
    {
        document.Info = new OpenApiInfo
        {
            Title = "ZipGrip Storefront API",
            Version = "1.0.0",
            Description =
                "ASP.NET Core Minimal API for the ZipGrip multi-tenant storefront. Uses vertical slice endpoints, TypedResults, " +
                "FluentValidation ValidationProblemDetails (RFC 7807/9457), EF Core tenant query filters, and capability flags."
        };
        document.Components ??= new OpenApiComponents();
        document.Components.SecuritySchemes["Bearer"] = new OpenApiSecurityScheme
        {
            Type = SecuritySchemeType.Http,
            Scheme = "bearer",
            BearerFormat = "JWT",
            In = ParameterLocation.Header,
            Name = "Authorization",
            Description = "Short-lived JWT access token returned by /api/v1/auth/login, /register, and /refresh."
        };
        return Task.CompletedTask;
    });
    options.AddOperationTransformer<ZipGripOperationTransformer>();
});

var app = builder.Build();

// Create the SQLite schema and idempotent seed data on startup.
await using (var scope = app.Services.CreateAsyncScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    var passwordHasher = scope.ServiceProvider.GetRequiredService<IPasswordHasher>();
    await SeedData.InitializeAsync(db, passwordHasher);
}

// ---------------------------------------------------------------------------
// Middleware pipeline
// ---------------------------------------------------------------------------
app.UseExceptionHandler();
app.UseStatusCodePages();

app.Use(async (context, next) =>
{
    var headers = context.Response.Headers;
    headers["X-Content-Type-Options"] = "nosniff";
    headers["X-Frame-Options"] = "DENY";
    headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=()";
    headers["Cross-Origin-Opener-Policy"] = "same-origin";
    headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
    headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
    await next();
});

if (builder.Configuration.GetValue("Security:UseHttpsRedirection", false))
{
    app.UseHttpsRedirection();
}

app.UseResponseCompression();
app.UseCors("Spa");
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
app.UseMiddleware<TenantResolutionMiddleware>();
app.UseOutputCache();

app.MapOpenApi("/openapi/{documentName}.json");

app.MapHealthChecks("/health/live", new HealthCheckOptions { Predicate = _ => false })
    .AllowAnonymous()
    .ExcludeFromDescription();
app.MapHealthChecks("/health/ready", new HealthCheckOptions { Predicate = registration => registration.Tags.Contains("ready") })
    .AllowAnonymous()
    .ExcludeFromDescription();

var endpointTypes = typeof(Program).Assembly
    .GetTypes()
    .Where(type => !type.IsAbstract && !type.IsInterface && typeof(IEndpoint).IsAssignableFrom(type))
    .OrderBy(type => type.Name, StringComparer.Ordinal);

foreach (var endpointType in endpointTypes)
{
    var endpoint = (IEndpoint)Activator.CreateInstance(endpointType)!;
    endpoint.Map(app);
}

app.Run();

static string PartitionKey(HttpContext httpContext) =>
    httpContext.Connection.RemoteIpAddress?.ToString() ?? "local";

public partial class Program;
