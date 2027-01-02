import { afterEach, expect, test } from 'bun:test'

import { flushSync, render } from 'visage-dom'
import type { Root } from 'visage-dom'

import { type DocPage, DocsPage } from './index.tsx'

const page = (href: string, headings: DocPage['headings']): DocPage => ({ href, title: href, description: '', headings, content: [] })
const PAGES = [page('/docs', [{ id: 'a', title: 'A' }]), page('/docs/links', [])]

let root: Root | undefined
afterEach(() => {
  root?.unmount()
  document.body.innerHTML = ''
})

test('only a page with sections has a list of them', () => {
  const lists = PAGES.map((_, at) => {
    root = render(DocsPage({ pages: PAGES, at }), document.body)
    flushSync()
    const list = document.querySelectorAll('.toc a').length
    const title = document.querySelector('.toc') !== null
    root.unmount()
    return { list, title }
  })
  expect(lists).toEqual([
    { list: 1, title: true },
    { list: 0, title: false },
  ])
})

test('the menu is 1 list: the docs under Docs, and only the open page is marked', () => {
  root = render(DocsPage({ pages: PAGES, at: 0 }), document.body)
  flushSync()
  const panel = document.querySelector('.site-menu-panel')!
  const rows = [...panel.querySelectorAll('a')].map((row) => [row.textContent, row.getAttribute('href'), row.getAttribute('aria-current')])
  expect(rows).toEqual([
    ['Home', '/', null],
    ['Docs', '/docs', null],
    ['/docs', '/docs', 'page'],
    ['/docs/links', '/docs/links', null],
    ['App', '/app/inject', null],
  ])
  expect(panel.querySelectorAll('[role="group"][aria-label="Docs"] a').length).toBe(PAGES.length)
})
