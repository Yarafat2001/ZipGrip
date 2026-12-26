using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using ZipGrip.Api.Data;

namespace ZipGrip.Api.Features.Auth;

public sealed record RegisterRequest(string FullName, string Email, string Password);

public sealed record LoginRequest(string Email, string Password);

public sealed record AuthSessionDto(
    string UserId,
    string FullName,
    string Email,
    string Role,
    string Status,
    string[] Permissions,
    string TenantId,
    string AccessToken,
    DateTime AccessTokenExpiresAtUtc);

public sealed record UserProfileDto(
    string UserId,
    string FullName,
    string Email,
    string Role,
    string Status,
    string[] Permissions);

/// <summary>
/// Issues short-lived JWT access tokens and rotating, hashed refresh tokens stored in an
/// HttpOnly cookie scoped to the auth routes.
/// </summary>
public sealed class AuthSessionService(
    AppDbContext db,
    JwtTokenService jwtTokens,
    IOptions<JwtOptions> options)
{
    private const string CookiePath = "/api/v1/auth";
    private readonly JwtOptions _options = options.Value;

    public async Task<AuthSessionDto> IssueAsync(User user, string tenantId, HttpContext httpContext, CancellationToken cancellationToken)
    {
        var now = DateTime.UtcNow;
        var accessToken = jwtTokens.CreateAccessToken(user);
        var refreshToken = GenerateRefreshToken();
        var refreshExpires = now.AddDays(Math.Clamp(_options.RefreshTokenDays, 1, 60));

        db.RefreshTokens.Add(new RefreshToken
        {
            Id = Guid.NewGuid(),
            UserId = user.Id,
            TokenHash = HashRefreshToken(refreshToken),
            CreatedAtUtc = now,
            ExpiresAtUtc = refreshExpires
        });
        await db.SaveChangesAsync(cancellationToken);

        AppendRefreshCookie(httpContext, refreshToken, refreshExpires);
        return new AuthSessionDto(
            user.Id,
            user.FullName,
            user.Email,
            user.Role,
            user.Status,
            Capabilities.GetEffectiveCapabilities(user),
            tenantId,
            accessToken.Token,
            accessToken.ExpiresAtUtc);
    }

    public async Task<AuthSessionDto?> RotateAsync(string? refreshToken, string tenantId, HttpContext httpContext, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(refreshToken))
        {
            return null;
        }

        var now = DateTime.UtcNow;
        var tokenHash = HashRefreshToken(refreshToken);
        var stored = await db.RefreshTokens
            .Include(t => t.User)
            .FirstOrDefaultAsync(t => t.TokenHash == tokenHash, cancellationToken);

        if (stored?.User is null ||
            stored.RevokedAtUtc is not null ||
            stored.ExpiresAtUtc <= now ||
            string.Equals(stored.User.Status, "suspended", StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        var newRefreshToken = GenerateRefreshToken();
        var newTokenHash = HashRefreshToken(newRefreshToken);
        var refreshExpires = now.AddDays(Math.Clamp(_options.RefreshTokenDays, 1, 60));

        stored.RevokedAtUtc = now;
        stored.ReplacedByTokenHash = newTokenHash;
        db.RefreshTokens.Add(new RefreshToken
        {
            Id = Guid.NewGuid(),
            UserId = stored.UserId,
            TokenHash = newTokenHash,
            CreatedAtUtc = now,
            ExpiresAtUtc = refreshExpires
        });
        await db.SaveChangesAsync(cancellationToken);

        var accessToken = jwtTokens.CreateAccessToken(stored.User);
        AppendRefreshCookie(httpContext, newRefreshToken, refreshExpires);
        return new AuthSessionDto(
            stored.User.Id,
            stored.User.FullName,
            stored.User.Email,
            stored.User.Role,
            stored.User.Status,
            Capabilities.GetEffectiveCapabilities(stored.User),
            tenantId,
            accessToken.Token,
            accessToken.ExpiresAtUtc);
    }

    public async Task RevokeAsync(string? refreshToken, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(refreshToken))
        {
            return;
        }

        var tokenHash = HashRefreshToken(refreshToken);
        var stored = await db.RefreshTokens.FirstOrDefaultAsync(t => t.TokenHash == tokenHash, cancellationToken);
        if (stored is not null && stored.RevokedAtUtc is null)
        {
            stored.RevokedAtUtc = DateTime.UtcNow;
            await db.SaveChangesAsync(cancellationToken);
        }
    }

    public void ClearRefreshCookie(HttpContext httpContext) =>
        httpContext.Response.Cookies.Delete(_options.RefreshCookieName, BuildCookieOptions(httpContext, DateTimeOffset.UtcNow));

    private void AppendRefreshCookie(HttpContext httpContext, string refreshToken, DateTime expiresUtc) =>
        httpContext.Response.Cookies.Append(
            _options.RefreshCookieName,
            refreshToken,
            BuildCookieOptions(httpContext, new DateTimeOffset(DateTime.SpecifyKind(expiresUtc, DateTimeKind.Utc))));

    private CookieOptions BuildCookieOptions(HttpContext httpContext, DateTimeOffset expires) => new()
    {
        HttpOnly = true,
        Secure = httpContext.Request.IsHttps || _options.AlwaysSecureCookies,
        SameSite = SameSiteMode.Strict,
        Path = CookiePath,
        Expires = expires,
        IsEssential = true
    };

    private static string GenerateRefreshToken() =>
        Convert.ToBase64String(RandomNumberGenerator.GetBytes(48))
            .Replace("+", "-", StringComparison.Ordinal)
            .Replace("/", "_", StringComparison.Ordinal)
            .TrimEnd('=');

    private static string HashRefreshToken(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
}
