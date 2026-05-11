import { defineConfig } from "tsup";

export default defineConfig({
  // Each entry point compiles to its own output file.
  // This is what you deploy — three independent Node.js processes.
  entry: {
    "ingestion/index": "src/ingestion/index.ts",
    "workers/index": "src/workers/index.ts",
    "api/index": "src/api/index.ts",
  },
  format: ["cjs"],
  target: "node22",
  sourcemap: true,
  clean: true,
  splitting: false,
});
