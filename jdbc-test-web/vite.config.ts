import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  // Unified startup never loads the platform secret file into Vite.
  envDir: process.env.JDBC_TEST_MANAGED_FRONTEND === "1" ? false : undefined,
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/src/i18n/") && id.endsWith(".json")) return "app-locales";
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("/echarts/") || id.includes("/zrender/")) return "vendor-echarts";
          if (id.includes("/react/") || id.includes("/react-dom/") || id.includes("/react-router") || id.includes("/scheduler/")) return "vendor-react";
          if (id.includes("/@tanstack/")) return "vendor-tanstack";
          if (id.includes("/radix-ui/") || id.includes("/@radix-ui/")) return "vendor-radix";
          if (id.includes("/i18next/") || id.includes("/react-i18next/")) return "vendor-i18n";
          if (id.includes("/lucide-react/") || id.includes("/sonner/")) return "vendor-ui";
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: process.env.JDBC_TEST_DEV_API_URL || "http://localhost:8080",
        changeOrigin: true,
        timeout: 0,
        proxyTimeout: 0,
      },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    clearMocks: true,
  },
});
