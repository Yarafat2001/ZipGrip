using Microsoft.EntityFrameworkCore;
using ZipGrip.Api.Features.Auth;

namespace ZipGrip.Api.Data;

public static class SeedData
{
    public const string DemoEmail = "amina@zipgrip.com";
    public const string DemoPassword = "StrongPass123!";

    public static async Task InitializeAsync(AppDbContext db, IPasswordHasher passwordHasher, CancellationToken cancellationToken = default)
    {
        await db.Database.EnsureCreatedAsync(cancellationToken);

        if (await db.Tenants.AnyAsync(cancellationToken))
        {
            return;
        }

        db.Tenants.AddRange(
            new Tenant
            {
                Id = "zipgrip-dhaka",
                Name = "ZipGrip Dhaka",
                RegionLabel = "Dhaka Metro",
                CurrencyCode = "BDT",
                CurrencySymbol = "৳",
                Announcement = "A LITTLE MORE LIFE, IN EVERY LITTLE THING — SAME-DAY DHAKA DISPATCH.",
                InsideMetroFee = 80,
                OutsideMetroFee = 130,
                BundlesEnabled = true,
                ExpressDeliveryEnabled = true,
                CompanionChatEnabled = true
            },
            new Tenant
            {
                Id = "zipgrip-chattogram",
                Name = "ZipGrip Chattogram",
                RegionLabel = "Chattogram Hub",
                CurrencyCode = "BDT",
                CurrencySymbol = "৳",
                Announcement = "CURATED EVERYDAY FINDS — DELIVERED ACROSS CHATTOGRAM & NATIONWIDE.",
                InsideMetroFee = 90,
                OutsideMetroFee = 140,
                BundlesEnabled = false,
                ExpressDeliveryEnabled = false,
                CompanionChatEnabled = true
            });

        db.Products.AddRange(BuildCatalog(0, "zipgrip-dhaka"));
        db.Products.AddRange(BuildCatalog(100, "zipgrip-chattogram"));

        // Bundles are intentionally only seeded for the tenant whose capability flag is enabled.
        db.Bundles.AddRange(
            new Bundle
            {
                TenantId = "zipgrip-dhaka",
                Id = "bundle-weekend-baker",
                Name = "The Weekend Baker Trio",
                Subtitle = "Cocoa Powder + Dark Chocolate Chips + Madagascar Vanilla",
                Description = "Everything you need for bakery-grade brownies and celebration cakes at home.",
                ImageUrl = "/assets/bundles/weekend-baker.webp",
                ProductIds = [1, 2, 3],
                BundlePrice = 2650,
                CompareAtPrice = 3050,
                Badge = "Save 13%"
            },
            new Bundle
            {
                TenantId = "zipgrip-dhaka",
                Id = "bundle-evening-ritual",
                Name = "Evening Unwind Ritual",
                Subtitle = "Hydrating Face Serum + Nourishing Cream + Botanical Candle",
                Description = "A restorative skincare and ambient fragrance pairing curated for quiet nights in.",
                ImageUrl = "/assets/bundles/evening-ritual.webp",
                ProductIds = [5, 6, 11],
                BundlePrice = 4650,
                CompareAtPrice = 5400,
                Badge = "Save 14%"
            },
            new Bundle
            {
                TenantId = "zipgrip-dhaka",
                Id = "bundle-new-arrival",
                Name = "New Arrival Welcome Gift",
                Subtitle = "Organic Cotton Set + Family Memory Journal + Seasonal Bouquet",
                Description = "Thoughtfully wrapped keepsakes for welcoming a little one home.",
                ImageUrl = "/assets/bundles/new-arrival.webp",
                ProductIds = [14, 18, 19],
                BundlePrice = 4150,
                CompareAtPrice = 4750,
                Badge = "Save 13%"
            });

        db.Users.AddRange(
            new User
            {
                Id = "usr_amina",
                FullName = "Amina Rahman",
                Email = DemoEmail,
                Role = "customer",
                Status = "active",
                PasswordHash = passwordHasher.Hash(DemoPassword),
                CreatedAtUtc = DateTime.UtcNow
            },
            new User
            {
                Id = "usr_support_demo",
                FullName = "Nadia Karim",
                Email = "support@zipgrip.com",
                Role = "support",
                Status = "active",
                PasswordHash = passwordHasher.Hash(DemoPassword),
                CreatedAtUtc = DateTime.UtcNow
            },
            new User
            {
                Id = "usr_manager_demo",
                FullName = "Tariq Hasan",
                Email = "manager@zipgrip.com",
                Role = "manager",
                Status = "active",
                PasswordHash = passwordHasher.Hash(DemoPassword),
                CreatedAtUtc = DateTime.UtcNow
            },
            new User
            {
                Id = "usr_admin_demo",
                FullName = "Farhan Ahmed",
                Email = "admin@zipgrip.com",
                Role = "admin",
                Status = "active",
                PasswordHash = passwordHasher.Hash(DemoPassword),
                CreatedAtUtc = DateTime.UtcNow
            });

        await db.SaveChangesAsync(cancellationToken);
    }

