import { apiRequest } from "./api";
import { ApiClientError } from "./errors";

const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
const MAX_EDGE = 2400;

/**
 * Downscales the chosen file in the browser before it is uploaded, so a phone
 * photo does not hit the request-size limit and the stored image stays small.
 * The server still validates the magic bytes and the final byte size.
 */
export async function fileToBackgroundDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new ApiClientError("Choose a JPEG, PNG, or WebP image.");
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new ApiClientError("That file is larger than 20 MB. Choose a smaller image.");
  }

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new ApiClientError("This browser cannot process images.");
  }
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  return canvas.toDataURL("image/jpeg", 0.86);
}

export async function uploadBackground(image: string): Promise<void> {
  await apiRequest<{ saved: boolean }>("/background", {
    method: "POST",
    body: JSON.stringify({ image }),
  });
}

export async function removeBackground(): Promise<void> {
  await apiRequest<{ removed: boolean }>("/background", { method: "DELETE" });
}

export function backgroundUrl(version: string | null): string {
  return version
    ? `/api/background?v=${encodeURIComponent(version)}`
    : "/api/background";
}
