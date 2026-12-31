import { afterEach, expect, test } from 'bun:test'

import { flushSync, render } from 'visage-dom'
import type { Root } from 'visage-dom'

import { type DocPage, DocsPage } from './index.tsx'

const page = (href: string, title: string): DocPage => ({ href, title, description: '', headings: [], content: [] })
const PAGES = [page('/docs', 'Overview'), page('/docs/last', 'Last')]

let root: Root | undefined
afterEach(() => {
  root?.unmount()
  document.body.innerHTML = ''
})

test('the outside links end both menus, and are no pages of the docs', () => {
  root = render(DocsPage({ pages: PAGES, at: 1 }), document.body)
  flushSync()
  for (const menu of ['.docs-side', '.site-menu-panel']) {
    const titles = [...document.querySelectorAll(`${menu} .eyebrow`)].map((title) => title.textContent.trim())
    expect(titles, menu).toEqual(['Docs', 'Links'])
    const rows = [...document.querySelectorAll<HTMLAnchorElement>(`${menu} a`)]
    expect(rows.slice(-3).map((row) => [row.textContent.trim(), row.getAttribute('href')]), menu).toEqual([
      ['Last', '/docs/last'],
      ['GitHub', 'https://github.com/agent-habilis/agent-inject'],
      ['Discord', 'https://discord.gg/Y88YJwEeuZ'],
    ])
    for (const row of rows.slice(-2)) {
      expect(row.target).toBe('_blank')
      expect(row.rel).toBe('noopener noreferrer')
      expect(row.hasAttribute('aria-current')).toBe(false)
      expect(row.querySelector('.i-arrow')?.getAttribute('aria-hidden')).toBe('true')
    }
  }
  // The last page of the docs has no next one.
  expect([...document.querySelectorAll('.pager a')].map((link) => link.getAttribute('href'))).toEqual(['/docs'])
})
