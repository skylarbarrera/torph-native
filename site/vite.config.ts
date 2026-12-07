import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

// The real torph, from its source checkout (commit 0450bb4). Override with TORPH_DIR.
const pkg = resolve(process.env.TORPH_DIR ?? resolve(homedir(), "src/torph"), "packages/torph");
const torph = resolve(pkg, "src");
if (!existsSync(torph))
  throw new Error(`No torph checkout at ${pkg}. Run with TORPH_DIR=/path/to/torph.`);

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^torph\/react$/, replacement: resolve(torph, "react/index.ts") },
      { find: /^torph$/, replacement: resolve(torph, "index.ts") },
      { find: /^torph\/package\.json$/, replacement: resolve(pkg, "package.json") },
      // torph's testbench imports its cases from this workspace package; here it is the repo's packages/test-cases.
      { find: /^@torph\/test-cases$/, replacement: resolve(__dirname, "../packages/test-cases/src/index.ts") },
    ],
    dedupe: ["react", "react-dom"],
  },
  server: { fs: { allow: [".", "../packages/test-cases", pkg] } },
});
