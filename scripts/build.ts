/**
 * Production bundle for the web app into `dist/`, as agent-tunnel's
 * web/src/server/build.ts: the pages are rendered to HTML ahead of time, and
 * each page's script hydrates only its client components.
 *
 * - `dist/index.html`: the landing page, at `/`.
 * - `dist/docs/index.html`, `dist/docs/<name>/index.html`: the docs.
 * - `dist/app/index.html`: the phone page, for every `/app/*` path.
 * - `dist/home.js`, `dist/docs.js`, `dist/app.js` and their chunks, at the root.
 * - `dist/visage.css` (the design system), `site.css`, `docs.css` and `app.css`.
 * - `dist/wasm/…`: the wasm under a content-addressed name, so a CDN or
 *   browser cannot serve yesterday's build under today's URL. See
 *   `wasm-asset.ts`.
 */

import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { buildWasm } from './build-wasm.ts'
import { brotli, wasmAsset, writeWasmPath } from './wasm-asset.ts'

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url))
/** The web package: its tsconfig.json has the JSX and visage-dom of the components. */
const WEB = path.join(REPO_ROOT, 'packages', 'agent-inject-web')
const STATIC = path.join(WEB, 'src', 'static')

/** What src/server/render-pages.tsx writes. */
interface Rendered {
  pages: { home: string; app: string }
  scripts: { home: string; app: string; docs: string }
  docs: { href: string; title: string; description: string; html: string }[]
  chunks: Record<string, string>
  favicon: string
}

function isTexts(value: unknown): value is Record<string, string> {
  return typeof value === 'object' && value !== null && Object.values(value).every((text) => typeof text === 'string')
}

function isRendered(value: unknown): value is Rendered {
  if (typeof value !== 'object' || value === null) return false
  if (!('pages' in value) || !('scripts' in value) || !('chunks' in value) || !('favicon' in value) || !('docs' in value)) return false
  const { pages, scripts, chunks, favicon, docs } = value
  if (!Array.isArray(docs) || !docs.every((doc) => isTexts(doc) && 'href' in doc && 'title' in doc && 'description' in doc && 'html' in doc)) return false
  if (typeof favicon !== 'string') return false
  return isTexts(pages) && isTexts(scripts) && isTexts(chunks) && 'home' in pages && 'app' in pages && 'home' in scripts && 'app' in scripts && 'docs' in scripts
}

/**
 * The HTML of the pages and the script of each. In a child process run from
 * the web package: Bun reads the tsconfig of the directory it starts in, and
 * that one has the JSX and the `visage-dom` paths of the components.
 */
async function rendered(): Promise<Rendered> {
  const child = Bun.spawn([process.execPath, path.join(WEB, 'src', 'server', 'render-pages.tsx')], {
    cwd: WEB,
    stdout: 'pipe',
    stderr: 'inherit',
  })
  const [out, code] = await Promise.all([new Response(child.stdout).text(), child.exited])
  if (code !== 0) throw new Error('the pages did not render')
  const parsed: unknown = JSON.parse(out)
  if (!isRendered(parsed)) throw new Error('the pages rendered to an unknown shape')
  return parsed
}

const text = (name: string) => Bun.file(path.join(STATIC, name)).text()
const vendored = (name: string) => Bun.file(path.join(WEB, 'vendor', 'visage', name)).text()

/**
 * A stylesheet with each `url("/icons/<name>.svg")` inlined as a data URL, as
 * agent-tunnel's home.css. An icon is a CSS mask, and a mask that has to be
 * fetched again draws nothing until the answer comes: a restyle made the icons
 * blink. Inlined, they are in memory.
 */
async function withIcons(name: string): Promise<string> {
  const css = await text(name)
  const names = [...new Set([...css.matchAll(/url\("\/icons\/([\w-]+\.svg)"\)/g)].map((match) => match[1]!))]
  const inlined = new Map(
    await Promise.all(
      names.map(async (icon) => {
        const svg = (await text(`icons/${icon}`))
          .replace(/<!--.*?-->/gs, '')
          .replace(/\s+/g, ' ')
          .trim()
        return [icon, `url("data:image/svg+xml,${encodeURIComponent(svg)}")`] as const
      }),
    ),
  )
  return css.replace(/url\("\/icons\/([\w-]+\.svg)"\)/g, (_, icon: string) => inlined.get(icon)!)
}

/**
 * Write the site into `out`. `wasm: false` skips the cargo build, for a dev
 * rebuild after a change of the pages only; the binary must already be built.
 */
export async function buildSite(out: string, { wasm = true }: { wasm?: boolean } = {}): Promise<string[]> {
  await rm(out, { recursive: true, force: true })
  // Every build: cargo is incremental, and bundling yesterday's wasm after a
  // Rust edit is the staleness the content-addressed name exists to prevent.
  if (wasm) await buildWasm()
  // Before the render: `agent-inject-wasm` imports the generated path.
  const asset = await wasmAsset()
  await writeWasmPath(asset)

  const { pages, scripts, chunks, favicon, docs } = await rendered()
  const page = async (name: string, app: string) => (await text(name)).replace('{{APP}}', () => app)
  const attribute = (words: string) => Bun.escapeHTML(words)
  const docPages = await Promise.all(
    docs.map(async ({ href, title, description, html }) => {
      const head = (await text('docs.html')).replaceAll('{{TITLE}}', () => attribute(title)).replaceAll('{{DESCRIPTION}}', () => attribute(description))
      return [`${href.slice(1)}/index.html`, head.replace('{{APP}}', () => html)] as const
    }),
  )
  const files: Record<string, string | Uint8Array> = {
    'index.html': await page('home.html', pages.home),
    'app/index.html': await page('app.html', pages.app),
    ...Object.fromEntries(docPages),
    'home.js': scripts.home,
    'docs.js': scripts.docs,
    'app.js': scripts.app,
    ...chunks,
    'visage.css': (await Promise.all(['system.css', 'site-footer.css'].map(vendored))).join('\n'),
    'site.css': await withIcons('site.css'),
    'docs.css': await withIcons('docs.css'),
    'app.css': await withIcons('app.css'),
    'favicon.svg': favicon,
    [asset.path.slice(1)]: asset.bytes,
    [`${asset.path.slice(1)}.br`]: await brotli(asset.bytes),
    [`${asset.path.slice(1)}.gz`]: Bun.gzipSync(asset.bytes, { level: 9 }),
  }
  await mkdir(out, { recursive: true })
  await Promise.all(Object.entries(files).map(([name, body]) => Bun.write(path.join(out, name), body)))
  return Object.keys(files)
}

if (import.meta.main) {
  const out = path.join(REPO_ROOT, 'dist')
  const written = await buildSite(out)
  for (const name of written) console.log(`  dist/${name}`)
}
