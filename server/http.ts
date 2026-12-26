import type { VercelRequest, VercelResponse } from "@vercel/node";
import { ApiError } from "./errors.js";

export function applySecurityHeaders(res: VercelResponse): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader(
    "Permissions-Policy",
    "accelerometer=(), autoplay=(), camera=(), display-capture=(), encrypted-media=(), fullscreen=(self), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), picture-in-picture=(), publickey-credentials-get=(), screen-wake-lock=(), serial=(), usb=(), xr-spatial-tracking=()",
  );
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  );
}

export function sendJson(
  res: VercelResponse,
  status: number,
  body: unknown,
): void {
  applySecurityHeaders(res);
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
  res.json(body);
}

export function sendError(res: VercelResponse, error: unknown, requestId: string): void {
  if (error instanceof ApiError) {
    sendJson(res, error.status, {
      error: {
        code: error.code,
        message: error.message,
        retryable: error.retryable,
        requestId,
      },
    });
    return;
  }

  sendJson(res, 500, {
    error: {
      code: "internal_error",
      message: "Something went wrong while processing the request.",
      retryable: true,
      requestId,
    },
  });
}

export async function readJsonBody<T = unknown>(
  req: VercelRequest,
  maxBytes = 256_000,
): Promise<T> {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
    // Vercel parses JSON bodies before the handler runs. The declared per-route
    // limit still has to apply, otherwise small endpoints accept multi-megabyte
    // objects (the platform cap alone is not a route limit).
    const serializedSize = Buffer.byteLength(JSON.stringify(req.body), "utf8");
    if (serializedSize > maxBytes) {
      throw new ApiError(413, "payload_too_large", "Request body is too large.");
    }
    return req.body as T;
  }

  if (typeof req.body === "string") {
    if (Buffer.byteLength(req.body, "utf8") > maxBytes) {
      throw new ApiError(413, "payload_too_large", "Request body is too large.");
    }
    try {
      return JSON.parse(req.body) as T;
    } catch {
      throw new ApiError(400, "invalid_json", "Request body must be valid JSON.");
    }
  }

  if (Buffer.isBuffer(req.body)) {
    if (req.body.byteLength > maxBytes) {
      throw new ApiError(413, "payload_too_large", "Request body is too large.");
    }
    try {
      return JSON.parse(req.body.toString("utf8")) as T;
    } catch {
      throw new ApiError(400, "invalid_json", "Request body must be valid JSON.");
    }
  }

  return new Promise<T>((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];

    req.on("data", (chunk: Buffer) => {
      size += chunk.byteLength;
      if (size > maxBytes) {
        reject(new ApiError(413, "payload_too_large", "Request body is too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw.trim()) {
        resolve({} as T);
        return;
      }
      try {
        resolve(JSON.parse(raw) as T);
      } catch {
        reject(new ApiError(400, "invalid_json", "Request body must be valid JSON."));
      }
    });

    req.on("error", () => {
      reject(new ApiError(400, "body_read_failed", "Could not read the request body."));
    });
  });
}

export function requestPath(req: VercelRequest): string {
  const raw = req.url ?? "/";
  return raw.split("?")[0] ?? "/";
}

export function getRouteSegments(req: VercelRequest): string[] {
  const path = requestPath(req);
  const prefix = "/api/";
  const relative = path.startsWith(prefix)
    ? path.slice(prefix.length)
    : path.replace(/^\/api\/?/, "");
  return relative
    .split("/")
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        throw new ApiError(400, "invalid_path", "The request path is not valid.");
      }
    });
}

export function sendSseHeaders(res: VercelResponse): void {
  applySecurityHeaders(res);
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("X-Accel-Buffering", "no");
}

export function writeSse(
  res: VercelResponse,
  event: string,
  data: unknown,
): void {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
