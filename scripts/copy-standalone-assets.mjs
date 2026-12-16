import { copyFile, mkdir } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const source = path.join(root, "src", "standalone")
const destination = path.join(root, "dist", "standalone")

await mkdir(destination, { recursive: true })
for (const file of ["index.html", "preload.cjs"]) {
  await copyFile(path.join(source, file), path.join(destination, file))
}
for (const file of ["markdown-globe.svg", "markdown-github.svg"]) {
  await copyFile(path.join(root, "src", "view", "opencode", file), path.join(destination, file))
}
