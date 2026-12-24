using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Hybrid;
using ZipGrip.Api.Data;

namespace ZipGrip.Api.Common;

public interface ITenantContext
{
    string TenantId { get; }
    bool IsResolved { get; }
    void SetTenant(string tenantId);
}

public sealed class TenantContext : ITenantContext
{
    public string TenantId { get; private set; } = string.Empty;
    public bool IsResolved { get; private set; }

    public void SetTenant(string tenantId)
    {
        TenantId = tenantId;
        IsResolved = true;
    }
}

/// <summary>
/// Resolves and validates the tenant for every tenant-scoped API request.
/// Tenant config and tenant discovery endpoints resolve directly from the route.
/// </summary>
public sealed class TenantResolutionMiddleware(RequestDelegate next)
{
    private const string TenantHeader = "X-Tenant-Id";

    public async Task InvokeAsync(
        HttpContext context,
        ITenantContext tenantContext,
        AppDbContext db,
        HybridCache cache)
    {
        var cancellationToken = context.RequestAborted;
        var path = context.Request.Path;

        if (!path.StartsWithSegments("/api/v1"))
        {
            await next(context);
            return;
        }

        var segments = path.Value?.Split('/', StringSplitOptions.RemoveEmptyEntries) ?? [];
        string? tenantId;

        // Path shape: /api/v1/tenants[/{tenantId}/config] -> ["api", "v1", "tenants", ...]
        if (segments.Length >= 3 && segments[2].Equals("tenants", StringComparison.OrdinalIgnoreCase))
        {
            // GET /api/v1/tenants is tenant-agnostic. GET /api/v1/tenants/{tenantId}/config uses the route id.
            if (segments.Length >= 5 && segments[4].Equals("config", StringComparison.OrdinalIgnoreCase))
            {
                tenantId = segments[3];
            }
            else
            {
                await next(context);
                return;
            }
        }
        else
        {
            tenantId = context.Request.Headers[TenantHeader].FirstOrDefault()?.Trim();
            if (string.IsNullOrWhiteSpace(tenantId))
            {
                await WriteProblemAsync(
                    context,
                    StatusCodes.Status400BadRequest,
                    "Tenant header required",
                    $"The {TenantHeader} header is required for this endpoint.",
                    cancellationToken);
                return;
            }
        }

        if (tenantId.Length > 64 || !tenantId.All(c => char.IsLetterOrDigit(c) || c is '-' or '_'))
        {
            await WriteProblemAsync(
                context,
                StatusCodes.Status400BadRequest,
                "Invalid tenant",
                "The supplied tenant identifier is not valid.",
                cancellationToken);
            return;
        }

        var exists = await cache.GetOrCreateAsync(
            $"tenant-exists:{tenantId}",
            async ct => await db.Tenants.AsNoTracking().AnyAsync(t => t.Id == tenantId, ct),
            cancellationToken: cancellationToken);

        if (!exists)
        {
            await WriteProblemAsync(
                context,
                StatusCodes.Status404NotFound,
                "Tenant not found",
                $"No storefront is configured for tenant '{tenantId}'.",
                cancellationToken);
            return;
        }

        tenantContext.SetTenant(tenantId);
        await next(context);
    }

    private static async Task WriteProblemAsync(
        HttpContext context,
        int statusCode,
        string title,
        string detail,
        CancellationToken cancellationToken)
    {
        context.Response.StatusCode = statusCode;
        await context.Response.WriteAsJsonAsync(
            new
            {
                type = $"https://httpstatuses.io/{statusCode}",
                title,
                status = statusCode,
                detail,
                traceId = context.TraceIdentifier
            },
            options: null,
            contentType: "application/problem+json",
            cancellationToken: cancellationToken);
    }
}
