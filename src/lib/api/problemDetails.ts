import type { components } from "./schema";

export type ProblemDetails = components["schemas"]["ProblemDetails"];
export type ValidationProblemDetails = components["schemas"]["HttpValidationProblemDetails"];

export class ApiProblemError extends Error {
  readonly status: number;
  readonly problem: ProblemDetails;
  readonly fieldErrors: Record<string, string>;

  constructor(problem: ProblemDetails, fallbackStatus = 500) {
    super(problem.detail ?? problem.title ?? "An unexpected API error occurred.");
    this.name = "ApiProblemError";
    this.status = problem.status ?? fallbackStatus;
    this.problem = problem;
    this.fieldErrors = extractFieldErrors(problem);
  }
}

/**
 * Normalizes ASP.NET Core FluentValidation ValidationProblemDetails keys
 * (e.g. "CustomerEmail" -> "customerEmail") to a flat field -> message map.
 */
export function extractFieldErrors(problem: unknown): Record<string, string> {
  if (!problem || typeof problem !== "object" || !("errors" in problem)) {
    return {};
  }
  const rawErrors = (problem as { errors?: Record<string, string[]> }).errors;
  if (!rawErrors || typeof rawErrors !== "object") {
    return {};
  }
  const result: Record<string, string> = {};
  for (const [key, messages] of Object.entries(rawErrors)) {
    const firstMessage = Array.isArray(messages) ? messages[0] : undefined;
    if (!firstMessage) continue;
    const camelKey = key.length > 0 ? key.charAt(0).toLowerCase() + key.slice(1) : key;
    result[camelKey] = firstMessage;
  }
  return result;
}
