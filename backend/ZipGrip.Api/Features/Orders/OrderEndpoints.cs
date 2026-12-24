using System.Security.Cryptography;
using System.Text.RegularExpressions;
using FluentValidation;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using ZipGrip.Api.Common;
using ZipGrip.Api.Data;

namespace ZipGrip.Api.Features.Orders;

public sealed record OrderLineItemRequest(int ProductId, int Quantity);

public sealed record CreateOrderRequest(
    string CustomerName,
    string CustomerPhone,
    string? CustomerEmail,
    string Address,
    string Area,
    string District,
    string? DeliveryNote,
    DeliveryZone DeliveryZone,
    PaymentMethod PaymentMethod,
    OrderLineItemRequest[] Items);

public sealed record OrderConfirmationDto(
    string OrderNumber,
    string TenantId,
    string Status,
    decimal Subtotal,
    decimal DeliveryFee,
    decimal Total,
    DateTime CreatedAtUtc);

public sealed partial class CreateOrderRequestValidator : AbstractValidator<CreateOrderRequest>
{
    [GeneratedRegex(@"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$", RegexOptions.Compiled)]
    private static partial Regex EmailPattern();

    public CreateOrderRequestValidator()
    {
        RuleFor(x => x.CustomerName)
            .NotEmpty().WithMessage("Full name is required.")
            .MinimumLength(2).WithMessage("Full name must be at least 2 characters.")
            .MaximumLength(120);

        RuleFor(x => x.CustomerPhone)
            .NotEmpty().WithMessage("Mobile number is required.")
            .Must(phone => phone is not null && phone.Count(char.IsDigit) is >= 10 and <= 15)
            .WithMessage("Enter a valid 10+ digit mobile number.");

        RuleFor(x => x.CustomerEmail)
            .Must(email => string.IsNullOrWhiteSpace(email) || EmailPattern().IsMatch(email.Trim()))
            .WithMessage("Enter a valid email address.")
            .MaximumLength(256);

        RuleFor(x => x.Address)
            .NotEmpty().WithMessage("Street address is required.")
            .MinimumLength(4).WithMessage("Street address is required.")
            .MaximumLength(250);

        RuleFor(x => x.Area)
            .NotEmpty().WithMessage("Area or Thana is required.")
            .MinimumLength(2).WithMessage("Area or Thana is required.")
            .MaximumLength(120);

        RuleFor(x => x.District)
            .NotEmpty().WithMessage("Select a delivery district.")
            .MaximumLength(80);

        RuleFor(x => x.DeliveryNote)
            .MaximumLength(500)
            .When(x => x.DeliveryNote is not null);

        RuleFor(x => x.DeliveryZone).IsInEnum();
        RuleFor(x => x.PaymentMethod)
            .IsInEnum()
            .Must(method => method == PaymentMethod.CashOnDelivery)
            .WithMessage("Online payment is not available yet. Choose Cash on Delivery.");

        RuleFor(x => x.Items)
            .NotEmpty().WithMessage("Your bag must contain at least one item.")
            .Must(items => items is null || items.Length <= 50).WithMessage("Too many order lines.");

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

public sealed class OrderEndpoints : IEndpoint
{
    public void Map(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/v1/orders").WithTags("Orders");

        group.MapPost("/", CreateOrder)
            .WithName("createOrder")
            .WithSummary("Validate and place an order; prices and delivery fees are calculated server-side")
            .WithTenantHeader()
            .Produces<OrderConfirmationDto>(StatusCodes.Status201Created)
            .ProducesValidationProblem()
            .RequireRateLimiting("checkout");

        group.MapGet("/{orderNumber}", GetOrder)
            .WithName("getOrder")
            .WithSummary("Read an order confirmation by order number for the current tenant")
            .WithTenantHeader()
            .Produces<OrderConfirmationDto>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status404NotFound)
            .RequireRateLimiting("checkout");
    }

    private static async Task<Results<Created<OrderConfirmationDto>, ValidationProblem, ProblemHttpResult>> CreateOrder(
        CreateOrderRequest request,
        HttpContext httpContext,
        ITenantContext tenantContext,
        AppDbContext db,
        IValidator<CreateOrderRequest> validator,
        CancellationToken cancellationToken)
    {
        var errors = await validator.ValidateToErrorsAsync(request, cancellationToken);
        if (errors is not null)
        {
            return TypedResults.ValidationProblem(errors);
        }

        var tenant = await db.Tenants
            .AsNoTracking()
            .FirstAsync(t => t.Id == tenantContext.TenantId, cancellationToken);

        var productIds = request.Items.Select(i => i.ProductId).ToArray();
        var products = await db.Products
            .AsNoTracking()
            .Where(p => productIds.Contains(p.Id))
            .ToDictionaryAsync(p => p.Id, cancellationToken);

        if (products.Count != productIds.Length || products.Values.Any(p => !p.InStock))
        {
            return TypedResults.ValidationProblem(new Dictionary<string, string[]>
            {
                ["Items"] = ["One or more items are unavailable in this storefront."]
            });
        }

        var subtotal = request.Items.Sum(item => products[item.ProductId].Price * item.Quantity);
        var deliveryFee = request.DeliveryZone == DeliveryZone.OutsideMetro
            ? tenant.OutsideMetroFee
            : tenant.InsideMetroFee;

        var orderNumber = await GenerateOrderNumberAsync(db, cancellationToken);
        var order = new Order
        {
            Id = Guid.NewGuid(),
            OrderNumber = orderNumber,
            TenantId = tenantContext.TenantId,
            CustomerName = request.CustomerName.Trim(),
            CustomerPhone = request.CustomerPhone.Trim(),
            CustomerEmail = string.IsNullOrWhiteSpace(request.CustomerEmail) ? null : request.CustomerEmail.Trim().ToLowerInvariant(),
            Address = request.Address.Trim(),
            Area = request.Area.Trim(),
            District = request.District.Trim(),
            DeliveryNote = string.IsNullOrWhiteSpace(request.DeliveryNote) ? null : request.DeliveryNote.Trim(),
            DeliveryZone = request.DeliveryZone,
            PaymentMethod = request.PaymentMethod,
            Status = "Confirmed",
            Subtotal = subtotal,
            DeliveryFee = deliveryFee,
            Total = subtotal + deliveryFee,
            CreatedAtUtc = DateTime.UtcNow,
            Items = request.Items.Select(item =>
            {
                var product = products[item.ProductId];
                return new OrderItem
                {
                    Id = Guid.NewGuid(),
                    ProductId = product.Id,
                    ProductName = product.Name,
                    UnitPrice = product.Price,
                    Quantity = item.Quantity
                };
            }).ToList()
        };

        db.Orders.Add(order);

        // The bag lives in a separate table keyed by the opaque cart id; clear it in the same transaction.
        var cartId = httpContext.Request.Headers["X-Cart-Id"].FirstOrDefault()?.Trim();
        if (!string.IsNullOrWhiteSpace(cartId) && cartId.Length is >= 16 and <= 64)
        {
            var cart = await db.Carts.FirstOrDefaultAsync(c => c.OwnerKey == cartId, cancellationToken);
            if (cart is not null)
            {
                db.Carts.Remove(cart);
            }
        }

        await db.SaveChangesAsync(cancellationToken);

        var confirmation = ToConfirmation(order);
        return TypedResults.Created($"/api/v1/orders/{order.OrderNumber}", confirmation);
    }

    private static async Task<Results<Ok<OrderConfirmationDto>, ProblemHttpResult>> GetOrder(
        string orderNumber,
        AppDbContext db,
        CancellationToken cancellationToken)
    {
        var order = await db.Orders
            .AsNoTracking()
            .FirstOrDefaultAsync(o => o.OrderNumber == orderNumber, cancellationToken);

        return order is null
            ? TypedResults.Problem(
                title: "Order not found",
                detail: $"No order '{orderNumber}' exists in this storefront.",
                statusCode: StatusCodes.Status404NotFound,
                type: "https://tools.ietf.org/html/rfc9110#section-15.5.5")
            : TypedResults.Ok(ToConfirmation(order));
    }

    private static async Task<string> GenerateOrderNumberAsync(AppDbContext db, CancellationToken cancellationToken)
    {
        for (var attempt = 0; attempt < 10; attempt++)
        {
            var candidate = $"ZG-{RandomNumberGenerator.GetInt32(100000, 1000000)}";
            var exists = await db.Orders
                .IgnoreQueryFilters()
                .AnyAsync(o => o.OrderNumber == candidate, cancellationToken);
            if (!exists)
            {
                return candidate;
            }
        }

        throw new InvalidOperationException("Unable to allocate a unique order number.");
    }

    private static OrderConfirmationDto ToConfirmation(Order order) => new(
        order.OrderNumber,
        order.TenantId,
        order.Status,
        order.Subtotal,
        order.DeliveryFee,
        order.Total,
        order.CreatedAtUtc);
}
