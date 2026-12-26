export class ApiClientError extends Error {
  code: string;
  status: number;
  retryable: boolean;
  requestId?: string;

  constructor(
    message: string,
    options: {
      code?: string;
      status?: number;
      retryable?: boolean;
      requestId?: string;
    } = {},
  ) {
    super(message);
    this.name = "ApiClientError";
    this.code = options.code ?? "request_failed";
    this.status = options.status ?? 0;
    this.retryable = options.retryable ?? false;
    this.requestId = options.requestId;
  }
}

export function friendlyError(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.code === "rate_limited") {
      return "You are sending requests too quickly. Wait a moment and try again.";
    }
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}
