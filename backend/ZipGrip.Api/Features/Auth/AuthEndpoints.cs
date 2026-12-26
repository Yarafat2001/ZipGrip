using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using FluentValidation;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using ZipGrip.Api.Common;
using ZipGrip.Api.Data;

namespace ZipGrip.Api.Features.Auth;

public sealed class AuthEndpoints : IEndpoint
{
    public void Map(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/v1/auth").WithTags("Auth");

        group.MapPost("/register", Register)
            .WithName("register")
            .WithSummary("Create a customer account and start an authenticated session")
            .WithTenantHeader()
            .Produces<AuthSessionDto>(StatusCodes.Status201Created)
            .ProducesValidationProblem()
            .ProducesProblem(StatusCodes.Status409Conflict)
            .RequireRateLimiting("auth");

        group.MapPost("/login", Login)
            .WithName("login")
            .WithSummary("Sign in with email and password; returns a short-lived JWT and sets an HttpOnly refresh cookie")
            .WithTenantHeader()
            .Produces<AuthSessionDto>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .ProducesProblem(StatusCodes.Status401Unauthorized)
            .RequireRateLimiting("auth");

        group.MapPost("/refresh", Refresh)
            .WithName("refresh")
            .WithSummary("Rotate the refresh cookie and issue a fresh JWT access token")
            .WithTenantHeader()
            .Produces<AuthSessionDto>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status401Unauthorized)
            .RequireRateLimiting("auth");

        group.MapPost("/logout", Logout)
            .WithName("logout")
            .WithSummary("Revoke the active refresh token and clear the auth cookie")
            .WithTenantHeader()
            .Produces(StatusCodes.Status204NoContent)
            .RequireRateLimiting("auth");

        group.MapGet("/me", GetMe)
            .WithName("getMe")
            .WithSummary("Return the signed-in user's profile from the JWT access token")
            .RequireAuthorization()
            .Produces<UserProfileDto>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status401Unauthorized);
    }

    private static async Task<Results<Created<AuthSessionDto>, ValidationProblem, ProblemHttpResult>> Register(
        RegisterRequest request,
        HttpContext httpContext,
        ITenantContext tenantContext,
        AppDbContext db,
        IValidator<RegisterRequest> validator,
        AuthSessionService sessions,
        IPasswordHasher passwordHasher,
        CancellationToken cancellationToken)
    {
        var errors = await validator.ValidateToErrorsAsync(request, cancellationToken);
        if (errors is not null)
        {
            return TypedResults.ValidationProblem(errors);
        }

        var email = request.Email.Trim().ToLowerInvariant();
        if (await db.Users.AnyAsync(u => u.Email == email, cancellationToken))
        {
            return TypedResults.Problem(
                title: "Email already registered",
                detail: "An account with this email address already exists. Sign in instead.",
                statusCode: StatusCodes.Status409Conflict,
                type: "https://tools.ietf.org/html/rfc9110#section-15.5.10");
        }

        var user = new User
        {
            Id = $"usr_{Guid.NewGuid():N}",
            FullName = request.FullName.Trim(),
            Email = email,
            PasswordHash = passwordHasher.Hash(request.Password),
            CreatedAtUtc = DateTime.UtcNow
        };
        db.Users.Add(user);

        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException)
        {
            return TypedResults.Problem(
                title: "Email already registered",
                detail: "An account with this email address already exists. Sign in instead.",
                statusCode: StatusCodes.Status409Conflict,
                type: "https://tools.ietf.org/html/rfc9110#section-15.5.10");
        }

        var session = await sessions.IssueAsync(user, tenantContext.TenantId, httpContext, cancellationToken);
        return TypedResults.Created("/api/v1/auth/me", session);
    }

    private static async Task<Results<Ok<AuthSessionDto>, ValidationProblem, ProblemHttpResult>> Login(
        LoginRequest request,
        HttpContext httpContext,
        ITenantContext tenantContext,
        AppDbContext db,
        IValidator<LoginRequest> validator,
        AuthSessionService sessions,
        IPasswordHasher passwordHasher,
        CancellationToken cancellationToken)
    {
        var errors = await validator.ValidateToErrorsAsync(request, cancellationToken);
        if (errors is not null)
        {
            return TypedResults.ValidationProblem(errors);
        }

        var email = request.Email.Trim().ToLowerInvariant();
        var user = await db.Users.FirstOrDefaultAsync(u => u.Email == email, cancellationToken);
        if (user is null || !passwordHasher.Verify(request.Password, user.PasswordHash))
        {
            return TypedResults.Problem(
                title: "Invalid email or password",
                detail: "The email address or password you entered is incorrect.",
                statusCode: StatusCodes.Status401Unauthorized,
                type: "https://tools.ietf.org/html/rfc9110#section-15.5.2");
        }

        if (string.Equals(user.Status, "suspended", StringComparison.OrdinalIgnoreCase))
        {
            return TypedResults.Problem(
                title: "Account suspended",
                detail: "This account has been suspended. Please contact a store administrator.",
                statusCode: StatusCodes.Status403Forbidden,
                type: "https://tools.ietf.org/html/rfc9110#section-15.5.4");
        }

        if (string.Equals(user.Status, "invited", StringComparison.OrdinalIgnoreCase))
        {
            user.Status = "active";
            await db.SaveChangesAsync(cancellationToken);
        }

        var session = await sessions.IssueAsync(user, tenantContext.TenantId, httpContext, cancellationToken);
        return TypedResults.Ok(session);
    }

    private static async Task<Results<Ok<AuthSessionDto>, ProblemHttpResult>> Refresh(
        HttpContext httpContext,
        ITenantContext tenantContext,
        AuthSessionService sessions,
        IOptions<JwtOptions> options,
        CancellationToken cancellationToken)
    {
        var refreshToken = httpContext.Request.Cookies[options.Value.RefreshCookieName];
        var session = await sessions.RotateAsync(refreshToken, tenantContext.TenantId, httpContext, cancellationToken);
        if (session is null)
        {
            sessions.ClearRefreshCookie(httpContext);
            return TypedResults.Problem(
                title: "Session expired",
                detail: "The refresh token is missing, expired, or has already been used. Sign in again.",
                statusCode: StatusCodes.Status401Unauthorized,
                type: "https://tools.ietf.org/html/rfc9110#section-15.5.2");
        }

        return TypedResults.Ok(session);
    }

    private static async Task<NoContent> Logout(
        HttpContext httpContext,
        AuthSessionService sessions,
        IOptions<JwtOptions> options,
        CancellationToken cancellationToken)
    {
        var refreshToken = httpContext.Request.Cookies[options.Value.RefreshCookieName];
        await sessions.RevokeAsync(refreshToken, cancellationToken);
        sessions.ClearRefreshCookie(httpContext);
        return TypedResults.NoContent();
    }

    private static async Task<Results<Ok<UserProfileDto>, ProblemHttpResult>> GetMe(
        ClaimsPrincipal principal,
        AppDbContext db,
        CancellationToken cancellationToken)
    {
        var userId = principal.FindFirstValue(JwtRegisteredClaimNames.Sub);
        var user = userId is null
            ? null
            : await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == userId, cancellationToken);

        return user is null
            ? TypedResults.Problem(
                title: "Account not found",
                detail: "The authenticated account no longer exists.",
                statusCode: StatusCodes.Status401Unauthorized,
                type: "https://tools.ietf.org/html/rfc9110#section-15.5.2")
            : TypedResults.Ok(new UserProfileDto(
                user.Id,
                user.FullName,
                user.Email,
                user.Role,
                user.Status,
                Capabilities.GetEffectiveCapabilities(user)));
    }
}
