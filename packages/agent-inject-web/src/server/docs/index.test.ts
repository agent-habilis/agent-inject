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

  test('a note is a note', () => {
    expect(doc('> [!NOTE]\n> Words.').content).toEqual([
      { kind: 'html', html: '<div class="callout" role="note"><p>Words.</p>\n</div>' },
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
    if (to === '/app/inject') continue
    const [href, id] = to.split('#')
    const target = ids.get(href || from)
    expect(target, `${from} links to ${to}`).toBeDefined()
    if (id) expect(target).toContain(id)
  }
})
