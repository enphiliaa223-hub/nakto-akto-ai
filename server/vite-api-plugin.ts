import type { Plugin, ViteDevServer } from "vite";
import { loadEnv } from "vite";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { IncomingMessage, ServerResponse } from "node:http";

type AugmentedResponse = ServerResponse & {
  status: (code: number) => AugmentedResponse;
  json: (body: unknown) => AugmentedResponse;
  send: (body: unknown) => AugmentedResponse;
};

/**
 * Runs the Vercel catch-all API function inside Vite's dev server so the full
 * application can be exercised locally without `vercel dev`.
 */
export function aktoApiDevPlugin(): Plugin {
  return {
    name: "akto-api-dev",
    apply: "serve",
    configureServer(server: ViteDevServer) {
      // Vite exposes VITE_* to the browser but does not populate process.env.
      // The server modules read process.env, so load the same .env files here.
      const fileEnv = loadEnv(server.config.mode, server.config.envDir, "");
      for (const [key, value] of Object.entries(fileEnv)) {
        if (process.env[key] === undefined) process.env[key] = value;
      }

      server.middlewares.use("/api", async (req, res) => {
        try {
          const originalUrl = req.url ?? "/";
          const url = new URL(
            originalUrl.startsWith("http")
              ? originalUrl
              : `http://localhost${originalUrl}`,
          );

          const apiUrl = `/api${url.pathname}${url.search}`;
          (req as IncomingMessage & { url: string }).url = apiUrl;
          (req as VercelRequest).query = {
            ...Object.fromEntries(url.searchParams.entries()),
            route: url.pathname.split("/").filter(Boolean),
          };

          const augmented = res as AugmentedResponse;
          augmented.status = (code: number) => {
            augmented.statusCode = code;
            return augmented;
          };
          augmented.json = (body: unknown) => {
            if (!augmented.headersSent) {
              augmented.setHeader("Content-Type", "application/json; charset=utf-8");
            }
            augmented.end(JSON.stringify(body));
            return augmented;
          };
          augmented.send = (body: unknown) => {
            if (typeof body === "object" && body !== null) {
              return augmented.json(body);
            }
            augmented.end(body);
            return augmented;
          };

          const module = (await server.ssrLoadModule(
            "/api/[...route].ts",
          )) as {
            default: (request: VercelRequest, response: VercelResponse) => Promise<void>;
          };
          await module.default(req as VercelRequest, augmented as unknown as VercelResponse);
        } catch (error) {
          console.error("[akto] Local API middleware error", error);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(
              JSON.stringify({
                error: {
                  code: "local_api_error",
                  message: "The local API dev middleware failed.",
                },
              }),
            );
          } else {
            res.end();
          }
        }
      });
    },
  };
}
