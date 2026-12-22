/**
 * The pages for the build (scripts/build.ts): the HTML of their components,
 * and the script of each page, which hydrates only its client components, as
 * agent-tunnel's src/server/render-pages.tsx. The build runs this file in a
 * child process from packages/agent-inject-web/, so Bun reads that
 * tsconfig.json (its JSX and `visage-dom`), and reads its stdout: the pages,
 * the scripts and their chunks as JSON.
 */
import path from 'node:path'

import { buildClient } from 'visage-dom/build'

import { appHtml } from '../client/app-page.tsx'
import { homeHtml } from '../client/home-page.tsx'

/** A page's script, and the chunks it loads later, by file name. */
async function script(page: string): Promise<{ entry: string; chunks: Record<string, string> }> {
  const build = await buildClient({ pages: [path.join(import.meta.dir, '..', 'client', page)] })
  // A warning is a server component that ships for nothing: fail the build.
  if (build.warnings.length > 0) throw new Error(build.warnings.join('\n'))
  const chunks = build.outputs.filter((output) => output !== build.entry)
  return {
    entry: await build.entry.text(),
    chunks: Object.fromEntries(await Promise.all(chunks.map(async (chunk) => [path.basename(chunk.path), await chunk.text()]))),
  }
}

export interface Rendered {
  pages: { home: string; app: string }
  scripts: { home: string; app: string }
  chunks: Record<string, string>
}

export async function renderPages(): Promise<Rendered> {
  const [home, app] = await Promise.all([script('home-page.tsx'), script('app-page.tsx')])
  return {
    pages: { home: homeHtml(), app: appHtml() },
    scripts: { home: home.entry, app: app.entry },
    chunks: { ...home.chunks, ...app.chunks },
  }
}

if (import.meta.main) console.log(JSON.stringify(await renderPages()))
