using System.Text.Json.Serialization;

namespace ZipGrip.Api.Data;

public sealed class Tenant
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string RegionLabel { get; set; } = string.Empty;
    public string CurrencyCode { get; set; } = "BDT";
    public string CurrencySymbol { get; set; } = "৳";
    public string Announcement { get; set; } = string.Empty;
    public decimal InsideMetroFee { get; set; }
    public decimal OutsideMetroFee { get; set; }
    public bool BundlesEnabled { get; set; }
    public bool ExpressDeliveryEnabled { get; set; }
    public bool CompanionChatEnabled { get; set; }
}

public sealed class Product
{
    public int Id { get; set; }
    public string TenantId { get; set; } = string.Empty;
    public string Slug { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string CategoryId { get; set; } = string.Empty;
    public string Subcategory { get; set; } = string.Empty;
    public decimal Price { get; set; }
    public string Tag { get; set; } = string.Empty;
    public string ImageUrl { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public bool InStock { get; set; } = true;

    public Tenant? Tenant { get; set; }
}

public sealed class Bundle
{
    public string TenantId { get; set; } = string.Empty;
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Subtitle { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string ImageUrl { get; set; } = string.Empty;
    public List<int> ProductIds { get; set; } = [];
    public decimal BundlePrice { get; set; }
    public decimal CompareAtPrice { get; set; }
    public string Badge { get; set; } = string.Empty;

    public Tenant? Tenant { get; set; }
}

public sealed class Cart
{
    public string TenantId { get; set; } = string.Empty;
    public string OwnerKey { get; set; } = string.Empty;
    public string ItemsJson { get; set; } = "[]";
    public DateTime UpdatedAtUtc { get; set; }
}

public sealed class User
{
    public string Id { get; set; } = string.Empty;
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string PasswordHash { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; }

    public List<RefreshToken> RefreshTokens { get; set; } = [];
}

public sealed class RefreshToken
{
    public Guid Id { get; set; }
    public string UserId { get; set; } = string.Empty;
    public string TokenHash { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; }
    public DateTime ExpiresAtUtc { get; set; }
    public DateTime? RevokedAtUtc { get; set; }
    public string? ReplacedByTokenHash { get; set; }

    public User? User { get; set; }
}

[JsonConverter(typeof(JsonStringEnumConverter<DeliveryZone>))]
public enum DeliveryZone
{
    [JsonStringEnumMemberName("inside_metro")]
    InsideMetro,

    [JsonStringEnumMemberName("outside_metro")]
    OutsideMetro
}

[JsonConverter(typeof(JsonStringEnumConverter<PaymentMethod>))]
public enum PaymentMethod
{
    [JsonStringEnumMemberName("cash_on_delivery")]
    CashOnDelivery,

    [JsonStringEnumMemberName("bkash")]
    Bkash,

    [JsonStringEnumMemberName("card")]
    Card
}

public sealed class Order
{
    public Guid Id { get; set; }
    public string OrderNumber { get; set; } = string.Empty;
    public string TenantId { get; set; } = string.Empty;
    public string CustomerName { get; set; } = string.Empty;
    public string CustomerPhone { get; set; } = string.Empty;
    public string? CustomerEmail { get; set; }
    public string Address { get; set; } = string.Empty;
    public string Area { get; set; } = string.Empty;
    public string District { get; set; } = string.Empty;
    public string? DeliveryNote { get; set; }
    public DeliveryZone DeliveryZone { get; set; }
    public PaymentMethod PaymentMethod { get; set; }
    public string Status { get; set; } = "Confirmed";
    public decimal Subtotal { get; set; }
    public decimal DeliveryFee { get; set; }
    public decimal Total { get; set; }
    public DateTime CreatedAtUtc { get; set; }

    public Tenant? Tenant { get; set; }
    public List<OrderItem> Items { get; set; } = [];
}

public sealed class OrderItem
{
    public Guid Id { get; set; }
    public Guid OrderId { get; set; }
    public int ProductId { get; set; }
    public string ProductName { get; set; } = string.Empty;
    public decimal UnitPrice { get; set; }
    public int Quantity { get; set; }

    public Order? Order { get; set; }
}
