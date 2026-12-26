using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using ZipGrip.Api.Common;

namespace ZipGrip.Api.Data;

public sealed class AppDbContext(DbContextOptions<AppDbContext> options, ITenantContext tenantContext)
    : DbContext(options)
{
    private readonly ITenantContext _tenantContext = tenantContext;

    // Read the tenant lazily at query time: the tenant is resolved by middleware after this
    // scoped context may already have been constructed.
    private string TenantId => _tenantContext.TenantId;

    public DbSet<Tenant> Tenants => Set<Tenant>();
    public DbSet<Product> Products => Set<Product>();
    public DbSet<Bundle> Bundles => Set<Bundle>();
    public DbSet<Cart> Carts => Set<Cart>();
    public DbSet<User> Users => Set<User>();
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();
    public DbSet<Order> Orders => Set<Order>();
    public DbSet<OrderItem> OrderItems => Set<OrderItem>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<Tenant>(entity =>
        {
            entity.HasKey(t => t.Id);
            entity.Property(t => t.Id).HasMaxLength(64);
            entity.Property(t => t.Name).HasMaxLength(120).IsRequired();
            entity.Property(t => t.RegionLabel).HasMaxLength(80).IsRequired();
            entity.Property(t => t.CurrencyCode).HasMaxLength(8).IsRequired();
            entity.Property(t => t.CurrencySymbol).HasMaxLength(8).IsRequired();
            entity.Property(t => t.Announcement).HasMaxLength(300).IsRequired();
            entity.Property(t => t.InsideMetroFee).HasPrecision(10, 2);
            entity.Property(t => t.OutsideMetroFee).HasPrecision(10, 2);
        });

        modelBuilder.Entity<Product>(entity =>
        {
            entity.HasKey(p => p.Id);
            entity.Property(p => p.TenantId).HasMaxLength(64).IsRequired();
            entity.Property(p => p.Slug).HasMaxLength(120).IsRequired();
            entity.Property(p => p.Name).HasMaxLength(160).IsRequired();
            entity.Property(p => p.CategoryId).HasMaxLength(40).IsRequired();
            entity.Property(p => p.Subcategory).HasMaxLength(80).IsRequired();
            entity.Property(p => p.Tag).HasMaxLength(80).IsRequired();
            entity.Property(p => p.ImageUrl).HasMaxLength(400).IsRequired();
            entity.Property(p => p.Description).HasMaxLength(600).IsRequired();
            entity.Property(p => p.Price).HasPrecision(10, 2);

            entity.HasOne(p => p.Tenant).WithMany().HasForeignKey(p => p.TenantId).OnDelete(DeleteBehavior.Restrict);
            entity.HasIndex(p => new { p.TenantId, p.Slug }).IsUnique();
            entity.HasIndex(p => new { p.TenantId, p.CategoryId });
            entity.HasIndex(p => new { p.TenantId, p.Subcategory });
            entity.HasQueryFilter(p => p.TenantId == TenantId);
        });

        modelBuilder.Entity<Bundle>(entity =>
        {
            entity.HasKey(b => new { b.TenantId, b.Id });
            entity.Property(b => b.TenantId).HasMaxLength(64).IsRequired();
            entity.Property(b => b.Id).HasMaxLength(80).IsRequired();
            entity.Property(b => b.Name).HasMaxLength(160).IsRequired();
            entity.Property(b => b.Subtitle).HasMaxLength(300).IsRequired();
            entity.Property(b => b.Description).HasMaxLength(600).IsRequired();
            entity.Property(b => b.ImageUrl).HasMaxLength(400).IsRequired();
            entity.Property(b => b.Badge).HasMaxLength(40).IsRequired();
            entity.Property(b => b.BundlePrice).HasPrecision(10, 2);
            entity.Property(b => b.CompareAtPrice).HasPrecision(10, 2);

            var productIds = new ValueComparer<List<int>>(
                (left, right) => left != null && right != null && left.SequenceEqual(right),
                list => list.Aggregate(0, (hash, value) => HashCode.Combine(hash, value)),
                list => list.ToList());

            entity.Property(b => b.ProductIds)
                .HasConversion(
                    value => JsonSerializer.Serialize(value, (JsonSerializerOptions?)null),
                    value => JsonSerializer.Deserialize<List<int>>(value, (JsonSerializerOptions?)null) ?? new List<int>())
                .Metadata.SetValueComparer(productIds);

            entity.HasOne(b => b.Tenant).WithMany().HasForeignKey(b => b.TenantId).OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(b => b.TenantId == TenantId);
        });

        modelBuilder.Entity<Cart>(entity =>
        {
            entity.HasKey(c => new { c.TenantId, c.OwnerKey });
            entity.Property(c => c.TenantId).HasMaxLength(64).IsRequired();
            entity.Property(c => c.OwnerKey).HasMaxLength(64).IsRequired();
            entity.Property(c => c.ItemsJson).IsRequired();
            entity.HasIndex(c => new { c.TenantId, c.UpdatedAtUtc });
            entity.HasQueryFilter(c => c.TenantId == TenantId);
        });

        modelBuilder.Entity<User>(entity =>
        {
            entity.HasKey(u => u.Id);
            entity.Property(u => u.Id).HasMaxLength(64);
            entity.Property(u => u.FullName).HasMaxLength(120).IsRequired();
            entity.Property(u => u.Email).HasMaxLength(256).IsRequired();
            entity.Property(u => u.Role).HasMaxLength(32).HasDefaultValue("customer").IsRequired();
            entity.Property(u => u.Status).HasMaxLength(24).HasDefaultValue("active").IsRequired();
            entity.Property(u => u.CapabilityOverridesJson).HasDefaultValue("[]").IsRequired();
            entity.Property(u => u.PasswordHash).HasMaxLength(256).IsRequired();
            entity.HasIndex(u => u.Email).IsUnique();
            entity.HasIndex(u => u.Status);
        });

        modelBuilder.Entity<AuditLog>(entity =>
        {
            entity.HasKey(a => a.Id);
            entity.Property(a => a.Id).HasMaxLength(64);
            entity.Property(a => a.TenantId).HasMaxLength(64).IsRequired();
            entity.Property(a => a.ActorUserId).HasMaxLength(64).IsRequired();
            entity.Property(a => a.ActorEmail).HasMaxLength(256).IsRequired();
            entity.Property(a => a.ActorName).HasMaxLength(120).IsRequired();
            entity.Property(a => a.Action).HasMaxLength(80).IsRequired();
            entity.Property(a => a.TargetType).HasMaxLength(40).IsRequired();
            entity.Property(a => a.TargetId).HasMaxLength(80).IsRequired();
            entity.Property(a => a.TargetLabel).HasMaxLength(200).IsRequired();
            entity.Property(a => a.Reason).HasMaxLength(240).IsRequired();
            entity.Property(a => a.MetadataJson).HasDefaultValue("{}").IsRequired();
            entity.HasIndex(a => new { a.TenantId, a.CreatedAtUtc });
            entity.HasIndex(a => new { a.TenantId, a.TargetType, a.TargetId });
            entity.HasQueryFilter(a => a.TenantId == TenantId);
        });

        modelBuilder.Entity<RefreshToken>(entity =>
        {
            entity.HasKey(t => t.Id);
            entity.Property(t => t.UserId).HasMaxLength(64).IsRequired();
            entity.Property(t => t.TokenHash).HasMaxLength(128).IsRequired();
            entity.Property(t => t.ReplacedByTokenHash).HasMaxLength(128);
            entity.HasOne(t => t.User).WithMany(u => u.RefreshTokens).HasForeignKey(t => t.UserId).OnDelete(DeleteBehavior.Cascade);
            entity.HasIndex(t => t.TokenHash).IsUnique();
            entity.HasIndex(t => new { t.UserId, t.ExpiresAtUtc });
        });

        modelBuilder.Entity<Order>(entity =>
        {
            entity.HasKey(o => o.Id);
            entity.Property(o => o.OrderNumber).HasMaxLength(32).IsRequired();
            entity.Property(o => o.TenantId).HasMaxLength(64).IsRequired();
            entity.Property(o => o.CustomerName).HasMaxLength(120).IsRequired();
            entity.Property(o => o.CustomerPhone).HasMaxLength(32).IsRequired();
            entity.Property(o => o.CustomerEmail).HasMaxLength(256);
            entity.Property(o => o.Address).HasMaxLength(250).IsRequired();
            entity.Property(o => o.Area).HasMaxLength(120).IsRequired();
            entity.Property(o => o.District).HasMaxLength(80).IsRequired();
            entity.Property(o => o.DeliveryNote).HasMaxLength(500);
            entity.Property(o => o.Status).HasMaxLength(32).IsRequired();
            entity.Property(o => o.DeliveryZone).HasConversion<string>().HasMaxLength(32);
            entity.Property(o => o.PaymentMethod).HasConversion<string>().HasMaxLength(32);
            entity.Property(o => o.Subtotal).HasPrecision(10, 2);
            entity.Property(o => o.DeliveryFee).HasPrecision(10, 2);
            entity.Property(o => o.Total).HasPrecision(10, 2);

            entity.HasOne(o => o.Tenant).WithMany().HasForeignKey(o => o.TenantId).OnDelete(DeleteBehavior.Restrict);
            entity.HasIndex(o => o.OrderNumber).IsUnique();
            entity.HasIndex(o => new { o.TenantId, o.CreatedAtUtc });
            entity.HasQueryFilter(o => o.TenantId == TenantId);
        });

        modelBuilder.Entity<OrderItem>(entity =>
        {
            entity.HasKey(i => i.Id);
            entity.Property(i => i.ProductName).HasMaxLength(160).IsRequired();
            entity.Property(i => i.UnitPrice).HasPrecision(10, 2);
            entity.HasOne(i => i.Order).WithMany(o => o.Items).HasForeignKey(i => i.OrderId).OnDelete(DeleteBehavior.Cascade);
            entity.HasIndex(i => i.OrderId);
            entity.HasQueryFilter(i => i.Order!.TenantId == TenantId);
        });
    }
}
