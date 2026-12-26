using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using ZipGrip.Api.Data;

namespace ZipGrip.Api.Tests;

public sealed class ApiIntegrationTests : IClassFixture<ZipGripApiFactory>
{
    private const string Dhaka = "zipgrip-dhaka";
    private const string Chattogram = "zipgrip-chattogram";

    private readonly ZipGripApiFactory _factory;

    public ApiIntegrationTests(ZipGripApiFactory factory)
    {
        _factory = factory;
    }

    // -----------------------------------------------------------------------
    // Helpers
    // -----------------------------------------------------------------------

    private static HttpRequestMessage Request(
        HttpMethod method,
        string url,
        object? body = null,
        string? tenantId = Dhaka,
        string? cartId = null,
        string? bearer = null,
        string? origin = null)
    {
        var request = new HttpRequestMessage(method, url);
        if (tenantId is not null)
        {
            request.Headers.TryAddWithoutValidation("X-Tenant-Id", tenantId);
        }

        if (cartId is not null)
        {
            request.Headers.TryAddWithoutValidation("X-Cart-Id", cartId);
        }

        if (bearer is not null)
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", bearer);
        }

        if (origin is not null)
        {
            request.Headers.TryAddWithoutValidation("Origin", origin);
        }

        if (body is not null)
        {
            request.Content = JsonContent.Create(body);
        }

