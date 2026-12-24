using System.Text.Json;
using System.Text.RegularExpressions;
using FluentValidation;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using ZipGrip.Api.Common;
using ZipGrip.Api.Data;

namespace ZipGrip.Api.Features.Cart;

public sealed record CartLineDto(int ProductId, int Quantity);

public sealed record CartDto(CartLineDto[] Items);

public sealed record UpdateCartRequest(CartLineDto[] Items);

public sealed partial class UpdateCartRequestValidator : AbstractValidator<UpdateCartRequest>
{
    public UpdateCartRequestValidator()
    {
        RuleFor(x => x.Items)
            .NotNull().WithMessage("Items are required.")
            .Must(items => items is null || items.Length <= 50).WithMessage("A bag can contain at most 50 lines.");

        RuleFor(x => x.Items)
            .Must(items => items is null || items.Select(i => i.ProductId).Distinct().Count() == items.Length)
            .WithMessage("Duplicate products are not allowed.");

        RuleForEach(x => x.Items).ChildRules(line =>
        {
            line.RuleFor(i => i.ProductId).GreaterThan(0);
            line.RuleFor(i => i.Quantity).InclusiveBetween(1, 20);
        });
    }
}

public sealed partial class CartEndpoints : IEndpoint
{
    private const string CartHeader = "X-Cart-Id";

    [GeneratedRegex("^[A-Za-z0-9_-]{16,64}$", RegexOptions.Compiled)]
    private static partial Regex CartIdPattern();

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public void Map(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/v1/cart").WithTags("Cart");

        group.MapGet("/", GetCart)
            .WithName("getCart")
            .WithSummary("Read the persisted bag for the current tenant and cart id")
            .WithTenantHeader()
            .WithCartHeader()
            .Produces<CartDto>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status400BadRequest)
            .RequireRateLimiting("cart");

        group.MapPut("/", ReplaceCart)
            .WithName("replaceCart")
            .WithSummary("Replace the persisted bag lines for the current tenant and cart id")
            .WithTenantHeader()
            .WithCartHeader()
            .Produces<CartDto>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .ProducesProblem(StatusCodes.Status400BadRequest)
            .RequireRateLimiting("cart");

        group.MapDelete("/", ClearCart)
            .WithName("clearCart")
            .WithSummary("Clear the persisted bag for the current tenant and cart id")
            .WithTenantHeader()
            .WithCartHeader()
            .Produces(StatusCodes.Status204NoContent)
            .ProducesProblem(StatusCodes.Status400BadRequest)
            .RequireRateLimiting("cart");
    }

    private static async Task<Results<Ok<CartDto>, ProblemHttpResult>> GetCart(
        HttpContext httpContext,
        ITenantContext tenantContext,
        AppDbContext db,
        CancellationToken cancellationToken)
    {
        var cartId = httpContext.Request.Headers[CartHeader].FirstOrDefault()?.Trim();
        if (!IsValidCartId(cartId))
        {
            return InvalidCartId();
        }

        var cart = await db.Carts
            .AsNoTracking()
            .FirstOrDefaultAsync(c => c.OwnerKey == cartId, cancellationToken);

        return TypedResults.Ok(new CartDto(ParseLines(cart?.ItemsJson)));
    }

    private static async Task<Results<Ok<CartDto>, ValidationProblem, ProblemHttpResult>> ReplaceCart(
        UpdateCartRequest request,
        HttpContext httpContext,
        ITenantContext tenantContext,
        AppDbContext db,
        IValidator<UpdateCartRequest> validator,
        CancellationToken cancellationToken)
    {
        var cartId = httpContext.Request.Headers[CartHeader].FirstOrDefault()?.Trim();
        if (!IsValidCartId(cartId))
        {
            return InvalidCartId();
        }

        var errors = await validator.ValidateToErrorsAsync(request, cancellationToken);
        if (errors is not null)
        {
            return TypedResults.ValidationProblem(errors);
        }

        var lines = request.Items
            .Where(i => i.Quantity > 0)
            .Select(i => new CartLineDto(i.ProductId, i.Quantity))
            .ToArray();

        var productIds = lines.Select(i => i.ProductId).ToArray();
        var available = await db.Products
            .AsNoTracking()
            .Where(p => productIds.Contains(p.Id) && p.InStock)
            .Select(p => p.Id)
            .ToListAsync(cancellationToken);

        if (available.Count != productIds.Length)
        {
            return InvalidCartId("One or more bag items are unavailable in this storefront.");
        }

        var now = DateTime.UtcNow;
        var cart = await db.Carts.FirstOrDefaultAsync(c => c.OwnerKey == cartId, cancellationToken);
        if (cart is null)
        {
            cart = new ZipGrip.Api.Data.Cart
            {
                TenantId = tenantContext.TenantId,
                OwnerKey = cartId!,
                ItemsJson = JsonSerializer.Serialize(lines, JsonOptions),
                UpdatedAtUtc = now
            };
            db.Carts.Add(cart);
        }
        else
        {
            cart.ItemsJson = JsonSerializer.Serialize(lines, JsonOptions);
            cart.UpdatedAtUtc = now;
        }

        await db.SaveChangesAsync(cancellationToken);
        return TypedResults.Ok(new CartDto(lines));
    }

    private static async Task<Results<NoContent, ProblemHttpResult>> ClearCart(
        HttpContext httpContext,
        AppDbContext db,
        CancellationToken cancellationToken)
    {
        var cartId = httpContext.Request.Headers[CartHeader].FirstOrDefault()?.Trim();
        if (!IsValidCartId(cartId))
        {
            return InvalidCartId();
        }

        var cart = await db.Carts.FirstOrDefaultAsync(c => c.OwnerKey == cartId, cancellationToken);
        if (cart is not null)
        {
            db.Carts.Remove(cart);
            await db.SaveChangesAsync(cancellationToken);
        }

        return TypedResults.NoContent();
    }

    private static bool IsValidCartId(string? cartId) =>
        !string.IsNullOrWhiteSpace(cartId) && CartIdPattern().IsMatch(cartId);

    private static ProblemHttpResult InvalidCartId(string detail = "The X-Cart-Id header must be 16-64 URL-safe characters.") =>
        (ProblemHttpResult)ProblemResults.BadRequest("Invalid cart identifier", detail);

    private static CartLineDto[] ParseLines(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return [];
        }

        try
        {
            return JsonSerializer.Deserialize<CartLineDto[]>(json, JsonOptions) ?? [];
        }
        catch (JsonException)
        {
            return [];
        }
    }
}
