using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using ZipGrip.Api.Common;
using ZipGrip.Api.Data;

namespace ZipGrip.Api.Features.Tenants;

public sealed record FeatureFlagsDto(
    [property: JsonPropertyName("bundles_enabled")] bool BundlesEnabled,
    [property: JsonPropertyName("express_delivery_enabled")] bool ExpressDeliveryEnabled,
    [property: JsonPropertyName("companion_chat_enabled")] bool CompanionChatEnabled);

public sealed record DeliveryFeesDto(decimal InsideMetro, decimal OutsideMetro);

public sealed record TenantConfigDto(
    string Id,
    string Name,
    string RegionLabel,
    string CurrencyCode,
    string CurrencySymbol,
    string Announcement,
    DeliveryFeesDto DeliveryFees,
    FeatureFlagsDto Features);

public sealed class TenantEndpoints : IEndpoint
{
    public void Map(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/v1/tenants").WithTags("Tenants");

        group.MapGet("/", ListTenants)
            .WithName("listTenants")
            .WithSummary("List all storefront tenants and their capability flags")
            .Produces<TenantConfigDto[]>(StatusCodes.Status200OK)
            .CacheOutput("public-catalog");

        group.MapGet("/{tenantId}/config", GetTenantConfig)
            .WithName("getTenantConfig")
            .WithSummary("Get one tenant's storefront configuration and feature flags")
            .Produces<TenantConfigDto>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status404NotFound)
            .CacheOutput("public-catalog");
    }

    private static async Task<Ok<TenantConfigDto[]>> ListTenants(AppDbContext db, CancellationToken cancellationToken)
    {
        var tenants = await db.Tenants
            .AsNoTracking()
            .OrderBy(t => t.Id == "zipgrip-dhaka" ? 0 : 1)
            .ThenBy(t => t.Name)
            .ToListAsync(cancellationToken);

        return TypedResults.Ok(tenants.Select(ToDto).ToArray());
    }

    private static async Task<Results<Ok<TenantConfigDto>, ProblemHttpResult>> GetTenantConfig(
        string tenantId,
        AppDbContext db,
        CancellationToken cancellationToken)
    {
        var tenant = await db.Tenants
            .AsNoTracking()
            .FirstOrDefaultAsync(t => t.Id == tenantId, cancellationToken);

        return tenant is null
            ? TypedResults.Problem(
                title: "Tenant not found",
                detail: $"No storefront is configured for tenant '{tenantId}'.",
                statusCode: StatusCodes.Status404NotFound,
                type: "https://tools.ietf.org/html/rfc9110#section-15.5.5")
            : TypedResults.Ok(ToDto(tenant));
    }

    public static TenantConfigDto ToDto(Tenant tenant) => new(
        tenant.Id,
        tenant.Name,
        tenant.RegionLabel,
        tenant.CurrencyCode,
        tenant.CurrencySymbol,
        tenant.Announcement,
        new DeliveryFeesDto(tenant.InsideMetroFee, tenant.OutsideMetroFee),
        new FeatureFlagsDto(
            tenant.BundlesEnabled,
            tenant.ExpressDeliveryEnabled,
            tenant.CompanionChatEnabled));
}
