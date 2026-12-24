using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace ZipGrip.Api.Tests;

/// <summary>
/// Boots the real API against a unique temporary SQLite database per factory instance
/// with relaxed rate limits and a dedicated test signing key.
/// </summary>
public class ZipGripApiFactory : WebApplicationFactory<Program>
{
    public const string TestSigningKey = "zipgrip-integration-test-signing-key-at-least-32-bytes-2026";

    private readonly string _dbPath = Path.Combine(
        Path.GetTempPath(),
        $"zipgrip-tests-{Guid.NewGuid():N}.db");

    public int AuthPermitLimit { get; init; } = 5000;
    public int CheckoutPermitLimit { get; init; } = 5000;
    public int CartPermitLimit { get; init; } = 5000;

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");

        builder.ConfigureAppConfiguration((_, config) =>
        {
            config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:Default"] = $"Data Source={_dbPath}",
                ["Jwt:SigningKey"] = TestSigningKey,
                ["Jwt:AlwaysSecureCookies"] = "false",
                ["RateLimiting:AuthPermitLimit"] = AuthPermitLimit.ToString(),
                ["RateLimiting:CheckoutPermitLimit"] = CheckoutPermitLimit.ToString(),
                ["RateLimiting:CartPermitLimit"] = CartPermitLimit.ToString()
            });
        });

        builder.UseSetting("ConnectionStrings:Default", $"Data Source={_dbPath}");
        builder.UseSetting("Jwt:SigningKey", TestSigningKey);
        builder.UseSetting("Jwt:AlwaysSecureCookies", "false");
        builder.UseSetting("RateLimiting:AuthPermitLimit", AuthPermitLimit.ToString());
        builder.UseSetting("RateLimiting:CheckoutPermitLimit", CheckoutPermitLimit.ToString());
        builder.UseSetting("RateLimiting:CartPermitLimit", CartPermitLimit.ToString());
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);

        if (disposing)
        {
            TryDelete(_dbPath);
            TryDelete(_dbPath + "-shm");
            TryDelete(_dbPath + "-wal");
        }
    }

    private static void TryDelete(string path)
    {
        try
        {
            if (File.Exists(path))
            {
                File.Delete(path);
            }
        }
        catch
        {
            // Best-effort cleanup of temp files; the OS temp cleaner removes leftovers.
        }
    }

    public HttpClient NewClient(bool handleCookies = true) =>
        CreateClient(new WebApplicationFactoryClientOptions
        {
            HandleCookies = handleCookies,
            AllowAutoRedirect = false
        });
}
