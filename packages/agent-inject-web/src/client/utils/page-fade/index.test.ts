import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { passClicksInFade } from './index.ts'

let end = new AbortController()
beforeEach(() => {
  end = new AbortController()
  passClicksInFade(end.signal)
})
afterEach(() => {
  end.abort()
  document.body.innerHTML = ''
  Reflect.deleteProperty(document, 'activeViewTransition')
})

/** A button under the pointer, and the clicks that it gets. */
function button() {
  document.body.innerHTML = '<button><span>Go</span></button>'
  const clicks: MouseEvent[] = []
  document.querySelector('button')?.addEventListener('click', (event) => clicks.push(event))
  return { clicks, under: spyOn(document, 'elementFromPoint').mockReturnValue(document.querySelector('span')) }
}

/** What a click during a fade is in a browser: one on the root. */
function clickRoot(): void {
  document.documentElement.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 5, clientY: 7, metaKey: true }))
}

test('a click in the fade ends it, and goes to the button under it with its keys', async () => {
  const { clicks, under } = button()
  let skipped = 0
  const fade = { skipTransition: () => (skipped += 1), finished: Promise.resolve() }
  Object.defineProperty(document, 'activeViewTransition', { value: fade, configurable: true })
  clickRoot()
  await Bun.sleep(0)
  expect(skipped).toBe(1)
  expect(under).toHaveBeenCalledWith(5, 7)
  expect(clicks.map((click) => click.metaKey)).toEqual([true])
  under.mockRestore()
})

test('with no fade a click is left alone', async () => {
  const { clicks, under } = button()
  clickRoot()
  document.querySelector('button')?.click()
  await Bun.sleep(0)
  expect(clicks.length).toBe(1)
  expect(under).not.toHaveBeenCalled()
  under.mockRestore()
})
