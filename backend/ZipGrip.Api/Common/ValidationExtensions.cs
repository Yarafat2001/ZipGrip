using FluentValidation;
using FluentValidation.Results;

namespace ZipGrip.Api.Common;

public static class ValidationExtensions
{
    /// <summary>
    /// Runs a FluentValidation validator and converts failures into the ASP.NET Core
    /// ValidationProblemDetails field map (PascalCase keys are normalized by the SPA client).
    /// </summary>
    public static async Task<Dictionary<string, string[]>?> ValidateToErrorsAsync<T>(
        this IValidator<T> validator,
        T instance,
        CancellationToken cancellationToken)
    {
        ValidationResult result = await validator.ValidateAsync(instance, cancellationToken);
        if (result.IsValid)
        {
            return null;
        }

        return result.Errors
            .GroupBy(e => string.IsNullOrWhiteSpace(e.PropertyName) ? "Request" : e.PropertyName)
            .ToDictionary(
                group => group.Key,
                group => group.Select(e => e.ErrorMessage).Distinct().ToArray());
    }
}
