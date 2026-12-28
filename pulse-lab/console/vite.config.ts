import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react(), {
    name: "monaco-highlight-cancellation",
    enforce: "pre",
    transform(source, id) {
      if (!id.endsWith("/monaco-editor/esm/vs/editor/contrib/wordHighlighter/browser/wordHighlighter.js")) return;
      // Monaco disposes the pending cursor/focus query when a source tab changes.
      // Its error handler treats cancellation as expected and reports other failures.
      const code = source.replaceAll(
        /(this\.runDelayer\.trigger\(\(\) => \{ [^\n]+ \}\));/g,
        "$1.catch(onUnexpectedError);",
      );
      return code === source ? null : { code, map: null };
    },
  }],
  base: "/console/",
  server: {
    port: 5173,
  },
  build: {
    target: "es2020",
    rollupOptions: {
      output: {
        manualChunks: {
          "vendor-react": ["react", "react-dom", "react-router-dom"],
          "vendor-charts": ["recharts"],
          "vendor-flow": ["reactflow"],
          "vendor-math": ["katex", "react-markdown"],
        },
      },
    },
  },
});

