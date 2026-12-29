import { defineConfig, configDefaults } from "vitest/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    // Safety net: `agents` / `partyserver` import the virtual `cloudflare:*`
    // modules (only available inside workerd). The worker-entry test mocks the
    // `agents` package so these never load in Node, but if any test transitively
    // pulls them in, these aliases resolve them to local stubs rather than
    // crashing Node's ESM loader. Tests needing real runtime behavior use
    // Miniflare instead.
    alias: [
      // El render de la imagen de disponibilidad carga un .wasm que solo entiende workerd.
      { find: /^.*\.wasm$/, replacement: path.resolve(HERE, "test/stubs/wasm.ts") },
      { find: "cloudflare:workers", replacement: path.resolve(HERE, "test/stubs/cloudflare-workers.ts") },
      { find: "cloudflare:email", replacement: path.resolve(HERE, "test/stubs/cloudflare-email.ts") },
    ],
  },
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    // Los `._*.test.ts` que macOS mete al empaquetar casan con el include y tumban a Vitest.
    exclude: [...configDefaults.exclude, "**/._*"],
    setupFiles: ["test/helpers/apagarMiniflare.ts"],
    pool: "forks",
    // Vitest 4 quitó `poolOptions`. Pocos forks a propósito: cada prueba levanta un
    // workerd, y con un fork por núcleo la máquina se queda sin puertos.
    maxWorkers: 4,
    // Most tests spin up a real Miniflare (workerd process + full D1 schema)
    // in beforeEach; under machine load that alone can blow the 5s default.
    // These are integration tests — give them real headroom.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
