import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In development and `vite preview`, /api goes to the local Express server.
// In production, Vercel routes /api to the Express function at the same address.
const apiProxy = {
  "/api": `http://localhost:${process.env.API_PORT ?? 3100}`,
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
  server: { proxy: apiProxy },
  preview: { proxy: apiProxy },
});
