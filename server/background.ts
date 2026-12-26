import type { VercelResponse } from "@vercel/node";
import { ApiError } from "./errors.js";
import { safeLog } from "./redact.js";
import { getAdminClient } from "./supabase.js";

/**
 * Owner-uploaded appearance background.
 *
 * The image is stored in a private Supabase Storage bucket. No client can read
 * the bucket directly (no anon/authenticated policies), and the API only ever
 * serves the object path recorded for the authenticated owner, so one upload
 * cannot be used to probe another account's file.
 */

export const BACKGROUND_BUCKET = "akto-backgrounds";
const MAX_BYTES = 2 * 1024 * 1024;
const DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/;

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function backgroundPath(userId: string): string {
  return `${userId}/background`;
}

export function looksLikeImage(buffer: Buffer, mime: string): boolean {
  if (mime === "image/jpeg") {
    return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mime === "image/png") {
    return (
      buffer.length > 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mime === "image/webp") {
    return (
      buffer.length > 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}

export function decodeBackground(dataUrl: unknown): {
  buffer: Buffer;
  mime: string;
  extension: string;
} {
  if (typeof dataUrl !== "string" || dataUrl.length === 0) {
    throw new ApiError(400, "invalid_background", "Upload an image first.");
  }

  const match = DATA_URL.exec(dataUrl);
  if (!match) {
    throw new ApiError(
      400,
      "invalid_background",
      "Upload a JPEG, PNG, or WebP image.",
    );
  }

  const mime = match[1];
  const buffer = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
  if (buffer.byteLength === 0) {
    throw new ApiError(400, "invalid_background", "The uploaded image is empty.");
  }
  if (buffer.byteLength > MAX_BYTES) {
    throw new ApiError(
      413,
      "background_too_large",
      "Use an image smaller than 2 MB.",
    );
  }
  if (!looksLikeImage(buffer, mime)) {
    throw new ApiError(
      400,
      "invalid_background",
      "The uploaded file is not a valid image.",
    );
  }

  return { buffer, mime, extension: EXTENSIONS[mime] };
}

export async function saveBackground(
  userId: string,
  dataUrl: unknown,
): Promise<{ path: string; bytes: number }> {
  const { buffer, mime } = decodeBackground(dataUrl);
  const admin = getAdminClient();
  const path = backgroundPath(userId);

  const upload = await admin.storage
    .from(BACKGROUND_BUCKET)
    .upload(path, buffer, {
      contentType: mime,
      upsert: true,
      cacheControl: "60",
    });

  if (upload.error) {
    safeLog("error", "Could not store the appearance background", {
      code: upload.error.name,
    });
    throw new ApiError(
      502,
      "background_storage_failed",
      "The image could not be stored. Try again.",
    );
  }

  const { error } = await admin.from("user_preferences").upsert(
    {
      user_id: userId,
      background_style: "custom",
      background_path: path,
      background_updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );

  if (error) {
    safeLog("error", "Could not save the background preference", {
      code: error.code,
    });
    throw new ApiError(
      500,
      "background_save_failed",
      "The image was stored but the preference could not be saved.",
    );
  }

  return { path, bytes: buffer.byteLength };
}

export async function clearBackground(userId: string): Promise<void> {
  const admin = getAdminClient();
  const path = backgroundPath(userId);

  const removed = await admin.storage.from(BACKGROUND_BUCKET).remove([path]);
  if (removed.error && removed.error.name !== "NotFound") {
    safeLog("error", "Could not delete the appearance background", {
      code: removed.error.name,
    });
  }

  const { error } = await admin
    .from("user_preferences")
    .upsert(
      {
        user_id: userId,
        background_style: "graphite",
        background_path: null,
        background_updated_at: null,
      },
      { onConflict: "user_id" },
    );

  if (error) {
    safeLog("error", "Could not reset the background preference", {
      code: error.code,
    });
    throw new ApiError(
      500,
      "background_save_failed",
      "The background could not be removed.",
    );
  }
}

export async function sendBackground(
  userId: string,
  res: VercelResponse,
  version?: string,
): Promise<void> {
  const admin = getAdminClient();

  const { data: preference, error } = await admin
    .from("user_preferences")
    .select("background_path")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    safeLog("error", "Could not read the background preference", {
      code: error.code,
    });
    throw new ApiError(500, "background_read_failed", "The background could not be read.");
  }

  const path = (preference?.background_path as string | null | undefined) ?? null;
  if (!path) {
    throw new ApiError(404, "no_background", "No custom background is stored.");
  }

  const download = await admin.storage.from(BACKGROUND_BUCKET).download(path);
  if (download.error || !download.data) {
    throw new ApiError(404, "no_background", "No custom background is stored.");
  }

  const buffer = Buffer.from(await download.data.arrayBuffer());
  res.setHeader("Content-Type", download.data.type || "image/jpeg");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, max-age=300");
  if (version) res.setHeader("ETag", `"${version}"`);
  res.status(200).end(buffer);
}
