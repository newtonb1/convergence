import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "/convergence/", // GitHub Pages project site: https://newtonb1.github.io/convergence/
  plugins: [react()],
  server: { host: "0.0.0.0", port: 5173 },
});
