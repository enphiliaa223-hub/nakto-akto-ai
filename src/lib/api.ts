import type { ChatStreamEvent } from "../../shared/types";
import { ApiClientError } from "./errors";
import { ensureAccessToken, refreshSession } from "./session";

async function getAccessToken(): Promise<string> {
  return ensureAccessToken();
}

async function refreshAccessToken(): Promise<string | null> {
  const refreshed = await refreshSession();
  return refreshed?.accessToken ?? null;
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  let payload: {
    error?: {
      code?: string;
      message?: string;
      retryable?: boolean;
      requestId?: string;
    };
  } = {};
  try {
    payload = (await response.json()) as typeof payload;
  } catch {
    // No JSON error payload.
  }
  return new ApiClientError(
    payload.error?.message ||
      (response.status === 401
        ? "Your session has expired. Sign in again."
        : "The request could not be completed."),
    {
      code: payload.error?.code,
      status: response.status,
      retryable: payload.error?.retryable,
      requestId: payload.error?.requestId,
    },
  );
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  retry = true,
): Promise<T> {
  const token = await getAccessToken();
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  headers.set("Accept", "application/json");

  let response: Response;
  try {
    response = await fetch(`/api${path}`, { ...init, headers });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiClientError(
      "Could not reach the AKTO server. Check your connection and try again.",
      { code: "network_error", retryable: true },
    );
  }

  if (response.status === 401 && retry) {
    const refreshed = await refreshAccessToken();
    if (refreshed) return apiRequest<T>(path, init, false);
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export interface StreamChatOptions {
  body: Record<string, unknown>;
  signal: AbortSignal;
  onEvent: (event: ChatStreamEvent) => void;
}

export async function streamChat(
  { body, signal, onEvent }: StreamChatOptions,
  retried = false,
): Promise<void> {
  const token = await getAccessToken();
  let response: Response;
  try {
    response = await fetch("/api/chat", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiClientError(
      "Could not connect to the AKTO chat service. Check your connection and try again.",
      { code: "network_error", retryable: true },
    );
  }

  if (!response.ok) {
    if (response.status === 401 && !retried) {
      const refreshed = await refreshAccessToken();
      if (refreshed) {
        return streamChat({ body, signal, onEvent }, true);
      }
    }
    throw await parseErrorResponse(response);
  }

  if (!response.body) {
    throw new ApiClientError("The chat stream could not be opened.", {
      code: "empty_stream",
      retryable: true,
    });
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let eventName = "message";
  let dataLines: string[] = [];

  const dispatch = (block: string) => {
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) {
      eventName = "message";
      return;
    }
    const raw = dataLines.join("\n");
    dataLines = [];
    const currentEvent = eventName;
    eventName = "message";
    if (!raw || raw === "[DONE]") return;
    try {
      const parsed = JSON.parse(raw) as ChatStreamEvent;
      if (!parsed.type && currentEvent === "error") {
        throw new Error("Malformed error event.");
      }
      onEvent(parsed);
    } catch (error) {
      if (error instanceof Error && error.message === "Malformed error event.") {
        throw new ApiClientError("The provider stream returned a malformed error.", {
          code: "malformed_stream",
          retryable: true,
        });
      }
      // Ignore non-JSON keep-alive data.
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        dispatch(block);
        boundary = buffer.indexOf("\n\n");
      }
    }
    if (buffer.trim()) dispatch(buffer);
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
