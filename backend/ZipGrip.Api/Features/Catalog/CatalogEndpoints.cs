using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using ZipGrip.Api.Common;
using ZipGrip.Api.Data;

namespace ZipGrip.Api.Features.Catalog;

public sealed record ProductDto(
    int Id,
    string Slug,
    string Name,
    string CategoryId,
    string Subcategory,
    decimal Price,
    string Tag,
    string ImageUrl,
    string Description,
    bool InStock,
    int OnHandQty,
    int ReservedQty,
    int LowStockThreshold,
    int AvailableQty,
    string StockStatus);

public sealed record BundleDto(
    string Id,
    string Name,
    string Subtitle,
    string Description,
    string ImageUrl,
    int[] ProductIds,
    decimal BundlePrice,
    decimal CompareAtPrice,
    string Badge);

public sealed class CatalogEndpoints : IEndpoint
{
    public void Map(IEndpointRouteBuilder app)
    {
        var products = app.MapGroup("/api/v1/products").WithTags("Catalog");

        products.MapGet("/", ListProducts)
            .WithName("listProducts")
            .WithSummary("List catalog products for the current tenant")
            .WithTenantHeader()
            .Produces<ProductDto[]>(StatusCodes.Status200OK)
            .CacheOutput("public-catalog");

        products.MapGet("/{productId:int}", GetProduct)
            .WithName("getProduct")
            .WithSummary("Get a single catalog product for the current tenant")
            .WithTenantHeader()
            .Produces<ProductDto>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status404NotFound)
            .CacheOutput("public-catalog");

        var bundles = app.MapGroup("/api/v1/bundles").WithTags("Catalog");

        bundles.MapGet("/", ListBundles)
            .WithName("listBundles")
            .WithSummary("List curated bundles when the tenant capability flag is enabled")
            .WithTenantHeader()
            .Produces<BundleDto[]>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status403Forbidden)
            .CacheOutput("public-catalog");
    }

    private static async Task<Ok<ProductDto[]>> ListProducts(
        string? category,
        string? subcategory,
        string? search,
        AppDbContext db,
        CancellationToken cancellationToken)
    {
        IQueryable<Product> query = db.Products.AsNoTracking();

        if (!string.IsNullOrWhiteSpace(category) && !category.Equals("all", StringComparison.OrdinalIgnoreCase))
        {
            var categoryId = category.Trim().ToLowerInvariant();
            query = query.Where(p => p.CategoryId == categoryId);
        }

        if (!string.IsNullOrWhiteSpace(subcategory) && !subcategory.Equals("all", StringComparison.OrdinalIgnoreCase))
        {
            var subcategoryName = subcategory.Trim();
            query = query.Where(p => p.Subcategory == subcategoryName);
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLowerInvariant();
            query = query.Where(p =>
                p.Name.ToLower().Contains(term) ||
                p.Description.ToLower().Contains(term) ||
                p.Tag.ToLower().Contains(term) ||
                p.Subcategory.ToLower().Contains(term));
        }

        var products = await query.OrderBy(p => p.Id).ToListAsync(cancellationToken);
        return TypedResults.Ok(products.Select(ToDto).ToArray());
    }

    private static async Task<Results<Ok<ProductDto>, ProblemHttpResult>> GetProduct(
        int productId,
        AppDbContext db,
        CancellationToken cancellationToken)
    {
        var product = await db.Products
            .AsNoTracking()
            .FirstOrDefaultAsync(p => p.Id == productId, cancellationToken);

        return product is null
            ? TypedResults.Problem(
                title: "Product not found",
                detail: $"Product {productId} is not available in this storefront.",
                statusCode: StatusCodes.Status404NotFound,
                type: "https://tools.ietf.org/html/rfc9110#section-15.5.5")
            : TypedResults.Ok(ToDto(product));
    }

    private static async Task<Results<Ok<BundleDto[]>, ProblemHttpResult>> ListBundles(
        ITenantContext tenantContext,
        AppDbContext db,
        CancellationToken cancellationToken)
    {
        var bundlesEnabled = await db.Tenants
            .AsNoTracking()
            .Where(t => t.Id == tenantContext.TenantId)
            .Select(t => t.BundlesEnabled)
            .SingleOrDefaultAsync(cancellationToken);

        if (!bundlesEnabled)
        {
            return TypedResults.Problem(
                title: "Bundles unavailable",
                detail: "The bundles capability is not enabled for this storefront.",
                statusCode: StatusCodes.Status403Forbidden,
                type: "https://tools.ietf.org/html/rfc9110#section-15.5.4");
        }

        var bundles = await db.Bundles
            .AsNoTracking()
            .OrderBy(b => b.Id)
            .ToListAsync(cancellationToken);

        return TypedResults.Ok(bundles.Select(ToDto).ToArray());
    }

    public static ProductDto ToDto(Product product) => new(
        product.Id,
        product.Slug,
        product.Name,
        product.CategoryId,
        product.Subcategory,
        product.Price,
        product.Tag,
        product.ImageUrl,
        product.Description,
        product.AvailableQty > 0,
        product.OnHandQty,
        product.ReservedQty,
        product.LowStockThreshold,
        product.AvailableQty,
        product.StockStatus);

    private static BundleDto ToDto(Bundle bundle) => new(
        bundle.Id,
        bundle.Name,
        bundle.Subtitle,
        bundle.Description,
        bundle.ImageUrl,
        bundle.ProductIds.ToArray(),
        bundle.BundlePrice,
        bundle.CompareAtPrice,
        bundle.Badge);
}
