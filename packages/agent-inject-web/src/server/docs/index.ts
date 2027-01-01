/**
 * The docs at `/docs`, from the Markdown files in src/docs. Read at build time
 * only: the reader gets HTML, and no Markdown code.
 *
 * Markdown with GitHub's additions, and 2 things on top that GitHub shows well
 * too: a `> [!NOTE]` is a note, and the `###` sections between `<!-- steps -->`
 * and `<!-- /steps -->` are connected steps. A link to another site opens in a
 * new tab.
 */
import path from 'node:path'

import { micromark } from 'micromark'
import { gfm, gfmHtml } from 'micromark-extension-gfm'

import type { Block, DocPage, Heading } from '../../client/pages/docs/index.tsx'

/** The pages, in the order of the menu. `index` is `/docs` itself. */
const NAMES = ['index', 'getting-started', 'agent-apps', 'how-it-works', 'links'] as const

const DOCS = path.join(import.meta.dir, '..', '..', 'docs')

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"' }
/** The words of a piece of HTML that micromark wrote. */
const textOf = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&(?:amp|lt|gt|quot);/g, (entity) => ENTITIES[entity]!)

/** The id of a heading, as GitHub makes it. */
const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_ -]/gu, '')
    .replaceAll(' ', '-')

/** The HTML, cut at its code blocks: each one gets a copy button. */
function blocks(html: string): Block[] {
  return html
    .split(/(<pre><code[^>]*>[\s\S]*?<\/code><\/pre>)/)
    .filter((part) => part.trim() !== '')
    .map((part) =>
      part.startsWith('<pre>') ? { kind: 'code', text: textOf(part).replace(/\n$/, '') } : { kind: 'html', html: part.trim() },
    )
}

/**
 * The kinds of notice, `> [!NOTE]` in the Markdown, and their names, for a
 * screen reader. Note: good to know. Warning: the reader can give something
 * away, lose something, or be surprised. Danger: something is deleted, or cannot
 * be undone.
 */
const NOTICES = new Map([
  ['note', 'Note'],
  ['warning', 'Warning'],
  ['danger', 'Danger'],
])

export function parseDoc(source: string, href: string): DocPage {
  const [, meta, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source) ?? []
  const field = (name: string) => meta?.match(new RegExp(`^${name}: (.+)$`, 'm'))?.[1]
  const title = field('title')
  const description = field('description')
  if (body === undefined || !title || !description) throw new Error(`${href}: a page starts with its title and description`)

  const headings: Heading[] = []
  const ids = new Set<string>()
  const html = micromark(body, { allowDangerousHtml: true, extensions: [gfm()], htmlExtensions: [gfmHtml()] })
    .replace(/<h([23])>(.*?)<\/h\1>/g, (_, level: string, inner: string) => {
      const id = slug(textOf(inner))
      if (ids.has(id)) throw new Error(`${href}: 2 headings have the id ${id}`)
      ids.add(id)
      if (level === '2') headings.push({ id, title: textOf(inner) })
      return `<h${level} id="${id}">${inner}</h${level}>`
    })
    .replace(/<a href="https?:[^"]*"/g, '$& target="_blank" rel="noopener noreferrer"')
    .replace(/<blockquote>\s*<p>\[!(\w+)\]\s*([\s\S]*?)<\/blockquote>/g, (_, mark: string, inner: string) => {
      const kind = mark.toLowerCase()
      const name = NOTICES.get(kind)
      if (!name) throw new Error(`${href}: no notice is of the kind ${mark}`)
      return `<div class="callout callout--${kind}" role="note"><p class="visually-hidden">${name}</p><p>${inner}</div>`
    })

  const content = html.split(/<!-- steps -->([\s\S]*?)<!-- \/steps -->/).flatMap((part, at): Block[] =>
    at % 2 === 0
      ? blocks(part)
      : [{ kind: 'steps', steps: part.split(/(?=<h3 )/).filter((step) => step.trim() !== '').map(blocks) }],
  )
  return { href, title, description, headings, content }
}

export async function readDocs(): Promise<DocPage[]> {
  return Promise.all(
    NAMES.map(async (name) =>
      parseDoc(await Bun.file(path.join(DOCS, `${name}.md`)).text(), name === 'index' ? '/docs' : `/docs/${name}`),
    ),
  )
}
