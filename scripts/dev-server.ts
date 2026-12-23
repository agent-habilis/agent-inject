/**
 * The web app server, from the sources: the site as `bun run build` makes it,
 * rebuilt on a change, as agent-tunnel's `web/src/server/dev.ts`.
 * `scripts/dev.ts` runs it; on its own, `bun scripts/dev-server.ts`. The pages
 * are rendered ahead of time and hydrated, so there is no hot module reload: a
 * change of the web package rebuilds the site into a fresh folder, and the
 * next load of the page shows it.
 *
 * The wasm is built once, at start. After a Rust change, run
 * `cargo task web-wasm`: the watcher sees the new binary and rebuilds onto its
 * new content-addressed name.
 */

import { watch } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { buildSite } from './build.ts'
import { createFetch } from './serve.ts'
import { GLUE_DIR } from './wasm-asset.ts'

const WEB = fileURLToPath(new URL('../packages/agent-inject-web/', import.meta.url))

const BASE_PORT = 3000
const PORT_ATTEMPTS = 10

/** Each build goes into a folder of its own, so a request never meets half a build. */
async function build(wasm: boolean): Promise<(req: Request) => Promise<Response>> {
  const out = await mkdtemp(path.join(tmpdir(), 'agent-inject-dev-'))
  await buildSite(out, { wasm })
  return createFetch(pathToFileURL(`${out}/`))
}

let current: (req: Request) => Promise<Response>
try {
  current = await build(true)
} catch (error) {
  console.error(`error: ${(error as Error).message}`)
  process.exit(1)
}

// Loopback only: `scripts/dev.ts --tailnet` puts it on the tailnet through
// `tailscale serve`.
const serve = (port: number) => Bun.serve({ hostname: '127.0.0.1', port, fetch: (req) => current(req) })

// An explicit PORT stays strict: `scripts/dev.ts` sets it and then polls that
// exact port, so moving up the ladder would break it silently.
function serveOnFreePort() {
  if (process.env.PORT) return serve(Number(process.env.PORT))
  for (let port = BASE_PORT; port < BASE_PORT + PORT_ATTEMPTS; port++) {
    try {
      return serve(port)
    } catch (err) {
      if ((err as { code?: string }).code !== 'EADDRINUSE') throw err
    }
  }
  console.error(`ports ${BASE_PORT}–${BASE_PORT + PORT_ATTEMPTS - 1} are all in use; set PORT`)
  process.exit(1)
}

const server = serveOnFreePort()

/**
 * Rebuild on a change, debounced: an editor writes in stages, and so does
 * wasm-bindgen. A failed build keeps the last good one and says why.
 */
let pending: ReturnType<typeof setTimeout> | null = null
let building = Promise.resolve()
function rebuild(): void {
  if (pending) clearTimeout(pending)
  pending = setTimeout(() => {
    pending = null
    building = building.then(async () => {
      try {
        current = await build(false)
        console.log('  rebuilt')
      } catch (error) {
        console.error(`  build failed: ${(error as Error).message}`)
      }
    })
  }, 150)
}

for (const dir of [path.join(WEB, 'src'), path.join(WEB, 'vendor'), fileURLToPath(GLUE_DIR)]) {
  try {
    watch(dir, { recursive: true }, rebuild).unref()
  } catch {
    console.warn(`  ${dir} is not watched; restart to see a change there`)
  }
}

console.log(`dev ${server.url}`)
