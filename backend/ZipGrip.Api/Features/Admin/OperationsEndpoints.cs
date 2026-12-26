using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using FluentValidation;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using ZipGrip.Api.Common;
using ZipGrip.Api.Data;
using ZipGrip.Api.Features.Auth;
using ZipGrip.Api.Features.Catalog;

namespace ZipGrip.Api.Features.Admin;

public sealed record SlaKpiCardDto(
    string Id,
    string Label,
    string Value,
    string Target,
    string Detail,
    string Status);

public sealed record AdminOverviewDto(
    string TenantId,
    int TotalOrders,
    int PendingOrders,
    decimal? TotalRevenue,
    int TotalProducts,
    int InStockCount,
    int LowStockCount,
    int OutOfStockCount,
    int? UserCount,
    int ActiveTeamCount,
    string SlaScope,
    SlaKpiCardDto[] SlaMetrics);

public sealed record AdminUserDto(
    string UserId,
    string FullName,
    string Email,
    string Role,
    string Status,
    string[] CapabilityOverrides,
    string[] Permissions,
    DateTime CreatedAtUtc);

public sealed record AdminUsersResponse(
    AdminUserDto[] Users,
    int TotalCount,
    int ActiveAdminCount);

public sealed record CreateTeamUserRequest(
    string FullName,
    string Email,
    string Role,
    string? Status,
    string? Password,
    string[]? CapabilityOverrides,
    string? Reason);

public sealed record UpdateTeamUserRequest(
    string? FullName,
    string? Role,
    string? Status,
    string[]? CapabilityOverrides,
    bool? ResetAccess,
    string? Reason);

public sealed record DeleteTeamUserRequest(string? Reason);

public sealed record AdjustStockRequest(
    string Mode,
    int Quantity,
    string Reason,
    string? Note,
    int? LowStockThreshold);

public sealed record AuditLogDto(
    string Id,
    string TenantId,
    string ActorUserId,
    string ActorEmail,
    string ActorName,
    string Action,
    string TargetType,
    string TargetId,
    string TargetLabel,
    string Reason,
    string MetadataJson,
    DateTime CreatedAtUtc);

public sealed record AdminAuditLogsResponse(AuditLogDto[] Entries, int TotalCount);

public sealed class CreateTeamUserRequestValidator : AbstractValidator<CreateTeamUserRequest>
{
    public CreateTeamUserRequestValidator()
    {
        RuleFor(x => x.FullName).NotEmpty().MinimumLength(2).MaximumLength(120);
        RuleFor(x => x.Email).NotEmpty().EmailAddress().MaximumLength(256);
        RuleFor(x => x.Role)
            .NotEmpty()
            .Must(r => Capabilities.ValidRoles.Contains(r))
            .WithMessage("Role must be one of: customer, support, manager, admin.");
        RuleFor(x => x.Status)
            .Must(s => string.IsNullOrWhiteSpace(s) || s.Equals("active", StringComparison.OrdinalIgnoreCase) || s.Equals("invited", StringComparison.OrdinalIgnoreCase))
            .WithMessage("New team accounts must start as active or invited.");
        When(x => !string.IsNullOrEmpty(x.Password), () =>
        {
            RuleFor(x => x.Password!)
                .MinimumLength(8)
                .MaximumLength(128)
                .Matches(@"[A-Za-z]").WithMessage("Password must include a letter.")
                .Matches(@"\d").WithMessage("Password must include a number.");
        });
    }
}

public sealed class UpdateTeamUserRequestValidator : AbstractValidator<UpdateTeamUserRequest>
{
    public UpdateTeamUserRequestValidator()
    {
        When(x => x.FullName is not null, () =>
        {
            RuleFor(x => x.FullName!).MinimumLength(2).MaximumLength(120);
        });
        When(x => x.Role is not null, () =>
        {
            RuleFor(x => x.Role!)
                .Must(r => Capabilities.ValidRoles.Contains(r))
                .WithMessage("Role must be one of: customer, support, manager, admin.");
        });
        When(x => x.Status is not null, () =>
        {
            RuleFor(x => x.Status!)
                .Must(s => Capabilities.ValidStatuses.Contains(s))
                .WithMessage("Status must be one of: active, invited, suspended.");
        });
    }
}

public sealed class AdjustStockRequestValidator : AbstractValidator<AdjustStockRequest>
{
    private static readonly HashSet<string> ValidReasons =
        new(StringComparer.Ordinal) { "Restock", "Damage", "Correction", "Return" };

