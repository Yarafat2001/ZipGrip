using System.Text.RegularExpressions;
using FluentValidation;

namespace ZipGrip.Api.Features.Auth;

public sealed partial class LoginRequestValidator : AbstractValidator<LoginRequest>
{
    [GeneratedRegex(@"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$", RegexOptions.Compiled)]
    private static partial Regex EmailPattern();

    public LoginRequestValidator()
    {
        RuleFor(x => x.Email)
            .NotEmpty().WithMessage("Email address is required.")
            .Must(email => email is not null && EmailPattern().IsMatch(email.Trim()))
            .WithMessage("Please enter a valid email address.")
            .MaximumLength(256);

        RuleFor(x => x.Password)
            .NotEmpty().WithMessage("Password is required.")
            .MinimumLength(8).WithMessage("Password must be at least 8 characters.")
            .MaximumLength(128);
    }
}

public sealed partial class RegisterRequestValidator : AbstractValidator<RegisterRequest>
{
    [GeneratedRegex(@"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$", RegexOptions.Compiled)]
    private static partial Regex EmailPattern();

    public RegisterRequestValidator()
    {
        RuleFor(x => x.FullName)
            .NotEmpty().WithMessage("Full name is required.")
            .MinimumLength(2).WithMessage("Full name must be at least 2 characters.")
            .MaximumLength(120);

        RuleFor(x => x.Email)
            .NotEmpty().WithMessage("Email address is required.")
            .Must(email => email is not null && EmailPattern().IsMatch(email.Trim()))
            .WithMessage("Please enter a valid email address.")
            .MaximumLength(256);

        RuleFor(x => x.Password)
            .NotEmpty().WithMessage("Password is required.")
            .MinimumLength(8).WithMessage("Password must be at least 8 characters.")
            .MaximumLength(128)
            .Must(IsStrongEnough)
            .WithMessage("Password must include at least one letter and one number.");
    }

    private static bool IsStrongEnough(string password) =>
        !string.IsNullOrEmpty(password) &&
        password.Any(char.IsLetter) &&
        password.Any(char.IsDigit);
}
