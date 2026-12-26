import type { ProviderTestResult } from "../../shared/types.js";
import { ApiError, ProviderRequestError } from "../errors.js";
import { redactSecrets } from "../redact.js";

export function mapProviderErrorToTestResult(
  error: unknown,
  testedAt: string,
): ProviderTestResult {
  if (error instanceof ApiError) {
    const status =
      error.code === "credential_key_mismatch" ||
      error.code === "credential_unavailable" ||
      error.code === "configuration_incomplete"
        ? "configuration_incomplete"
        : "inconclusive";
    return {
      status,
      ok: false,
      kind: "connection",
      message: redactSecrets(error.message),
      testedAt,
    };
  }

  if (error instanceof ProviderRequestError) {
    switch (error.code) {
      case "invalid_credentials":
        return {
          status: "invalid_credentials",
          ok: false,
          kind: "connection",
          message: "The provider rejected this API key.",
          httpStatus: error.providerStatus,
          testedAt,
        };
      case "invalid_endpoint":
        return {
          status: "invalid_endpoint",
          ok: false,
          kind: "connection",
          message: "The provider endpoint was not found. Check the base URL.",
          httpStatus: error.providerStatus,
          testedAt,
        };
      case "model_unavailable":
        return {
          status: "model_unavailable",
          ok: false,
          kind: "connection",
          message: "The provider did not recognize this model.",
          httpStatus: error.providerStatus,
          testedAt,
        };
      case "rate_limited":
        return {
          status: "rate_limited",
          ok: false,
          kind: "connection",
          message: "The provider rate limit was reached. Try again shortly.",
          httpStatus: error.providerStatus,
          testedAt,
        };
      case "provider_timeout":
      case "provider_unreachable":
      case "provider_unavailable":
        return {
          status: "provider_unavailable",
          ok: false,
          kind: "connection",
          message: error.message,
          httpStatus: error.providerStatus,
          testedAt,
        };
      case "model_discovery_unsupported":
      case "invalid_catalog":
        return {
          status: "inconclusive",
          ok: false,
          kind: "connection",
          message:
            "The key could not be verified because this endpoint does not expose a supported model-list API. Add a model ID and run a model test instead.",
          httpStatus: error.providerStatus,
          testedAt,
        };
      default:
        return {
          status: "inconclusive",
          ok: false,
          kind: "connection",
          message: redactSecrets(error.message),
          httpStatus: error.providerStatus,
          testedAt,
        };
    }
  }

  return {
    status: "inconclusive",
    ok: false,
    kind: "connection",
    message: "The connection test did not produce a definitive result.",
    testedAt,
  };
}
