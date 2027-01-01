import { describe, expect, test } from 'bun:test'

import type { Block } from '../../client/pages/docs/index.tsx'
import { parseDoc, readDocs } from './index.ts'

const doc = (body: string) => parseDoc(`---\ntitle: T\ndescription: D\n---\n${body}`, '/docs/t')

describe('parseDoc', () => {
  test('a section gets an id and goes in the list of the page', () => {
    const page = doc('## The `a` & b\n\n### Under it')
    expect(page.headings).toEqual([{ id: 'the-a--b', title: 'The a & b' }])
    expect(page.content).toEqual([
      { kind: 'html', html: '<h2 id="the-a--b">The <code>a</code> &amp; b</h2>\n<h3 id="under-it">Under it</h3>' },
    ])
  })

  test('a code block is its text, for the copy button', () => {
    expect(doc('```sh\na "b" <c> &amp;\n```').content).toEqual([{ kind: 'code', text: 'a "b" <c> &amp;' }])
  })

  test('the sections between the marks are steps', () => {
    const [steps, after] = doc('<!-- steps -->\n\n### One\n\nx\n\n### Two\n\n<!-- /steps -->\n\nend').content
    expect(steps?.kind === 'steps' && steps.steps.length).toBe(2)
    expect(after).toEqual({ kind: 'html', html: '<p>end</p>' })
  })

  test.each([
    ['NOTE', 'note', 'Note'],
    ['WARNING', 'warning', 'Warning'],
    ['DANGER', 'danger', 'Danger'],
  ])('a notice of the kind %s has its class, and its name for a screen reader', (mark, kind, title) => {
    expect(doc(`> [!${mark}]\n> Words.`).content).toEqual([
      {
        kind: 'html',
        html: `<div class="callout callout--${kind}" role="note"><p class="visually-hidden">${title}</p><p>Words.</p>\n</div>`,
      },
    ])
  })

  test('a notice of another kind stops the build', () => {
    expect(() => doc('> [!TIP]\n> Words.')).toThrow('the kind TIP')
  })

  test('a link to another site opens in a new tab, and one of ours does not', () => {
    expect(doc('[a](https://a.example/) [b](/docs) [c](#c)').content).toEqual([
      {
        kind: 'html',
        html: '<p><a href="https://a.example/" target="_blank" rel="noopener noreferrer">a</a> <a href="/docs">b</a> <a href="#c">c</a></p>',
      },
    ])
  })

  test('a page with no title, or 2 headings of 1 name, stops the build', () => {
    expect(() => parseDoc('# T', '/docs/t')).toThrow('title')
    expect(() => doc('## A\n\n## A')).toThrow('the id a')
  })
})

const html = (block: Block): string =>
  block.kind === 'html' ? block.html : block.kind === 'steps' ? block.steps.flat().map(html).join('') : ''

test('every link between the docs goes to a page and a section that exist', async () => {
  const pages = await readDocs()
  const ids = new Map(pages.map((page) => [page.href, [...page.content.map(html).join('').matchAll(/ id="([^"]+)"/g)].map((m) => m[1])]))
  const links = pages.flatMap((page) =>
    [...page.content.map(html).join('').matchAll(/ href="([^"]+)"/g)].map((match) => ({ from: page.href, to: match[1]! })),
  )
  expect(links.length).toBeGreaterThan(0)
  for (const { from, to } of links) {
    if (to === '/app/inject' || to.startsWith('https://')) continue
    const [href, id] = to.split('#')
    const target = ids.get(href || from)
    expect(target, `${from} links to ${to}`).toBeDefined()
    if (id) expect(target).toContain(id)
  }
})

test('Links is the last page, with our places outside this site', async () => {
  const page = (await readDocs()).at(-1)!
  expect([page.href, page.title]).toEqual(['/docs/links', 'Links'])
  const links = [...page.content.map(html).join('').matchAll(/<a href="([^"]+)" target="_blank"[^>]*>([^<]+)</g)]
  expect(links.map(([, href, title]) => [title, href])).toEqual([
    ['GitHub', 'https://github.com/agent-habilis/agent-inject'],
    ['Discord', 'https://discord.gg/Y88YJwEeuZ'],
  ])
})
