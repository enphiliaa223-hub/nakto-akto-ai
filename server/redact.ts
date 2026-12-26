const SENSITIVE_PATTERNS: RegExp[] = [
  /\b(sk|rk|pk)-[A-Za-z0-9_-]{8,}\b/g,
  /\bsk-ant-[A-Za-z0-9_-]{8,}\b/g,
  /\bsb_(?:secret|publishable)_[A-Za-z0-9_-]{8,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\b(?:api[_-]?key|authorization|token|secret|password|x-api-key|x-goog-api-key)\b\s*[:=]\s*["']?[^"',\s}]{6,}/gi,
  /key=[A-Za-z0-9_-]{8,}/gi,
];

export function redactSecrets(input: string, maxLength = 500): string {
  let value = input.replaceAll("\u0000", "");
  for (const pattern of SENSITIVE_PATTERNS) {
    value = value.replace(pattern, (match) => {
      if (/^Bearer/i.test(match)) return "Bearer [redacted]";
      if (/^key=/i.test(match)) return "key=[redacted]";
      const labeled =
        /^(api[_-]?key|authorization|token|secret)(\s*[:=])(\s*)/i.exec(match);
      if (labeled) {
        return `${labeled[1]}${labeled[2]}${labeled[3]}[redacted]`;
      }
      return "[redacted]";
    });
  }
  value = value.replace(/\s+/g, " ").trim();
  return value.length > maxLength ? `${value.slice(0, maxLength - 1)}…` : value;
}

export function safeLog(
  level: "info" | "warn" | "error",
  message: string,
  details?: Record<string, unknown>,
): void {
  const sanitized: Record<string, unknown> = {};
  if (details) {
    for (const [key, value] of Object.entries(details)) {
      if (/key|secret|token|authorization|password/i.test(key)) {
        sanitized[key] = "[redacted]";
      } else if (typeof value === "string") {
        sanitized[key] = redactSecrets(value);
      } else {
        sanitized[key] = value;
      }
    }
  }
  const line = `[akto] ${message}`;
  if (level === "error") console.error(line, sanitized);
  else if (level === "warn") console.warn(line, sanitized);
  else console.info(line, sanitized);
}