        return request;
    }

    private static async Task<JsonElement> ReadJsonAsync(HttpResponseMessage response)
    {
        var stream = await response.Content.ReadAsStreamAsync();
        using var doc = await JsonDocument.ParseAsync(stream);
        return doc.RootElement.Clone();
    }

    private HttpClient Client(bool handleCookies = true) => _factory.NewClient(handleCookies);

    // -----------------------------------------------------------------------
    // Health, headers, caching
    // -----------------------------------------------------------------------

    [Fact]
    public async Task Health_endpoints_report_live_and_ready()
    {
        var client = Client();

        var live = await client.GetAsync("/health/live");
        var ready = await client.GetAsync("/health/ready");

        Assert.Equal(HttpStatusCode.OK, live.StatusCode);
        Assert.Equal(HttpStatusCode.OK, ready.StatusCode);
    }

    [Fact]
    public async Task Security_headers_are_applied_to_api_responses()
    {
        var client = Client();
        var response = await client.SendAsync(Request(HttpMethod.Get, "/api/v1/products"));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("nosniff", response.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal("DENY", response.Headers.GetValues("X-Frame-Options").Single());
        Assert.Equal(
            "strict-origin-when-cross-origin",
            response.Headers.GetValues("Referrer-Policy").Single());
        Assert.Contains("camera=()", response.Headers.GetValues("Permissions-Policy").Single());
        Assert.Equal("same-origin", response.Headers.GetValues("Cross-Origin-Opener-Policy").Single());
        Assert.Contains(
            "default-src 'none'",
            response.Headers.GetValues("Content-Security-Policy").Single());
        Assert.Contains(
            "max-age=31536000",
            response.Headers.GetValues("Strict-Transport-Security").Single());
    }

    [Fact]
    public async Task Responses_are_brotli_and_gzip_compressed_when_requested()
    {
        var client = Client();

        var brRequest = Request(HttpMethod.Get, "/api/v1/products?search=cocoa&enc=br");
        brRequest.Headers.TryAddWithoutValidation("Accept-Encoding", "br");
        var brResponse = await client.SendAsync(brRequest);
        Assert.Equal(HttpStatusCode.OK, brResponse.StatusCode);
        Assert.Contains("br", brResponse.Content.Headers.ContentEncoding);

        var gzipRequest = Request(HttpMethod.Get, "/api/v1/products?search=cocoa&enc=gzip");
        gzipRequest.Headers.TryAddWithoutValidation("Accept-Encoding", "gzip");
        var gzipResponse = await client.SendAsync(gzipRequest);
        Assert.Equal(HttpStatusCode.OK, gzipResponse.StatusCode);
        Assert.Contains("gzip", gzipResponse.Content.Headers.ContentEncoding);

        var plainResponse = await client.SendAsync(
            Request(HttpMethod.Get, "/api/v1/products?search=cocoa&enc=none"));
        Assert.Equal(HttpStatusCode.OK, plainResponse.StatusCode);
        Assert.Empty(plainResponse.Content.Headers.ContentEncoding);
    }

    // -----------------------------------------------------------------------
    // Tenants
    // -----------------------------------------------------------------------

    [Fact]
    public async Task Tenants_list_returns_dhaka_first_with_capability_flags()
    {
        var client = Client();
        var request = Request(HttpMethod.Get, "/api/v1/tenants", tenantId: null);
        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var tenants = await ReadJsonAsync(response);
        Assert.Equal(JsonValueKind.Array, tenants.ValueKind);
        Assert.Equal(2, tenants.GetArrayLength());

        var dhaka = tenants[0];
        Assert.Equal(Dhaka, dhaka.GetProperty("id").GetString());
        Assert.True(dhaka.GetProperty("features").GetProperty("bundles_enabled").GetBoolean());
        Assert.Equal(80, dhaka.GetProperty("deliveryFees").GetProperty("insideMetro").GetDecimal());
        Assert.Equal(130, dhaka.GetProperty("deliveryFees").GetProperty("outsideMetro").GetDecimal());

        var chattogram = tenants[1];
        Assert.Equal(Chattogram, chattogram.GetProperty("id").GetString());
        Assert.False(chattogram.GetProperty("features").GetProperty("bundles_enabled").GetBoolean());
        Assert.Equal(90, chattogram.GetProperty("deliveryFees").GetProperty("insideMetro").GetDecimal());
    }

    [Fact]
    public async Task Tenant_config_returns_flags_or_404()
    {
        var client = Client();

        var ok = await client.SendAsync(
            Request(HttpMethod.Get, $"/api/v1/tenants/{Dhaka}/config", tenantId: null));
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        var config = await ReadJsonAsync(ok);
        Assert.Equal("ZipGrip Dhaka", config.GetProperty("name").GetString());
        Assert.Equal("BDT", config.GetProperty("currencyCode").GetString());
        Assert.True(config.GetProperty("features").GetProperty("express_delivery_enabled").GetBoolean());

        var missing = await client.SendAsync(
            Request(HttpMethod.Get, "/api/v1/tenants/zipgrip-atlantis/config", tenantId: null));
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        Assert.Equal("application/problem+json", missing.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task Missing_invalid_or_unknown_tenant_header_is_rejected()
    {
        var client = Client();

        var missing = await client.SendAsync(
            Request(HttpMethod.Get, "/api/v1/products", tenantId: null));
        Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);
        var missingProblem = await ReadJsonAsync(missing);
        Assert.Equal("Tenant header required", missingProblem.GetProperty("title").GetString());

        var invalid = await client.SendAsync(
            Request(HttpMethod.Get, "/api/v1/products", tenantId: "bad tenant!"));
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Equal("Invalid tenant", (await ReadJsonAsync(invalid)).GetProperty("title").GetString());

        var unknown = await client.SendAsync(
            Request(HttpMethod.Get, "/api/v1/products", tenantId: "zipgrip-atlantis"));
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
        Assert.Equal("Tenant not found", (await ReadJsonAsync(unknown)).GetProperty("title").GetString());
    }

    // -----------------------------------------------------------------------
    // Catalog & bundles
    // -----------------------------------------------------------------------

    [Fact]
    public async Task Product_list_supports_filters_and_tenant_isolation()
    {
        var client = Client();

        var all = await client.SendAsync(Request(HttpMethod.Get, "/api/v1/products?category=all"));
        Assert.Equal(HttpStatusCode.OK, all.StatusCode);
        var allProducts = await ReadJsonAsync(all);
        Assert.Equal(21, allProducts.GetArrayLength());
        var first = allProducts[0];
        Assert.Equal(1, first.GetProperty("id").GetInt32());
        Assert.Equal("dutch-process-cocoa-powder", first.GetProperty("slug").GetString());
        Assert.Equal(850, first.GetProperty("price").GetDecimal());
        Assert.Equal("/assets/products/dutch-process-cocoa-powder.webp", first.GetProperty("imageUrl").GetString());
        Assert.All(
            allProducts.EnumerateArray(),
            p => Assert.StartsWith("/assets/products/", p.GetProperty("imageUrl").GetString()));

        var gourmet = await client.SendAsync(Request(HttpMethod.Get, "/api/v1/products?category=gourmet"));
        Assert.Equal(4, (await ReadJsonAsync(gourmet)).GetArrayLength());

        var momsCorner = await client.SendAsync(
            Request(HttpMethod.Get, $"/api/v1/products?category=momkids&subcategory={Uri.EscapeDataString("Mom's Corner")}"));
        var momsItems = await ReadJsonAsync(momsCorner);
        Assert.Equal(1, momsItems.GetArrayLength());
        Assert.Equal("moms-organiser-tote", momsItems[0].GetProperty("slug").GetString());

        var search = await client.SendAsync(Request(HttpMethod.Get, "/api/v1/products?search=vanilla"));
        var searchItems = await ReadJsonAsync(search);
        Assert.Equal(1, searchItems.GetArrayLength());
        Assert.Equal("madagascar-vanilla-extract", searchItems[0].GetProperty("slug").GetString());

        var chattogram = await client.SendAsync(
            Request(HttpMethod.Get, "/api/v1/products?category=all", tenantId: Chattogram));
        var chattogramItems = await ReadJsonAsync(chattogram);
        Assert.Equal(21, chattogramItems.GetArrayLength());
        Assert.Equal(101, chattogramItems[0].GetProperty("id").GetInt32());
    }

    [Fact]
    public async Task Single_product_returns_404_for_other_tenants_catalog()
    {
        var client = Client();

        var own = await client.SendAsync(Request(HttpMethod.Get, "/api/v1/products/1"));
        Assert.Equal(HttpStatusCode.OK, own.StatusCode);
        Assert.Equal("Dutch Process Cocoa Powder", (await ReadJsonAsync(own)).GetProperty("name").GetString());

        // Product 101 belongs to Chattogram; a Dhaka request must not see it.
        var foreign = await client.SendAsync(Request(HttpMethod.Get, "/api/v1/products/101"));
        Assert.Equal(HttpStatusCode.NotFound, foreign.StatusCode);
        Assert.Equal("Product not found", (await ReadJsonAsync(foreign)).GetProperty("title").GetString());

        var chattogramOwn = await client.SendAsync(
            Request(HttpMethod.Get, "/api/v1/products/101", tenantId: Chattogram));
        Assert.Equal(HttpStatusCode.OK, chattogramOwn.StatusCode);
        Assert.Equal(
            "dutch-process-cocoa-powder",
            (await ReadJsonAsync(chattogramOwn)).GetProperty("slug").GetString());
    }

    [Fact]
    public async Task Bundles_are_gated_by_tenant_capability_flag()
    {
        var client = Client();

        var dhaka = await client.SendAsync(Request(HttpMethod.Get, "/api/v1/bundles"));
        Assert.Equal(HttpStatusCode.OK, dhaka.StatusCode);
        var bundles = await ReadJsonAsync(dhaka);
        Assert.Equal(3, bundles.GetArrayLength());
        Assert.All(
            bundles.EnumerateArray(),
            b => Assert.StartsWith("/assets/bundles/", b.GetProperty("imageUrl").GetString()));
        var weekendBaker = bundles.EnumerateArray().Single(b => b.GetProperty("id").GetString() == "bundle-weekend-baker");
        Assert.Equal(
            new[] { 1, 2, 3 },
            weekendBaker.GetProperty("productIds").EnumerateArray().Select(x => x.GetInt32()).ToArray());

        var chattogram = await client.SendAsync(
            Request(HttpMethod.Get, "/api/v1/bundles", tenantId: Chattogram));
        Assert.Equal(HttpStatusCode.Forbidden, chattogram.StatusCode);
        Assert.Equal("application/problem+json", chattogram.Content.Headers.ContentType?.MediaType);
        var problem = await ReadJsonAsync(chattogram);
        Assert.Equal("Bundles unavailable", problem.GetProperty("title").GetString());
    }

    // -----------------------------------------------------------------------
    // Cart
    // -----------------------------------------------------------------------

    [Fact]
    public async Task Cart_validates_identifiers_and_line_items()
    {
        var client = Client();

        var missingHeader = await client.SendAsync(Request(HttpMethod.Get, "/api/v1/cart"));
        Assert.Equal(HttpStatusCode.BadRequest, missingHeader.StatusCode);

        var shortId = await client.SendAsync(Request(HttpMethod.Get, "/api/v1/cart", cartId: "short"));
        Assert.Equal(HttpStatusCode.BadRequest, shortId.StatusCode);
        Assert.Equal("Invalid cart identifier", (await ReadJsonAsync(shortId)).GetProperty("title").GetString());

        var badChars = await client.SendAsync(
            Request(HttpMethod.Get, "/api/v1/cart", cartId: "cart id with spaces!!"));
        Assert.Equal(HttpStatusCode.BadRequest, badChars.StatusCode);

        var overMax = await client.SendAsync(Request(
            HttpMethod.Put,
            "/api/v1/cart",
            new { items = new[] { new { productId = 1, quantity = 21 } } },
            cartId: "validation-cart-00001"));
        Assert.Equal(HttpStatusCode.BadRequest, overMax.StatusCode);
        var overMaxProblem = await ReadJsonAsync(overMax);
        Assert.Equal(400, overMaxProblem.GetProperty("status").GetInt32());
        Assert.Contains("Quantity", overMaxProblem.GetProperty("errors").GetRawText());

        var duplicate = await client.SendAsync(Request(
            HttpMethod.Put,
            "/api/v1/cart",
            new
            {
                items = new[]
                {
                    new { productId = 1, quantity = 1 },
                    new { productId = 1, quantity = 2 }
                }
            },
            cartId: "validation-cart-00002"));
        Assert.Equal(HttpStatusCode.BadRequest, duplicate.StatusCode);
        var duplicateErrors = (await ReadJsonAsync(duplicate)).GetProperty("errors");
        Assert.Contains("Duplicate products", duplicateErrors.GetProperty("Items")[0].GetString());

        var foreignProduct = await client.SendAsync(Request(
            HttpMethod.Put,
            "/api/v1/cart",
            new { items = new[] { new { productId = 101, quantity = 1 } } },
            cartId: "validation-cart-00003"));
        Assert.Equal(HttpStatusCode.BadRequest, foreignProduct.StatusCode);
        Assert.Equal(
            "Invalid cart identifier",
            (await ReadJsonAsync(foreignProduct)).GetProperty("title").GetString());
    }

    [Fact]
    public async Task Cart_round_trips_and_is_isolated_per_tenant()
    {
        var client = Client();
        const string cartId = "roundtrip-cart-000000001";

        var initial = await client.SendAsync(Request(HttpMethod.Get, "/api/v1/cart", cartId: cartId));
        Assert.Equal(HttpStatusCode.OK, initial.StatusCode);
        Assert.Equal(0, (await ReadJsonAsync(initial)).GetProperty("items").GetArrayLength());

        var put = await client.SendAsync(Request(
            HttpMethod.Put,
            "/api/v1/cart",
            new
            {
                items = new[]
                {
                    new { productId = 1, quantity = 2 },
                    new { productId = 5, quantity = 1 }
                }
            },
            cartId: cartId));
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        var putBody = await ReadJsonAsync(put);
        Assert.Equal(2, putBody.GetProperty("items").GetArrayLength());

        var fetched = await client.SendAsync(Request(HttpMethod.Get, "/api/v1/cart", cartId: cartId));
        var fetchedItems = (await ReadJsonAsync(fetched)).GetProperty("items");
        Assert.Equal(2, fetchedItems.GetArrayLength());
        Assert.Equal(1, fetchedItems[0].GetProperty("productId").GetInt32());
        Assert.Equal(2, fetchedItems[0].GetProperty("quantity").GetInt32());
        Assert.Equal(5, fetchedItems[1].GetProperty("productId").GetInt32());

        // Same opaque cart id under Chattogram resolves to an independent, empty cart.
        var otherTenant = await client.SendAsync(
            Request(HttpMethod.Get, "/api/v1/cart", tenantId: Chattogram, cartId: cartId));
        Assert.Equal(HttpStatusCode.OK, otherTenant.StatusCode);
        Assert.Equal(0, (await ReadJsonAsync(otherTenant)).GetProperty("items").GetArrayLength());

        // A DELETE from the other tenant must not clear Dhaka's cart.
        var foreignDelete = await client.SendAsync(
            Request(HttpMethod.Delete, "/api/v1/cart", tenantId: Chattogram, cartId: cartId));
        Assert.Equal(HttpStatusCode.NoContent, foreignDelete.StatusCode);
        var stillThere = await client.SendAsync(Request(HttpMethod.Get, "/api/v1/cart", cartId: cartId));
        Assert.Equal(2, (await ReadJsonAsync(stillThere)).GetProperty("items").GetArrayLength());

        var clear = await client.SendAsync(Request(HttpMethod.Delete, "/api/v1/cart", cartId: cartId));
        Assert.Equal(HttpStatusCode.NoContent, clear.StatusCode);
        var afterClear = await client.SendAsync(Request(HttpMethod.Get, "/api/v1/cart", cartId: cartId));
        Assert.Equal(0, (await ReadJsonAsync(afterClear)).GetProperty("items").GetArrayLength());
    }

    // -----------------------------------------------------------------------
    // Orders
    // -----------------------------------------------------------------------

    [Fact]
    public async Task Order_is_created_with_server_pricing_and_clears_the_cart()
    {
        var client = Client();
        const string cartId = "order-flow-cart-0000001";

        var put = await client.SendAsync(Request(
            HttpMethod.Put,
            "/api/v1/cart",
            new { items = new[] { new { productId = 1, quantity = 1 } } },
            cartId: cartId));
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);

        var create = await client.SendAsync(Request(
            HttpMethod.Post,
            "/api/v1/orders",
            new
            {
                customerName = "Amina Rahman",
                customerPhone = "01712345678",
                customerEmail = "amina@zipgrip.com",
                address = "House 12, Road 5, Dhanmondi",
                area = "Dhanmondi",
                district = "Dhaka",
                deliveryNote = "Call on arrival",
                deliveryZone = "inside_metro",
                paymentMethod = "cash_on_delivery",
                items = new[] { new { productId = 1, quantity = 1 } }
            },
            cartId: cartId));

        Assert.Equal(HttpStatusCode.Created, create.StatusCode);
        var confirmation = await ReadJsonAsync(create);
        var orderNumber = confirmation.GetProperty("orderNumber").GetString();
        Assert.Matches(new Regex("^ZG-[0-9]{6}$"), orderNumber);
        Assert.Equal(Dhaka, confirmation.GetProperty("tenantId").GetString());
        Assert.Equal("Confirmed", confirmation.GetProperty("status").GetString());
        Assert.Equal(850m, confirmation.GetProperty("subtotal").GetDecimal());
        Assert.Equal(80m, confirmation.GetProperty("deliveryFee").GetDecimal());
        Assert.Equal(930m, confirmation.GetProperty("total").GetDecimal());
        Assert.Equal(
            $"/api/v1/orders/{orderNumber}",
            create.Headers.Location?.OriginalString);

        var location = create.Headers.Location!.OriginalString;
        var fetched = await client.SendAsync(Request(HttpMethod.Get, location));
        Assert.Equal(HttpStatusCode.OK, fetched.StatusCode);
        Assert.Equal(orderNumber, (await ReadJsonAsync(fetched)).GetProperty("orderNumber").GetString());

        // Orders are tenant-scoped.
        var foreign = await client.SendAsync(
            Request(HttpMethod.Get, $"/api/v1/orders/{orderNumber}", tenantId: Chattogram));
        Assert.Equal(HttpStatusCode.NotFound, foreign.StatusCode);

        // Checkout clears the persisted bag in the same transaction.
        var cart = await client.SendAsync(Request(HttpMethod.Get, "/api/v1/cart", cartId: cartId));
        Assert.Equal(0, (await ReadJsonAsync(cart)).GetProperty("items").GetArrayLength());
    }

    [Fact]
    public async Task Order_outside_metro_uses_outside_fee()
    {
        var client = Client();
        var create = await client.SendAsync(Request(
            HttpMethod.Post,
            "/api/v1/orders",
            new
            {
                customerName = "Amina Rahman",
                customerPhone = "+880 1712-345678",
                customerEmail = (string?)null,
                address = "House 7, Road 2, Halishahar",
                area = "Halishahar",
                district = "Chattogram",
                deliveryNote = (string?)null,
                deliveryZone = "outside_metro",
                paymentMethod = "cash_on_delivery",
                items = new[]
                {
                    new { productId = 2, quantity = 2 },
                    new { productId = 3, quantity = 1 }
                }
            }));

        Assert.Equal(HttpStatusCode.Created, create.StatusCode);
        var confirmation = await ReadJsonAsync(create);
        // 2 x 1250 + 950 = 3450; outside-metro fee 130.
        Assert.Equal(3450m, confirmation.GetProperty("subtotal").GetDecimal());
        Assert.Equal(130m, confirmation.GetProperty("deliveryFee").GetDecimal());
        Assert.Equal(3580m, confirmation.GetProperty("total").GetDecimal());
    }

    [Fact]
    public async Task Order_validation_rejects_bad_input_online_payment_and_foreign_products()
    {
        var client = Client();

        var invalid = await client.SendAsync(Request(
            HttpMethod.Post,
            "/api/v1/orders",
            new
            {
                customerName = "A",
                customerPhone = "123",
                customerEmail = "not-an-email",
                address = "",
                area = "",
                district = "",
                deliveryZone = "inside_metro",
                paymentMethod = "bkash",
                items = Array.Empty<object>()
            }));
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Equal("application/problem+json", invalid.Content.Headers.ContentType?.MediaType);
        var errors = (await ReadJsonAsync(invalid)).GetProperty("errors");
        Assert.True(errors.TryGetProperty("Items", out _));
        Assert.True(errors.TryGetProperty("CustomerPhone", out _));
        Assert.True(errors.TryGetProperty("CustomerEmail", out _));
        Assert.True(errors.TryGetProperty("PaymentMethod", out var paymentErrors));
        Assert.Contains("Cash on Delivery", paymentErrors[0].GetString());

        var foreignProduct = await client.SendAsync(Request(
            HttpMethod.Post,
            "/api/v1/orders",
            new
            {
                customerName = "Amina Rahman",
                customerPhone = "01712345678",
                customerEmail = "amina@zipgrip.com",
                address = "House 12, Road 5, Dhanmondi",
                area = "Dhanmondi",
                district = "Dhaka",
                deliveryZone = "inside_metro",
                paymentMethod = "cash_on_delivery",
                items = new[] { new { productId = 101, quantity = 1 } }
            }));
        Assert.Equal(HttpStatusCode.BadRequest, foreignProduct.StatusCode);
        var foreignErrors = (await ReadJsonAsync(foreignProduct)).GetProperty("errors");
        Assert.Contains(
            "unavailable",
            foreignErrors.GetProperty("Items")[0].GetString(),
            StringComparison.OrdinalIgnoreCase);
    }

    // -----------------------------------------------------------------------
    // Auth
    // -----------------------------------------------------------------------

    [Fact]
    public async Task Register_validates_and_creates_unique_accounts()
    {
        var client = Client(handleCookies: false);
        var email = $"newuser-{Guid.NewGuid():N}@zipgrip.com";

        var weak = await client.SendAsync(Request(
            HttpMethod.Post,
            "/api/v1/auth/register",
            new { fullName = "New User", email = "not-an-email", password = "short" }));
        Assert.Equal(HttpStatusCode.BadRequest, weak.StatusCode);
        var weakErrors = (await ReadJsonAsync(weak)).GetProperty("errors");
        Assert.True(weakErrors.TryGetProperty("Email", out _));
        Assert.True(weakErrors.TryGetProperty("Password", out _));

        var created = await client.SendAsync(Request(
            HttpMethod.Post,
            "/api/v1/auth/register",
            new { fullName = "New User", email = email, password = "FreshPass123" }));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var session = await ReadJsonAsync(created);
        Assert.Equal(email, session.GetProperty("email").GetString());
        Assert.Equal(Dhaka, session.GetProperty("tenantId").GetString());
        Assert.False(string.IsNullOrWhiteSpace(session.GetProperty("accessToken").GetString()));
        Assert.StartsWith("usr_", session.GetProperty("userId").GetString());

        var setCookie = created.Headers.GetValues("Set-Cookie").Single(c => c.StartsWith("zipgrip_refresh=", StringComparison.Ordinal));
        Assert.Contains("httponly", setCookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=strict", setCookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("path=/api/v1/auth", setCookie, StringComparison.OrdinalIgnoreCase);

        var duplicate = await client.SendAsync(Request(
            HttpMethod.Post,
            "/api/v1/auth/register",
            new { fullName = "New User", email = email.ToUpperInvariant(), password = "FreshPass123" }));
        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
        Assert.Equal(
            "Email already registered",
            (await ReadJsonAsync(duplicate)).GetProperty("title").GetString());
    }

    [Fact]
    public async Task Demo_login_issues_bearer_token_and_me_returns_profile()
    {
        var client = Client();

        var wrong = await client.SendAsync(Request(
            HttpMethod.Post,
            "/api/v1/auth/login",
            new { email = SeedData.DemoEmail, password = "WrongPass123!" }));
        Assert.Equal(HttpStatusCode.Unauthorized, wrong.StatusCode);

        var login = await client.SendAsync(Request(
            HttpMethod.Post,
            "/api/v1/auth/login",
            new { email = SeedData.DemoEmail, password = SeedData.DemoPassword }));
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        var session = await ReadJsonAsync(login);
        var accessToken = session.GetProperty("accessToken").GetString()!;
        Assert.Equal("Amina Rahman", session.GetProperty("fullName").GetString());
        Assert.Equal("usr_amina", session.GetProperty("userId").GetString());

        var me = await client.SendAsync(Request(HttpMethod.Get, "/api/v1/auth/me", bearer: accessToken));
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);
        var profile = await ReadJsonAsync(me);
        Assert.Equal("usr_amina", profile.GetProperty("userId").GetString());
        Assert.Equal("Amina Rahman", profile.GetProperty("fullName").GetString());
        Assert.Equal(SeedData.DemoEmail, profile.GetProperty("email").GetString());

        var anonymous = await client.SendAsync(Request(HttpMethod.Get, "/api/v1/auth/me"));
        Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        Assert.Equal("application/problem+json", anonymous.Content.Headers.ContentType?.MediaType);
        Assert.Equal("Unauthorized", (await ReadJsonAsync(anonymous)).GetProperty("title").GetString());
    }

    [Fact]
    public async Task Refresh_rotates_cookie_and_rejects_replayed_tokens()
    {
        var client = Client(handleCookies: false);

        var login = await client.SendAsync(Request(
            HttpMethod.Post,
            "/api/v1/auth/login",
            new { email = SeedData.DemoEmail, password = SeedData.DemoPassword }));
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        var firstCookie = ExtractRefreshCookie(login);

        var refresh1 = await client.SendAsync(Request(
            HttpMethod.Post,
            "/api/v1/auth/refresh",
            bearer: null,
            tenantId: Dhaka));
        Assert.NotEqual(HttpStatusCode.OK, refresh1.StatusCode); // sanity: cookie was not sent

        var withCookie = Request(HttpMethod.Post, "/api/v1/auth/refresh");
        withCookie.Headers.TryAddWithoutValidation("Cookie", firstCookie);
        var rotated = await client.SendAsync(withCookie);
        Assert.Equal(HttpStatusCode.OK, rotated.StatusCode);
        var secondCookie = ExtractRefreshCookie(rotated);
        Assert.NotEqual(firstCookie, secondCookie);

        // Replaying the rotated-out cookie is rejected.
        var replay = Request(HttpMethod.Post, "/api/v1/auth/refresh");
        replay.Headers.TryAddWithoutValidation("Cookie", firstCookie);
        var replayResponse = await client.SendAsync(replay);
        Assert.Equal(HttpStatusCode.Unauthorized, replayResponse.StatusCode);
        Assert.Equal("Session expired", (await ReadJsonAsync(replayResponse)).GetProperty("title").GetString());

        // The newly rotated cookie still works.
        var next = Request(HttpMethod.Post, "/api/v1/auth/refresh");
        next.Headers.TryAddWithoutValidation("Cookie", secondCookie);
        var nextResponse = await client.SendAsync(next);
        Assert.Equal(HttpStatusCode.OK, nextResponse.StatusCode);
        var thirdCookie = ExtractRefreshCookie(nextResponse);

        // Logout revokes the active refresh token and clears the cookie.
        var logout = Request(HttpMethod.Post, "/api/v1/auth/logout");
        logout.Headers.TryAddWithoutValidation("Cookie", thirdCookie);
        var logoutResponse = await client.SendAsync(logout);
        Assert.Equal(HttpStatusCode.NoContent, logoutResponse.StatusCode);
        var cleared = logoutResponse.Headers.GetValues("Set-Cookie").Single(c => c.StartsWith("zipgrip_refresh=", StringComparison.Ordinal));
        Assert.Contains("expires=thu, 01 jan 1970", cleared, StringComparison.OrdinalIgnoreCase);

        var afterLogout = Request(HttpMethod.Post, "/api/v1/auth/refresh");
        afterLogout.Headers.TryAddWithoutValidation("Cookie", thirdCookie);
        var afterLogoutResponse = await client.SendAsync(afterLogout);
        Assert.Equal(HttpStatusCode.Unauthorized, afterLogoutResponse.StatusCode);
    }

    [Fact]
    public async Task Refresh_without_cookie_is_unauthorized()
    {
        var client = Client(handleCookies: false);
        var response = await client.SendAsync(Request(HttpMethod.Post, "/api/v1/auth/refresh"));
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("Session expired", (await ReadJsonAsync(response)).GetProperty("title").GetString());
    }

    private static string ExtractRefreshCookie(HttpResponseMessage response)
    {
        var setCookie = response.Headers.GetValues("Set-Cookie")
            .Single(c => c.StartsWith("zipgrip_refresh=", StringComparison.Ordinal));
        return setCookie.Split(';', 2)[0];
    }

    // -----------------------------------------------------------------------
    // CORS
    // -----------------------------------------------------------------------

    [Fact]
    public async Task Cors_allows_configured_spa_origin_and_rejects_others()
    {
        var client = Client(handleCookies: false);

        var allowed = await client.SendAsync(
            Request(HttpMethod.Get, "/api/v1/tenants", tenantId: null, origin: "http://localhost:3000"));
        Assert.Equal(HttpStatusCode.OK, allowed.StatusCode);
        Assert.Equal("http://localhost:3000", allowed.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.Equal("true", allowed.Headers.GetValues("Access-Control-Allow-Credentials").Single());

        var denied = await client.SendAsync(
            Request(HttpMethod.Get, "/api/v1/tenants", tenantId: null, origin: "https://evil.example"));
        Assert.Equal(HttpStatusCode.OK, denied.StatusCode);
        Assert.False(denied.Headers.Contains("Access-Control-Allow-Origin"));

        var preflight = new HttpRequestMessage(HttpMethod.Options, "/api/v1/cart");
        preflight.Headers.TryAddWithoutValidation("Origin", "http://localhost:3000");
        preflight.Headers.TryAddWithoutValidation("Access-Control-Request-Method", "PUT");
        preflight.Headers.TryAddWithoutValidation("Access-Control-Request-Headers", "content-type,x-tenant-id,x-cart-id");
        var preflightResponse = await client.SendAsync(preflight);
        Assert.Equal(HttpStatusCode.NoContent, preflightResponse.StatusCode);
        Assert.Equal("http://localhost:3000", preflightResponse.Headers.GetValues("Access-Control-Allow-Origin").Single());
        var allowedHeaders = preflightResponse.Headers.GetValues("Access-Control-Allow-Headers").Single();
        Assert.Contains("x-cart-id", allowedHeaders, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("x-tenant-id", allowedHeaders, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("PUT", preflightResponse.Headers.GetValues("Access-Control-Allow-Methods").Single());
    }

    // -----------------------------------------------------------------------
    // Dynamic Capability RBAC, Team CRUD Safety Guards, Live Stock & AuditLog
    // -----------------------------------------------------------------------

    [Fact]
    public async Task Capability_policies_enforce_rbac_and_return_rfc7807_403()
    {
        var client = Client();

        async Task<string> LoginAsAsync(string email)
        {
            var login = await client.SendAsync(Request(
                HttpMethod.Post,
                "/api/v1/auth/login",
                body: new { email, password = SeedData.DemoPassword }));
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            return (await ReadJsonAsync(login)).GetProperty("accessToken").GetString()!;
        }

        var customerToken = await LoginAsAsync("amina@zipgrip.com");
        var supportToken = await LoginAsAsync("support@zipgrip.com");
        var managerToken = await LoginAsAsync("manager@zipgrip.com");
        var adminToken = await LoginAsAsync("admin@zipgrip.com");

        // Customer blocked from overview with RFC 7807 403
        var customerOverview = await client.SendAsync(
            Request(HttpMethod.Get, "/api/v1/admin/overview", bearer: customerToken));
        Assert.Equal(HttpStatusCode.Forbidden, customerOverview.StatusCode);
        Assert.Equal("application/problem+json", customerOverview.Content.Headers.ContentType?.MediaType);

        // Support gets support-scoped SLA cards, blocked from stock adjustment and users.manage
        var supportOverview = await client.SendAsync(
            Request(HttpMethod.Get, "/api/v1/admin/overview", bearer: supportToken));
        Assert.Equal(HttpStatusCode.OK, supportOverview.StatusCode);
        var supportJson = await ReadJsonAsync(supportOverview);
        Assert.Equal("support", supportJson.GetProperty("slaScope").GetString());
        Assert.Equal(4, supportJson.GetProperty("slaMetrics").GetArrayLength());

        var supportStockDeny = await client.SendAsync(
            Request(HttpMethod.Post, "/api/v1/admin/products/1/stock",
                bearer: supportToken,
                body: new { mode = "delta", quantity = 5, reason = "Restock" }));
        Assert.Equal(HttpStatusCode.Forbidden, supportStockDeny.StatusCode);

        // Store Manager adjusts live stock with reason, blocked from users.manage
        var managerStockOk = await client.SendAsync(
            Request(HttpMethod.Post, "/api/v1/admin/products/1/stock",
                bearer: managerToken,
                body: new { mode = "set", quantity = 25, reason = "Restock", note = "Gulshan morning intake" }));
        Assert.Equal(HttpStatusCode.OK, managerStockOk.StatusCode);
        var stockJson = await ReadJsonAsync(managerStockOk);
        Assert.Equal(25, stockJson.GetProperty("onHandQty").GetInt32());
        Assert.Equal("in_stock", stockJson.GetProperty("stockStatus").GetString());

        var managerUsersDeny = await client.SendAsync(
            Request(HttpMethod.Get, "/api/v1/admin/users", bearer: managerToken));
        Assert.Equal(HttpStatusCode.Forbidden, managerUsersDeny.StatusCode);

        // Administrator performs Team CRUD, cannot delete self or last active admin, and sees AuditLog
        var createRes = await client.SendAsync(
            Request(HttpMethod.Post, "/api/v1/admin/users",
                bearer: adminToken,
                body: new
                {
                    fullName = "Sadia Chowdhury",
                    email = "sadia.ops@zipgrip.com",
                    role = "support",
                    status = "active",
                    capabilityOverrides = new[] { "inventory.write" }
                }));
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var createdUser = await ReadJsonAsync(createRes);
        var createdId = createdUser.GetProperty("userId").GetString()!;

        // Self-delete blocked with 409 Conflict
        var selfDelete = await client.SendAsync(
            Request(HttpMethod.Delete, "/api/v1/admin/users/usr_admin_demo", bearer: adminToken));
        Assert.Equal(HttpStatusCode.Conflict, selfDelete.StatusCode);

        // Suspend and then delete the created user
        var suspendRes = await client.SendAsync(
            Request(HttpMethod.Patch, $"/api/v1/admin/users/{createdId}",
                bearer: adminToken,
                body: new { status = "suspended", reason = "Shift ended" }));
        Assert.Equal(HttpStatusCode.OK, suspendRes.StatusCode);
        Assert.Equal("suspended", (await ReadJsonAsync(suspendRes)).GetProperty("status").GetString());

        var deleteRes = await client.SendAsync(
            Request(HttpMethod.Delete, $"/api/v1/admin/users/{createdId}", bearer: adminToken));
        Assert.Equal(HttpStatusCode.OK, deleteRes.StatusCode);

        // Audit logs record stock adjustment, user creation, suspension, and deletion
        var auditRes = await client.SendAsync(
            Request(HttpMethod.Get, "/api/v1/admin/audit-logs", bearer: adminToken));
        Assert.Equal(HttpStatusCode.OK, auditRes.StatusCode);
        var auditEntries = (await ReadJsonAsync(auditRes)).GetProperty("entries");
        var actions = auditEntries.EnumerateArray().Select(e => e.GetProperty("action").GetString()).ToList();
        Assert.Contains("inventory.adjusted", actions);
        Assert.Contains("user.created", actions);
        Assert.Contains("user.suspended", actions);
        Assert.Contains("user.deleted", actions);
    }
}

public sealed class RateLimitTests
{
    [Fact]
    public async Task Auth_endpoints_return_429_with_retry_after_once_limit_is_hit()
    {
        using var factory = new ZipGripApiFactory { AuthPermitLimit = 2 };
        var client = factory.NewClient(handleCookies: false);

        HttpRequestMessage Login() => new(HttpMethod.Post, "/api/v1/auth/login")
        {
            Content = JsonContent.Create(new { email = "amina@zipgrip.com", password = "WrongPass123!" }),
            Headers = { { "X-Tenant-Id", "zipgrip-dhaka" } }
        };

        var first = await client.SendAsync(Login());
        var second = await client.SendAsync(Login());
        var third = await client.SendAsync(Login());

        Assert.Equal(HttpStatusCode.Unauthorized, first.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, second.StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, third.StatusCode);
        Assert.Equal("application/problem+json", third.Content.Headers.ContentType?.MediaType);
        Assert.True(third.Headers.TryGetValues("Retry-After", out var retryAfter));
        Assert.True(int.Parse(retryAfter.Single(), System.Globalization.CultureInfo.InvariantCulture) >= 1);

        var problem = await ReadJsonAsync(third);
        Assert.Equal("Too many requests", problem.GetProperty("title").GetString());
        Assert.Equal(429, problem.GetProperty("status").GetInt32());
    }

    private static async Task<JsonElement> ReadJsonAsync(HttpResponseMessage response)
    {
        var stream = await response.Content.ReadAsStreamAsync();
        using var doc = await JsonDocument.ParseAsync(stream);
        return doc.RootElement.Clone();
    }
}