    private static IEnumerable<Product> BuildCatalog(int idOffset, string tenantId)
    {
        (string Slug, string Name, string Category, string Subcategory, decimal Price, string Tag, string Description)[] rows =
        [
            ("dutch-process-cocoa-powder", "Dutch Process Cocoa Powder", "gourmet", "Baking", 850, "Baker's favourite",
                "Velvety, deeply roasted cocoa powder ideal for fudge brownies, layer cakes and hot chocolate."),
            ("dark-chocolate-chips", "Dark Chocolate Chips", "gourmet", "Baking", 1250, "Kitchen essential",
                "60% single-origin dark chocolate baking chips with a clean, balanced melt."),
            ("madagascar-vanilla-extract", "Madagascar Vanilla Extract", "gourmet", "Ingredients", 950, "Baking pick",
                "Small-batch pure vanilla extract steeped for warm, aromatic cakes and custards."),
            ("ceremonial-matcha-green-tea", "Ceremonial Matcha Green Tea", "gourmet", "Tea & Drinks", 1100, "Daily ritual",
                "Stone-ground shade-grown matcha for smooth morning lattes and whisked tea."),
            ("hydrating-face-serum", "Hydrating Face Serum", "beauty", "Skincare", 1850, "Daily care",
                "Lightweight hyaluronic and botanical serum formulated for lasting daily hydration."),
            ("nourishing-face-cream", "Nourishing Face Cream", "beauty", "Skincare", 2200, "Self-care",
                "Rich ceramide barrier cream that restores softness through every season."),
            ("signature-eau-de-parfum", "Signature Eau de Parfum", "beauty", "Fragrance", 4200, "A little luxury",
                "Warm bergamot, white jasmine and cedarwood notes crafted for day-to-evening wear."),
            ("everyday-leather-tote", "Everyday Leather Tote", "style", "Bags", 4800, "Timeless",
                "Supple full-grain carryall with interior laptop sleeve for workdays and weekends."),
            ("leather-card-holder", "Leather Card Holder", "style", "Leather Goods", 1450, "Little detail",
                "Slim vegetable-tanned card sleeve with four quick-access slots and centre pocket."),
            ("mulberry-silk-scarf", "Mulberry Silk Scarf", "style", "Accessories", 1950, "Style note",
                "Hand-rolled pure silk square designed to drape effortlessly with any outfit."),
            ("botanical-scented-candle", "Botanical Scented Candle", "living", "Wellbeing", 1350, "Home ritual",
                "Hand-poured soy wax candle infused with fig leaf and warm amber (45-hour burn)."),
            ("ceramic-serving-bowl", "Ceramic Serving Bowl", "living", "Table & Kitchen", 1750, "Thoughtful detail",
                "Speckled stoneware bowl glazed by hand for family-style salads and warm pastas."),
            ("washed-linen-table-runner", "Washed Linen Table Runner", "living", "Home Decor", 2250, "Home edit",
                "Soft European flax linen runner pre-washed for a relaxed, inviting dining table."),
            ("newborn-organic-cotton-set", "Newborn Organic Cotton Set", "momkids", "Baby Care", 1950, "Little beginnings",
                "Breathable GOTS-certified muslin swaddle, cap and mittens tailored for ages 0–6 months."),
            ("moms-organiser-tote", "Mom's Organiser Tote", "momkids", "Mom's Corner", 2650, "Made for busy days",
                "Spacious structured carryall with wipe-clean lining and insulated bottle pockets."),
            ("wooden-learning-blocks", "Wooden Learning Blocks", "momkids", "Learning", 1250, "Curious little minds",
                "Smooth beechwood stacking blocks finished with child-safe water-based paints (ages 18m+)."),
            ("kids-creative-activity-set", "Kids Creative Activity Set", "momkids", "Kids & Play", 1450, "Play & discover",
                "Screen-free drawing, craft paper and washable beeswax crayon kit for ages 3+."),
            ("family-memory-journal", "Family Memory Journal", "momkids", "Family Gifts", 950, "Keep the moments",
                "Linen-bound archival journal with guided prompts for milestones and family letters."),
            ("fresh-seasonal-bouquet", "Fresh Seasonal Bouquet", "gifting", "Flowers", 1850, "Make it special",
                "Hand-tied morning harvest stems wrapped in kraft paper with a handwritten note card."),
            ("luxury-gift-box", "Luxury Gift Box", "gifting", "Gift Boxes", 2500, "Gift favourite",
                "Ribbon-tied keepsake box pairing a soy candle, artisanal chocolate and custom greeting."),
            ("celebration-hamper", "Celebration Hamper", "gifting", "Celebrations", 3500, "Share the joy",
                "Festive woven hamper curated with gourmet treats, tea and home fragrance accents.")
        ];

        var outOfStockSlugs = new HashSet<string>(StringComparer.Ordinal)
        {
            "mulberry-silk-scarf",
            "washed-linen-table-runner"
        };
        var lowStockSlugs = new HashSet<string>(StringComparer.Ordinal)
        {
            "hydrating-face-serum",
            "ceramic-serving-bowl",
            "luxury-gift-box"
        };

        for (var i = 0; i < rows.Length; i++)
        {
            var row = rows[i];
            var isOut = outOfStockSlugs.Contains(row.Slug);
            var isLow = lowStockSlugs.Contains(row.Slug);
            var onHand = isOut ? 0 : isLow ? 5 : 16 + (i % 14);
            var reserved = isOut ? 0 : isLow ? 1 : i % 3;
            const int threshold = 6;
            yield return new Product
            {
                Id = idOffset + i + 1,
                TenantId = tenantId,
                Slug = row.Slug,
                Name = row.Name,
                CategoryId = row.Category,
                Subcategory = row.Subcategory,
                Price = row.Price,
                Tag = row.Tag,
                ImageUrl = $"/assets/products/{row.Slug}.webp",
                Description = row.Description,
                InStock = onHand - reserved > 0,
                OnHandQty = onHand,
                ReservedQty = reserved,
                LowStockThreshold = threshold
            };
        }
    }
}
