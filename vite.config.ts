import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { aktoApiDevPlugin } from "./server/vite-api-plugin";

export default defineConfig({
  plugins: [react(), aktoApiDevPlugin()],
  server: {
    port: 5173,
    host: true,
  },
  build: {
    // Production source maps expose the full client source to anyone who asks
    // for /assets/*.map. Keep them off in deployed builds.
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          "react-vendor": [
            "react",
            "react-dom",
            "react-router-dom",
            "@tanstack/react-query",
          ],
          supabase: ["@supabase/supabase-js"],
          markdown: [
            "react-markdown",
            "remark-gfm",
            "rehype-highlight",
            "highlight.js",
          ],
          ui: ["lucide-react", "clsx", "tailwind-merge"],
        },
      },
    },
  },
});
