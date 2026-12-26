import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Minimal dependency-free .env loader for one-off operator scripts.
 * Existing process.env values always win, so CI/Vercel variables are never
 * overridden by a stray local file.
 */
export function loadEnv(files = [".env.local", ".env"]) {
  for (const file of files) {
    const path = resolve(process.cwd(), file);
    if (!existsSync(path)) continue;

    for (const rawLine of readFileSync(path, "utf8").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;

      const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
      if (!match) continue;

      const [, key, rawValue] = match;
      if (process.env[key] !== undefined) continue;

      let value = rawValue.trim();
      const quote = value[0];
      if (
        (quote === '"' || quote === "'") &&
        value.length >= 2 &&
        value.endsWith(quote)
      ) {
        value = value.slice(1, -1);
      } else {
        const comment = value.search(/\s+#/);
        if (comment !== -1) value = value.slice(0, comment).trim();
      }

      process.env[key] = value;
    }
  }
}

export function requireEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(
      `Missing ${name}. Add it to .env.local (see .env.example) or export it in the shell.`,
    );
  }
  return value;
}
