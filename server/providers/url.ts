import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import type { LookupFunction } from "node:net";
import ipaddr from "ipaddr.js";
import { ApiError } from "../errors.js";
import type { ProviderType } from "../../shared/types.js";

export const DEFAULT_BASE_URLS: Record<ProviderType, string | null> = {
  openrouter: "https://openrouter.ai/api/v1",
  openai: "https://api.openai.com/v1",
  "openai-compatible": null,
  anthropic: "https://api.anthropic.com",
  google: "https://generativelanguage.googleapis.com/v1beta",
};

const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa"];

function privateHostError(): ApiError {
  return new ApiError(
    400,
    "invalid_base_url",
    "Private and local network provider URLs are not allowed.",
  );
}

/**
 * Canonical form of a URL hostname. Handles IPv6 brackets, a trailing root dot
 * (`localhost.` resolves the same as `localhost`), and IPv6 zone identifiers.
 */
export function normalizeHostname(hostname: string): string {
  let host = hostname.trim().toLowerCase();
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  const zone = host.indexOf("%");
  if (zone !== -1) host = host.slice(0, zone);
  return host.replace(/\.+$/, "");
}

/**
 * True only for globally routable unicast addresses. Loopback, RFC1918, CGNAT,
 * link-local (including cloud metadata), multicast, documentation, and all
 * IPv6 special ranges are rejected. IPv4-mapped IPv6 addresses are unwrapped
 * so `::ffff:127.0.0.1` cannot slip through.
 */
export function isPublicAddress(address: string): boolean {
  const cleaned = normalizeHostname(address);
  if (!ipaddr.isValid(cleaned)) return false;
  try {
    const parsed = ipaddr.parse(cleaned);
    if (parsed.kind() === "ipv6") {
      const v6 = parsed as ipaddr.IPv6;
      if (v6.isIPv4MappedAddress()) {
        return isPublicAddress(v6.toIPv4Address().toString());
      }
    }
    return parsed.range() === "unicast";
  } catch {
    return false;
  }
}

function isBlockedHostname(hostname: string): boolean {
  const host = normalizeHostname(hostname);
  if (!host) return true;
  if (host === "localhost") return true;
  if (BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;
  return false;
}

export function privateProviderHostsAllowed(): boolean {
  return (
    process.env.ALLOW_PRIVATE_PROVIDER_HOSTS === "true" ||
    process.env.ALLOW_INSECURE_PROVIDER_URLS === "true"
  );
}

/**
 * Connect-time DNS guard for undici. Every resolved address is checked before
 * a socket is opened, which closes the DNS-rebinding window that a plain
 * "resolve then fetch" check leaves open.
 */
export const safeLookup = ((
  hostname: string,
  options: { all?: boolean; family?: number; hints?: number },
  callback: (
    error: NodeJS.ErrnoException | null,
    address?: string | LookupAddress[],
    family?: number,
  ) => void,
) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) {
      callback(error);
      return;
    }
    const list = Array.isArray(addresses) ? addresses : [];
    const allowed = list.filter((entry) => isPublicAddress(entry.address));
    if (allowed.length === 0) {
      const blocked = new Error("AKTO_BLOCKED_ADDRESS") as NodeJS.ErrnoException;
      blocked.code = "EACCES";
      callback(blocked);
      return;
    }
    if (options.all) {
      callback(null, allowed);
      return;
    }
    callback(null, allowed[0]?.address, allowed[0]?.family);
  });
}) as unknown as LookupFunction;

/**
 * Resolves a provider hostname and rejects it if any answer points at a
 * private or special-use address. This runs before a request is attempted so
 * setup/verification failures are clear; the connect-time lookup remains the
 * authoritative guard.
 */
export async function assertPublicProviderUrl(url: string): Promise<void> {
  if (privateProviderHostsAllowed()) return;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ApiError(400, "invalid_base_url", "The base URL is not valid.");
  }

  const host = normalizeHostname(parsed.hostname);
  if (!host) throw privateHostError();

  if (ipaddr.isValid(host)) {
    if (!isPublicAddress(host)) throw privateHostError();
    return;
  }

  if (isBlockedHostname(host)) throw privateHostError();

  let addresses: LookupAddress[];
  try {
    addresses = await new Promise<LookupAddress[]>((resolve, reject) => {
      dnsLookup(host, { all: true, verbatim: true }, (error, result) => {
        if (error) reject(error);
        else resolve(result);
      });
    });
  } catch {
    throw new ApiError(
      400,
      "invalid_base_url",
      "The provider host could not be resolved.",
    );
  }

  if (addresses.length === 0 || addresses.some((entry) => !isPublicAddress(entry.address))) {
    throw privateHostError();
  }
}

export function normalizeBaseUrl(
  type: ProviderType,
  candidate: string | null | undefined,
  options: { strict?: boolean } = {},
): string {
  const fallback = DEFAULT_BASE_URLS[type];
  const raw = (candidate ?? fallback ?? "").trim();

  if (!raw) {
    throw new ApiError(
      400,
      "base_url_required",
      "A base URL is required for this provider type.",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ApiError(400, "invalid_base_url", "The base URL is not valid.");
  }

  if (parsed.username || parsed.password) {
    throw new ApiError(
      400,
      "invalid_base_url",
      "The base URL must not contain embedded credentials.",
    );
  }

  const host = normalizeHostname(parsed.hostname);
  const allowInsecure =
    process.env.ALLOW_INSECURE_PROVIDER_URLS === "true" &&
    (host === "localhost" || host === "127.0.0.1" || host === "::1");

  if (parsed.protocol !== "https:" && !allowInsecure) {
    throw new ApiError(
      400,
      "invalid_base_url",
      "Provider URLs must use HTTPS. Local HTTP endpoints are disabled.",
    );
  }

  if (options.strict !== false && !privateProviderHostsAllowed() && !allowInsecure) {
    if (ipaddr.isValid(host) ? !isPublicAddress(host) : isBlockedHostname(host)) {
      throw privateHostError();
    }
  }

  parsed.hash = "";
  parsed.search = "";
  return parsed.toString().replace(/\/+$/, "");
}

export function endpoint(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}
