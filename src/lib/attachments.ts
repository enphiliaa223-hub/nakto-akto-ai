import type { MessageAttachment } from "../../shared/types";
import { ApiClientError } from "./errors";

const IMAGE_MAX_EDGE = 1400;
const SOURCE_IMAGE_LIMIT = 20 * 1024 * 1024;
const FILE_TEXT_LIMIT = 16_000;

const TEXT_EXTENSIONS = new Set([
  "txt",
  "md",
  "markdown",
  "csv",
  "tsv",
  "json",
  "jsonl",
  "yaml",
  "yml",
  "log",
  "xml",
  "html",
  "css",
  "scss",
  "js",
  "jsx",
  "ts",
  "tsx",
  "py",
  "rb",
  "go",
  "rs",
  "java",
  "kt",
  "c",
  "h",
  "cpp",
  "cs",
  "php",
  "swift",
  "sql",
  "sh",
  "bash",
  "ps1",
  "toml",
  "ini",
  "env",
]);

export const ATTACHMENT_ACCEPT = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  ...Array.from(TEXT_EXTENSIONS).map((extension) => `.${extension}`),
].join(",");

export function attachmentKind(file: File): "image" | "file" | null {
  if (file.type.startsWith("image/")) return "image";
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (TEXT_EXTENSIONS.has(extension) || file.type.startsWith("text/")) {
    return "file";
  }
  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Downscales an image in the browser so uploads and vision tokens stay small. */
async function prepareImage(file: File): Promise<MessageAttachment> {
  if (file.size > SOURCE_IMAGE_LIMIT) {
    throw new ApiClientError("That image is larger than 20 MB. Choose a smaller one.");
  }

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(
    1,
    IMAGE_MAX_EDGE / Math.max(bitmap.width, bitmap.height),
  );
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

  const dataUrl = canvas.toDataURL("image/webp", 0.82);
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl);
  if (!match) {
    throw new ApiClientError("The image could not be converted.");
  }

  return {
    id: crypto.randomUUID(),
    kind: "image",
    name: file.name || "image",
    mimeType: match[1],
    size: Math.ceil((match[2].length * 3) / 4),
    dataUrl,
  };
}

async function prepareTextFile(file: File): Promise<MessageAttachment> {
  if (file.size > 4 * 1024 * 1024) {
    throw new ApiClientError("Text files are limited to 4 MB.");
  }
  const raw = await file.text();
  const text =
    raw.length > FILE_TEXT_LIMIT
      ? `${raw.slice(0, FILE_TEXT_LIMIT)}\n…[file truncated at ${FILE_TEXT_LIMIT.toLocaleString()} characters to keep the request small]`
      : raw;

  return {
    id: crypto.randomUUID(),
    kind: "file",
    name: file.name || "file.txt",
    mimeType: file.type || "text/plain",
    size: file.size,
    text,
  };
}

export async function prepareAttachment(file: File): Promise<MessageAttachment> {
  const kind = attachmentKind(file);
  if (kind === "image") return prepareImage(file);
  if (kind === "file") return prepareTextFile(file);
  throw new ApiClientError(
    `${file.name} is not supported. Send an image or a text-based file.`,
  );
}

/** Rough token/size guard so a batch of photos cannot exceed the API body limit. */
export function imageBytes(attachments: MessageAttachment[]): number {
  return attachments.reduce(
    (total, item) => total + (item.kind === "image" ? item.size : 0),
    0,
  );
}
