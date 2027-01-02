import { afterEach, beforeEach, expect, test } from 'bun:test'
import { flushSync, render } from 'visage-dom'
import type { Root } from 'visage-dom'

import { AddButtons } from './index.tsx'

let host: HTMLElement
let root: Root | null = null
let clicked: HTMLInputElement[] = []
const originalClick = HTMLInputElement.prototype.click

beforeEach(() => {
  document.body.innerHTML = ''
  host = document.createElement('div')
  document.body.appendChild(host)
  clicked = []
  HTMLInputElement.prototype.click = function () {
    clicked.push(this)
  }
})

afterEach(() => {
  HTMLInputElement.prototype.click = originalClick
  for (const input of document.querySelectorAll('input[type=file]')) {
    input.dispatchEvent(new Event('cancel'))
  }
  root?.unmount()
  root = null
})

function mount(onCamera = (): void => {}): void {
  root = render(AddButtons({ onFiles: () => {}, onCamera }), host)
  flushSync()
}

function button(testId: string): HTMLElement {
  const found = host.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
  if (!found) throw new Error(`no ${testId} button`)
  return found
}

test('Add files opens a picker for any file inside the click', () => {
  mount()
  button('add-file').click()
  // Checked before any microtask runs: the picker must open synchronously.
  expect(clicked).toHaveLength(1)
  expect(clicked[0]?.accept).toBe('')
  expect(clicked[0]?.multiple).toBe(true)
})

test('Camera hands off to the camera sheet', () => {
  let opened = 0
  mount(() => {
    opened += 1
  })
  button('camera').click()
  expect(opened).toBe(1)
  expect(clicked).toHaveLength(0)
})

test('Add files and Camera share the one button style', () => {
  mount()
  expect(button('add-file').className).toBe(button('camera').className)
  // Done is the 1 main button of the page.
  expect(button('add-file').classList.contains('btn--primary')).toBe(false)
})