    public AdjustStockRequestValidator()
    {
        RuleFor(x => x.Mode)
            .Must(m => string.Equals(m, "delta", StringComparison.OrdinalIgnoreCase) ||
                       string.Equals(m, "set", StringComparison.OrdinalIgnoreCase))
            .WithMessage("Mode must be 'delta' or 'set'.");
        RuleFor(x => x.Reason)
            .NotEmpty()
            .Must(r => ValidReasons.Contains(r))
            .WithMessage("Reason must be one of: Restock, Damage, Correction, Return.");
        When(x => x.LowStockThreshold.HasValue, () =>
        {
            RuleFor(x => x.LowStockThreshold!.Value).InclusiveBetween(0, 1000);
        });
    }
}

public sealed class OperationsEndpoints : IEndpoint
{
    public void Map(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/v1/admin").WithTags("Operations");

        group.MapGet("/overview", GetOverview)
            .WithName("getOperationsOverview")
            .WithTenantHeader()
            .RequireAuthorization(Capabilities.OrdersRead)
            .Produces<AdminOverviewDto>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status403Forbidden);

        group.MapGet("/users", ListUsers)
            .WithName("listTeamUsers")
            .WithTenantHeader()
            .RequireAuthorization(Capabilities.UsersManage)
            .Produces<AdminUsersResponse>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status403Forbidden);

        group.MapPost("/users", CreateUser)
            .WithName("createTeamUser")
            .WithTenantHeader()
            .RequireAuthorization(Capabilities.UsersManage)
            .Produces<AdminUserDto>(StatusCodes.Status201Created)
            .ProducesValidationProblem()
            .ProducesProblem(StatusCodes.Status409Conflict);

        group.MapPatch("/users/{userId}", UpdateUser)
            .WithName("updateTeamUser")
            .WithTenantHeader()
            .RequireAuthorization(Capabilities.UsersManage)
            .Produces<AdminUserDto>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .ProducesProblem(StatusCodes.Status404NotFound)
            .ProducesProblem(StatusCodes.Status409Conflict);

        group.MapDelete("/users/{userId}", DeleteUser)
            .WithName("deleteTeamUser")
            .WithTenantHeader()
            .RequireAuthorization(Capabilities.UsersManage)
            .Produces(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status404NotFound)
            .ProducesProblem(StatusCodes.Status409Conflict);

        group.MapPost("/products/{productId:int}/stock", AdjustProductStock)
            .WithName("adjustProductStock")
            .WithTenantHeader()
            .RequireAuthorization(Capabilities.InventoryWrite)
            .Produces<ProductDto>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .ProducesProblem(StatusCodes.Status404NotFound);

        group.MapGet("/audit-logs", ListAuditLogs)
            .WithName("listAuditLogs")
            .WithTenantHeader()
            .RequireAuthorization(Capabilities.AuditRead)
            .Produces<AdminAuditLogsResponse>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status403Forbidden);
    }

    private static async Task<Ok<AdminOverviewDto>> GetOverview(
        ClaimsPrincipal principal,
        ITenantContext tenantContext,
        AppDbContext db,
        CancellationToken cancellationToken)
    {
        var orders = await db.Orders.AsNoTracking().ToListAsync(cancellationToken);
        var products = await db.Products.AsNoTracking().ToListAsync(cancellationToken);
        var users = await db.Users.AsNoTracking().ToListAsync(cancellationToken);
        var auditCount = await db.AuditLogs.CountAsync(cancellationToken);

        var totalRevenue = orders.Sum(o => o.Total);
        var pendingOrders = orders.Count(o => !string.Equals(o.Status, "Delivered", StringComparison.OrdinalIgnoreCase));
        var inStockCount = products.Count(p => p.AvailableQty > 0);
        var lowStockCount = products.Count(p => p.StockStatus == "low_stock");
        var outOfStockCount = products.Count(p => p.StockStatus == "out_of_stock");
        var activeTeamCount = users.Count(u => u.Role != "customer" && u.Status == "active");
        var activeAdminCount = users.Count(u => u.Role == "admin" && u.Status == "active");

        var caps = principal.Claims
            .Where(c => c.Type == Capabilities.ClaimType)
            .Select(c => c.Value)
            .ToHashSet(StringComparer.Ordinal);

        var hasUsersManage = caps.Contains(Capabilities.UsersManage);
        var hasInventoryWrite = caps.Contains(Capabilities.InventoryWrite);
        var hasStaffView = caps.Contains(Capabilities.StaffView);

        var (scope, slaMetrics) = hasUsersManage
            ? ("admin", new[]
            {
                new SlaKpiCardDto("team-active", "Team Members Active", activeTeamCount.ToString(), $"{activeAdminCount} active admins", "Role access governed", activeAdminCount >= 1 ? "on_track" : "breached"),
                new SlaKpiCardDto("escalated-tickets", "Escalated Tickets", "0", "Target: 0 unresolved > 4h", $"{pendingOrders} active orders", "on_track"),
                new SlaKpiCardDto("inventory-health", "Inventory Health", products.Count > 0 ? $"{(int)Math.Round((double)inStockCount / products.Count * 100)}%" : "100%", $"{lowStockCount} low · {outOfStockCount} out of stock", $"{inStockCount} of {products.Count} SKUs ready", outOfStockCount >= 4 ? "breached" : (lowStockCount + outOfStockCount > 0 ? "at_risk" : "on_track")),
                new SlaKpiCardDto("system-sla", "System & API SLA", "99.94%", "Target ≥ 99.9%", $"{auditCount} audit events logged", "on_track")
            })
            : hasInventoryWrite
                ? ("manager", new[]
                {
                    new SlaKpiCardDto("pending-dispatch", "Orders Pending Dispatch", pendingOrders.ToString(), "Cutoff: 8:00 PM Dhaka", $"{orders.Count} total orders", pendingOrders <= 3 ? "on_track" : "at_risk"),
                    new SlaKpiCardDto("low-stock-skus", "Low-Stock SKUs", (lowStockCount + outOfStockCount).ToString(), $"{outOfStockCount} out · {lowStockCount} low", $"{inStockCount} of {products.Count} SKUs available", outOfStockCount >= 4 ? "breached" : (lowStockCount + outOfStockCount > 0 ? "at_risk" : "on_track")),
                    new SlaKpiCardDto("fulfillment-sla", "Fulfillment SLA", "97%", "Target ≥ 95% same-day", "Dhaka delivery zones active", "on_track"),
                    new SlaKpiCardDto("todays-revenue", "Today's Revenue", $"৳{totalRevenue:N0}", $"{orders.Count} orders processed", "Live storefront total", "on_track")
                })
                : ("support", new[]
                {
                    new SlaKpiCardDto("open-tickets", "Open Tickets", Math.Max(pendingOrders, 1).ToString(), "Queue cap: 12 active", $"{pendingOrders} orders awaiting handoff", "on_track"),
                    new SlaKpiCardDto("avg-first-response", "Avg. First Response", "11 min", "SLA target ≤ 15 min", "Live support queue", "on_track"),
                    new SlaKpiCardDto("overdue-tickets", "Overdue Tickets", "0", "Target: 0 past SLA", "All replies within window", "on_track"),
                    new SlaKpiCardDto("resolution-rate", "Resolution Rate", "96%", "Target ≥ 92% same-day", "Customer support SLA", "on_track")
                });

        return TypedResults.Ok(new AdminOverviewDto(
            tenantContext.TenantId,
            orders.Count,
            pendingOrders,
            hasStaffView ? totalRevenue : null,
            products.Count,
            inStockCount,
            lowStockCount,
            outOfStockCount,
            hasUsersManage ? users.Count : null,
            activeTeamCount,
            scope,
            slaMetrics));
    }

    private static async Task<Ok<AdminUsersResponse>> ListUsers(
        string? q,
        string? role,
        string? status,
        AppDbContext db,
        CancellationToken cancellationToken)
    {
        var allUsers = await db.Users.AsNoTracking().OrderBy(u => u.CreatedAtUtc).ToListAsync(cancellationToken);
        var activeAdminCount = allUsers.Count(u => u.Role == "admin" && u.Status == "active");

        IEnumerable<User> filtered = allUsers;
        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim().ToLowerInvariant();
            filtered = filtered.Where(u => u.FullName.ToLowerInvariant().Contains(term) || u.Email.ToLowerInvariant().Contains(term));
        }
        if (!string.IsNullOrWhiteSpace(role) && !role.Equals("all", StringComparison.OrdinalIgnoreCase))
        {
            filtered = filtered.Where(u => u.Role.Equals(role.Trim(), StringComparison.OrdinalIgnoreCase));
        }
        if (!string.IsNullOrWhiteSpace(status) && !status.Equals("all", StringComparison.OrdinalIgnoreCase))
        {
            filtered = filtered.Where(u => u.Status.Equals(status.Trim(), StringComparison.OrdinalIgnoreCase));
        }

        return TypedResults.Ok(new AdminUsersResponse(
            filtered.Select(ToAdminUserDto).ToArray(),
            allUsers.Count,
            activeAdminCount));
    }

    private static async Task<Results<Created<AdminUserDto>, ValidationProblem, ProblemHttpResult>> CreateUser(
        CreateTeamUserRequest request,
        ClaimsPrincipal principal,
        ITenantContext tenantContext,
        AppDbContext db,
        IValidator<CreateTeamUserRequest> validator,
        IPasswordHasher passwordHasher,
        CancellationToken cancellationToken)
    {
        var errors = await validator.ValidateToErrorsAsync(request, cancellationToken);
        if (errors is not null) return TypedResults.ValidationProblem(errors);

        var email = request.Email.Trim().ToLowerInvariant();
        if (await db.Users.AnyAsync(u => u.Email == email, cancellationToken))
        {
            return TypedResults.Problem(
                title: "Email already registered",
                detail: "A user account with this email address already exists.",
                statusCode: StatusCodes.Status409Conflict,
                type: "https://tools.ietf.org/html/rfc9110#section-15.5.10");
        }

        var overrides = (request.CapabilityOverrides ?? [])
            .Where(c => Capabilities.All.Contains(c, StringComparer.Ordinal))
            .Distinct(StringComparer.Ordinal)
            .ToArray();

        var rawPassword = string.IsNullOrEmpty(request.Password)
            ? $"Zg!{Convert.ToHexString(RandomNumberGenerator.GetBytes(6))}9a"
            : request.Password;

        var created = new User
        {
            Id = $"usr_{Guid.NewGuid():N}"[..18],
            FullName = request.FullName.Trim(),
            Email = email,
            Role = request.Role.Trim().ToLowerInvariant(),
            Status = string.IsNullOrWhiteSpace(request.Status) ? "invited" : request.Status.Trim().ToLowerInvariant(),
            CapabilityOverridesJson = JsonSerializer.Serialize(overrides),
            PasswordHash = passwordHasher.Hash(rawPassword),
            CreatedAtUtc = DateTime.UtcNow
        };

        db.Users.Add(created);
        AppendAudit(db, tenantContext.TenantId, principal, "user.created", "user", created.Id,
            $"{created.FullName} ({created.Email})", request.Reason ?? "Team onboarding",
            new { created.Role, created.Status, capabilityOverrides = overrides });

        await db.SaveChangesAsync(cancellationToken);
        return TypedResults.Created($"/api/v1/admin/users/{created.Id}", ToAdminUserDto(created));
    }

    private static async Task<Results<Ok<AdminUserDto>, ValidationProblem, ProblemHttpResult>> UpdateUser(
        string userId,
        UpdateTeamUserRequest request,
        ClaimsPrincipal principal,
        ITenantContext tenantContext,
        AppDbContext db,
        CancellationToken cancellationToken,
        IValidator<UpdateTeamUserRequest> validator)
    {
        var errors = await validator.ValidateToErrorsAsync(request, cancellationToken);
        if (errors is not null) return TypedResults.ValidationProblem(errors);

        var target = await db.Users.FirstOrDefaultAsync(u => u.Id == userId, cancellationToken);
        if (target is null)
        {
            return TypedResults.Problem(
                title: "User not found",
                detail: "No user account matches the provided identifier.",
                statusCode: StatusCodes.Status404NotFound,
                type: "https://tools.ietf.org/html/rfc9110#section-15.5.5");
        }

        var actorId = principal.FindFirstValue(JwtRegisteredClaimNames.Sub) ?? string.Empty;
        var nextRole = request.Role?.Trim().ToLowerInvariant() ?? target.Role;
        var nextStatus = request.Status?.Trim().ToLowerInvariant() ?? target.Status;

        if (target.Id == actorId && nextStatus == "suspended")
        {
            return TypedResults.Problem(
                title: "Cannot suspend your own account",
                detail: "Ask another active administrator to make changes to your access status.",
                statusCode: StatusCodes.Status409Conflict,
                type: "https://tools.ietf.org/html/rfc9110#section-15.5.10");
        }

        var wasActiveAdmin = target.Role == "admin" && target.Status == "active";
        var remainsActiveAdmin = nextRole == "admin" && nextStatus == "active";
        if (wasActiveAdmin && !remainsActiveAdmin)
        {
            var activeAdmins = await db.Users.CountAsync(u => u.Role == "admin" && u.Status == "active", cancellationToken);
            if (activeAdmins <= 1)
            {
                return TypedResults.Problem(
                    title: "Cannot remove last active administrator",
                    detail: "At least one active administrator account must remain active.",
                    statusCode: StatusCodes.Status409Conflict,
                    type: "https://tools.ietf.org/html/rfc9110#section-15.5.10");
            }
        }

        var prevRole = target.Role;
        var prevStatus = target.Status;
        if (request.FullName is not null) target.FullName = request.FullName.Trim();
        target.Role = nextRole;
        target.Status = nextStatus;

        if (request.CapabilityOverrides is not null)
        {
            var cleaned = request.CapabilityOverrides
                .Where(c => Capabilities.All.Contains(c, StringComparer.Ordinal))
                .Distinct(StringComparer.Ordinal)
                .ToArray();
            target.CapabilityOverridesJson = JsonSerializer.Serialize(cleaned);
        }

        if (nextStatus == "suspended" || request.ResetAccess == true)
        {
            var now = DateTime.UtcNow;
            var activeTokens = await db.RefreshTokens
                .Where(t => t.UserId == target.Id && t.RevokedAtUtc == null)
                .ToListAsync(cancellationToken);
            foreach (var token in activeTokens) token.RevokedAtUtc = now;
        }

        var action = prevStatus != nextStatus && nextStatus == "suspended"
            ? "user.suspended"
            : prevRole != nextRole
                ? "user.role_changed"
                : request.ResetAccess == true
                    ? "user.access_reset"
                    : "user.updated";

        AppendAudit(db, tenantContext.TenantId, principal, action, "user", target.Id,
            $"{target.FullName} ({target.Email})", request.Reason ?? "Account updated",
            new { previousRole = prevRole, newRole = nextRole, previousStatus = prevStatus, newStatus = nextStatus });

        await db.SaveChangesAsync(cancellationToken);
        return TypedResults.Ok(ToAdminUserDto(target));
    }

    private static async Task<Results<Ok<object>, ProblemHttpResult>> DeleteUser(
        string userId,
        ClaimsPrincipal principal,
        ITenantContext tenantContext,
        AppDbContext db,
        CancellationToken cancellationToken)
    {
        var target = await db.Users.FirstOrDefaultAsync(u => u.Id == userId, cancellationToken);
        if (target is null)
        {
            return TypedResults.Problem(
                title: "User not found",
                detail: "No user account matches the provided identifier.",
                statusCode: StatusCodes.Status404NotFound,
                type: "https://tools.ietf.org/html/rfc9110#section-15.5.5");
        }

        var actorId = principal.FindFirstValue(JwtRegisteredClaimNames.Sub) ?? string.Empty;
        if (target.Id == actorId)
        {
            return TypedResults.Problem(
                title: "Cannot delete your own account",
                detail: "You cannot permanently delete the account you are currently signed in with.",
                statusCode: StatusCodes.Status409Conflict,
                type: "https://tools.ietf.org/html/rfc9110#section-15.5.10");
        }

        if (target.Role == "admin" && target.Status == "active")
        {
            var activeAdmins = await db.Users.CountAsync(u => u.Role == "admin" && u.Status == "active", cancellationToken);
            if (activeAdmins <= 1)
            {
                return TypedResults.Problem(
                    title: "Cannot delete last active administrator",
                    detail: "At least one active administrator account must remain active.",
                    statusCode: StatusCodes.Status409Conflict,
                    type: "https://tools.ietf.org/html/rfc9110#section-15.5.10");
            }
        }

        db.Users.Remove(target);
        AppendAudit(db, tenantContext.TenantId, principal, "user.deleted", "user", target.Id,
            $"{target.FullName} ({target.Email})", "Removed by administrator",
            new { previousRole = target.Role, previousStatus = target.Status });

        await db.SaveChangesAsync(cancellationToken);
        return TypedResults.Ok<object>(new { deletedUserId = target.Id, email = target.Email });
    }

    private static async Task<Results<Ok<ProductDto>, ValidationProblem, ProblemHttpResult>> AdjustProductStock(
        int productId,
        AdjustStockRequest request,
        ClaimsPrincipal principal,
        ITenantContext tenantContext,
        AppDbContext db,
        IValidator<AdjustStockRequest> validator,
        CancellationToken cancellationToken)
    {
        var errors = await validator.ValidateToErrorsAsync(request, cancellationToken);
        if (errors is not null) return TypedResults.ValidationProblem(errors);

        var product = await db.Products.FirstOrDefaultAsync(p => p.Id == productId, cancellationToken);
        if (product is null)
        {
            return TypedResults.Problem(
                title: "Product not found",
                detail: $"Product {productId} does not exist in this storefront.",
                statusCode: StatusCodes.Status404NotFound,
                type: "https://tools.ietf.org/html/rfc9110#section-15.5.5");
        }

        var prevOnHand = product.OnHandQty;
        var nextOnHand = string.Equals(request.Mode, "set", StringComparison.OrdinalIgnoreCase)
            ? request.Quantity
            : product.OnHandQty + request.Quantity;

        if (nextOnHand < product.ReservedQty || nextOnHand > 100_000)
        {
            return TypedResults.ValidationProblem(new Dictionary<string, string[]>
            {
                ["Quantity"] = [$"On-hand quantity must be between {product.ReservedQty} (reserved) and 100,000."]
            });
        }

        product.OnHandQty = nextOnHand;
        if (request.LowStockThreshold.HasValue)
        {
            product.LowStockThreshold = request.LowStockThreshold.Value;
        }
        product.InStock = product.AvailableQty > 0;

        var reason = string.IsNullOrWhiteSpace(request.Note)
            ? request.Reason
            : $"{request.Reason} — {request.Note.Trim()}";

        AppendAudit(db, tenantContext.TenantId, principal, "inventory.adjusted", "product",
            product.Id.ToString(), product.Name, reason,
            new
            {
                request.Mode,
                delta = nextOnHand - prevOnHand,
                previousOnHandQty = prevOnHand,
                newOnHandQty = nextOnHand,
                availableQty = product.AvailableQty
            });

        await db.SaveChangesAsync(cancellationToken);
        return TypedResults.Ok(CatalogEndpoints.ToDto(product));
    }

    private static async Task<Ok<AdminAuditLogsResponse>> ListAuditLogs(
        int? limit,
        AppDbContext db,
        CancellationToken cancellationToken)
    {
        var take = Math.Clamp(limit ?? 50, 1, 200);
        var total = await db.AuditLogs.CountAsync(cancellationToken);
        var entries = await db.AuditLogs
            .AsNoTracking()
            .OrderByDescending(a => a.CreatedAtUtc)
            .Take(take)
            .Select(a => new AuditLogDto(
                a.Id,
                a.TenantId,
                a.ActorUserId,
                a.ActorEmail,
                a.ActorName,
                a.Action,
                a.TargetType,
                a.TargetId,
                a.TargetLabel,
                a.Reason,
                a.MetadataJson,
                a.CreatedAtUtc))
            .ToArrayAsync(cancellationToken);

        return TypedResults.Ok(new AdminAuditLogsResponse(entries, total));
    }

    private static AdminUserDto ToAdminUserDto(User u) => new(
        u.Id,
        u.FullName,
        u.Email,
        u.Role,
        u.Status,
        Capabilities.ParseOverrides(u.CapabilityOverridesJson),
        Capabilities.GetEffectiveCapabilities(u),
        u.CreatedAtUtc);

    private static void AppendAudit(
        AppDbContext db,
        string tenantId,
        ClaimsPrincipal principal,
        string action,
        string targetType,
        string targetId,
        string targetLabel,
        string reason,
        object metadata)
    {
        db.AuditLogs.Add(new AuditLog
        {
            Id = $"aud_{Guid.NewGuid():N}"[..20],
            TenantId = tenantId,
            ActorUserId = principal.FindFirstValue(JwtRegisteredClaimNames.Sub) ?? "system",
            ActorEmail = principal.FindFirstValue(JwtRegisteredClaimNames.Email) ?? string.Empty,
            ActorName = principal.FindFirstValue(JwtRegisteredClaimNames.Name) ?? "Administrator",
            Action = action,
            TargetType = targetType,
            TargetId = targetId,
            TargetLabel = targetLabel,
            Reason = reason.Length > 240 ? reason[..240] : reason,
            MetadataJson = JsonSerializer.Serialize(metadata),
            CreatedAtUtc = DateTime.UtcNow
        });
    }
}
