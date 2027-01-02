import { afterEach, expect, test } from 'bun:test'

import { flushSync, render } from 'visage-dom'
import type { Root } from 'visage-dom'

import { HomePage } from './index.tsx'

let root: Root | undefined
afterEach(() => {
  root?.unmount()
  document.body.innerHTML = ''
})

test('the hero leads to the app and to the docs', () => {
  root = render(HomePage({}), document.body)
  flushSync()
  const links = [...document.querySelectorAll('.hero a')]
  expect(links.map((link) => [link.textContent.trim(), link.getAttribute('href'), link.className])).toEqual([
    ['App', '/app', 'btn btn--dark btn--lg'],
    ['Docs', '/docs', 'btn btn--lg'],
  ])
  expect(links.map((link) => link.firstElementChild?.className)).toEqual(['i i-layout-grid', 'i i-book-open'])
})
