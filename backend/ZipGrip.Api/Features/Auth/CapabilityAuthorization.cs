using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Authorization.Policy;
using Microsoft.AspNetCore.Mvc;
using ZipGrip.Api.Data;

namespace ZipGrip.Api.Features.Auth;

public static class Capabilities
{
    public const string OrdersRead = "orders.read";
    public const string OrdersNote = "orders.note";
    public const string TicketsManage = "tickets.manage";
    public const string CustomersRead = "customers.read";
    public const string RefundsRequest = "refunds.request";

    public const string CatalogWrite = "catalog.write";
    public const string InventoryWrite = "inventory.write";
    public const string OrdersFulfill = "orders.fulfill";
    public const string BundlesManage = "bundles.manage";
    public const string StaffView = "staff.view";

    public const string UsersManage = "users.manage";
    public const string RolesManage = "roles.manage";
    public const string SettingsWrite = "settings.write";
    public const string AuditRead = "audit.read";

    public const string ClaimType = "cap";

    public static readonly IReadOnlyList<string> All =
    [
        OrdersRead,
        OrdersNote,
        TicketsManage,
        CustomersRead,
        RefundsRequest,
        CatalogWrite,
        InventoryWrite,
        OrdersFulfill,
        BundlesManage,
        StaffView,
        UsersManage,
        RolesManage,
        SettingsWrite,
        AuditRead
    ];

    public static readonly IReadOnlySet<string> ValidRoles =
        new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "customer",
            "support",
            "manager",
            "admin"
        };

    public static readonly IReadOnlySet<string> ValidStatuses =
        new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "active",
            "invited",
            "suspended"
        };

    private static readonly IReadOnlyList<string> SupportSet =
    [
        OrdersRead,
        OrdersNote,
        TicketsManage,
        CustomersRead,
        RefundsRequest
    ];

    private static readonly IReadOnlyList<string> ManagerSet =
    [
        ..SupportSet,
        CatalogWrite,
        InventoryWrite,
        OrdersFulfill,
        BundlesManage,
        StaffView
    ];

    private static readonly IReadOnlyList<string> AdminSet =
    [
        ..ManagerSet,
        UsersManage,
        RolesManage,
        SettingsWrite,
        AuditRead
    ];

    public static string[] GetRolePresetCapabilities(string? role) =>
        (role ?? "customer").ToLowerInvariant() switch
        {
            "support" => [..SupportSet],
            "manager" => [..ManagerSet],
            "admin" => [..AdminSet],
            _ => []
        };

    public static string[] ParseOverrides(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return [];
        try
        {
            var raw = JsonSerializer.Deserialize<string[]>(json) ?? [];
            return raw
                .Where(c => All.Contains(c, StringComparer.Ordinal))
                .Distinct(StringComparer.Ordinal)
                .ToArray();
        }
        catch
        {
            return [];
        }
    }

    public static string[] GetEffectiveCapabilities(User user)
    {
        if (string.Equals(user.Status, "suspended", StringComparison.OrdinalIgnoreCase))
        {
            return [];
        }

        var set = new HashSet<string>(GetRolePresetCapabilities(user.Role), StringComparer.Ordinal);
        foreach (var cap in ParseOverrides(user.CapabilityOverridesJson))
        {
            set.Add(cap);
        }
        return [..set];
    }
}

public sealed class CapabilityRequirement(string capability) : IAuthorizationRequirement
{
    public string Capability { get; } = capability;
}

public sealed class CapabilityAuthorizationHandler : AuthorizationHandler<CapabilityRequirement>
{
    protected override Task HandleRequirementAsync(
        AuthorizationHandlerContext context,
        CapabilityRequirement requirement)
    {
        if (context.User.Identity?.IsAuthenticated != true)
        {
            return Task.CompletedTask;
        }

        var status = context.User.FindFirst("status")?.Value;
        if (string.Equals(status, "suspended", StringComparison.OrdinalIgnoreCase))
        {
            return Task.CompletedTask;
        }

        if (context.User.Claims.Any(c =>
                c.Type == Capabilities.ClaimType &&
                string.Equals(c.Value, requirement.Capability, StringComparison.Ordinal)))
        {
            context.Succeed(requirement);
        }

        return Task.CompletedTask;
    }
}

/// <summary>
/// Returns RFC 7807 ProblemDetails payloads for authorization failures (403 Forbidden).
/// </summary>
public sealed class ProblemDetailsAuthorizationResultHandler : IAuthorizationMiddlewareResultHandler
{
    private readonly AuthorizationMiddlewareResultHandler _fallback = new();

    public async Task HandleAsync(
        RequestDelegate next,
        HttpContext context,
        AuthorizationPolicy policy,
        PolicyAuthorizationResult authorizeResult)
    {
        if (authorizeResult.Forbidden)
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsJsonAsync(
                new ProblemDetails
                {
                    Type = "https://tools.ietf.org/html/rfc9110#section-15.5.4",
                    Title = "Forbidden",
                    Status = StatusCodes.Status403Forbidden,
                    Detail = "Your account does not have the required capability to perform this action.",
                    Instance = context.Request.Path
                },
                options: null,
                contentType: "application/problem+json");
            return;
        }

        await _fallback.HandleAsync(next, context, policy, authorizeResult);
    }
}
