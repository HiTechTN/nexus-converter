import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { loadProjectEnv, readPort } from "@workspace/env-config";

export default defineConfig(() => {
  // Same .env loader as the API server, so the proxy uses the same port.
  loadProjectEnv();
  const apiPort = readPort(process.env.PORT, 3000);
  const webPort = readPort(process.env.FRONTEND_PORT, 5173);

  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: webPort,
      proxy: {
        "/api": {
          target: `http://localhost:${apiPort}`,
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: "dist",
      sourcemap: true,
    },
  };
});
