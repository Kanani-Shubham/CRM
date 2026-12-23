import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
    dedupe: [
      "firebase",
      "@firebase/app",
      "@firebase/auth",
      "@firebase/firestore",
      "@firebase/storage",
      "@firebase/component",
      "@firebase/util",
    ],
  },
  optimizeDeps: {
    include: [
      "firebase/app",
      "firebase/auth",
      "firebase/firestore",
      "firebase/storage",
      "firebase/app-check",
    ],
  },
  server: {
    port: 5173,
    watch: {
      ignored: ["**/data/**", "**/server/**", "**/dist/**"],
    },
    proxy: {
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
    },
  },
});
