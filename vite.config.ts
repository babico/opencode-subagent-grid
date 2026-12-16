import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"
import { gui } from "@opencode/plugin/gui/vite"

const root = path.dirname(fileURLToPath(import.meta.url))

const standaloneAssetsGuard = {
  name: "standalone-assets-guard",
  buildStart() {
    for (const file of ["index.html", "preload.cjs", "renderer.js"]) {
      const target = path.join(root, "dist", "standalone", file)
      if (!existsSync(target)) {
        throw new Error(
          `Missing standalone asset ${path.relative(root, target)}. Run \`bun run build\` (standalone build + copy) before building the GUI bundle.`,
        )
      }
    }
  },
}

export default defineConfig({
  plugins: [standaloneAssetsGuard, gui({ entry: "src/gui.tsx", outFile: "gui-experimental.cjs" })],
  build: { emptyOutDir: false },
})
