using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.OpenApi;
using Microsoft.OpenApi.Models;

namespace ZipGrip.Api.Common;

/// <summary>Marks an endpoint as requiring the X-Tenant-Id header documented for API consumers.</summary>
public sealed record TenantHeaderMetadata;

/// <summary>Marks an endpoint as requiring the X-Cart-Id header documented for API consumers.</summary>
public sealed record CartHeaderMetadata;

public static class OpenApiRouteExtensions
{
    /// <summary>Documents the required multi-tenant header that middleware validates at runtime.</summary>
    public static RouteHandlerBuilder WithTenantHeader(this RouteHandlerBuilder builder) =>
        builder.WithMetadata(new TenantHeaderMetadata());

    /// <summary>Documents the anonymous cart identifier used by the cart slice.</summary>
    public static RouteHandlerBuilder WithCartHeader(this RouteHandlerBuilder builder) =>
        builder.WithMetadata(new CartHeaderMetadata());
}

/// <summary>
/// Adds the runtime tenant/cart header contracts and bearer security requirement to the built-in
/// OpenAPI document so generated TypeScript clients stay aligned with API behaviour.
/// </summary>
public sealed class ZipGripOperationTransformer : IOpenApiOperationTransformer
{
    private static OpenApiSecurityScheme BearerScheme() => new()
    {
        Reference = new OpenApiReference { Type = ReferenceType.SecurityScheme, Id = "Bearer" }
    };

    public Task TransformAsync(
        OpenApiOperation operation,
        OpenApiOperationTransformerContext context,
        CancellationToken cancellationToken)
    {
        var metadata = context.Description.ActionDescriptor.EndpointMetadata;

        if (metadata.OfType<TenantHeaderMetadata>().Any())
        {
            AddHeader(operation, "X-Tenant-Id", "Storefront tenant identifier, e.g. zipgrip-dhaka.");
        }

        if (metadata.OfType<CartHeaderMetadata>().Any())
        {
            AddHeader(operation, "X-Cart-Id", "Opaque client-generated cart identifier (16-64 URL-safe characters).");
        }

        if (metadata.OfType<IAuthorizeData>().Any())
        {
            var scheme = BearerScheme();
            operation.Security ??= [];
            if (!operation.Security.Any(requirement => requirement.Keys.Any(key => key.Reference?.Id == "Bearer")))
            {
                operation.Security.Add(new OpenApiSecurityRequirement { [scheme] = Array.Empty<string>() });
            }
        }

        return Task.CompletedTask;
    }

    private static void AddHeader(OpenApiOperation operation, string name, string description)
    {
        operation.Parameters ??= [];
        if (operation.Parameters.Any(p => p.Name == name && p.In == ParameterLocation.Header))
        {
            return;
        }

        operation.Parameters.Add(new OpenApiParameter
        {
            Name = name,
            In = ParameterLocation.Header,
            Required = true,
            Description = description,
            Schema = new OpenApiSchema { Type = "string" }
        });
    }
}

public static class ProblemResults
{
    public static IResult NotFound(string title, string detail) =>
        TypedResults.Problem(
            title: title,
            detail: detail,
            statusCode: StatusCodes.Status404NotFound,
            type: "https://tools.ietf.org/html/rfc9110#section-15.5.5");

    public static IResult BadRequest(string title, string detail) =>
        TypedResults.Problem(
            title: title,
            detail: detail,
            statusCode: StatusCodes.Status400BadRequest,
            type: "https://tools.ietf.org/html/rfc9110#section-15.5.1");

    public static IResult Forbidden(string title, string detail) =>
        TypedResults.Problem(
            title: title,
            detail: detail,
            statusCode: StatusCodes.Status403Forbidden,
            type: "https://tools.ietf.org/html/rfc9110#section-15.5.4");

    public static IResult Unauthorized(string title, string detail) =>
        TypedResults.Problem(
            title: title,
            detail: detail,
            statusCode: StatusCodes.Status401Unauthorized,
            type: "https://tools.ietf.org/html/rfc9110#section-15.5.2");
}
