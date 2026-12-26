export class ApiError extends Error {
  status: number;
  code: string;
  retryable: boolean;
  retryAfterSeconds?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    retryable = false,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class ProviderRequestError extends Error {
  status: number;
  providerStatus: number;
  code: string;
  retryable: boolean;

  constructor(
    message: string,
    options: {
      status?: number;
      providerStatus?: number;
      code?: string;
      retryable?: boolean;
    } = {},
  ) {
    super(message);
    this.name = "ProviderRequestError";
    this.status = options.status ?? 502;
    this.providerStatus = options.providerStatus ?? 0;
    this.code = options.code ?? "provider_error";
    this.retryable = options.retryable ?? false;
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "AbortError" || error.name === "TimeoutError")
  );
}

export function safeErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof ProviderRequestError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
