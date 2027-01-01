import { afterEach, beforeEach, expect, jest, spyOn, test } from 'bun:test'
import { flushSync, render } from 'visage-dom'
import type { Root } from 'visage-dom'

import * as client from '../../utils/client/index.ts'
import type { Connection } from '../../utils/client/index.ts'
import { MIN_LOADING_MS } from '../../components/loading/index.tsx'
import { InjectPage, type InjectSessionProps, InjectSession as Session, Screen } from './index.tsx'

/** A session in the page that is around it. */
const InjectSession = (props: InjectSessionProps) => Screen({ children: Session(props) })

let host: HTMLElement
let root: Root | null = null
const originalClick = HTMLInputElement.prototype.click

beforeEach(() => {
  document.body.innerHTML = ''
  host = document.createElement('div')
  document.body.appendChild(host)
  HTMLInputElement.prototype.click = function () {}
})

afterEach(() => {
  HTMLInputElement.prototype.click = originalClick
  root?.unmount()
  root = null
})

const settle = async (): Promise<void> => {
  for (let round = 0; round < 5; round += 1) await Promise.resolve()
  flushSync()
}

interface FakeConnection extends Connection {
  uploads: string[]
  finishes: number
  drop(reason: string): void
}

function fakeConnection(): FakeConnection {
  let drop: (reason: string) => void = () => {}
  const closed = new Promise<string>((resolve) => {
    drop = resolve
  })
  const uploads: string[] = []
  const connection: FakeConnection = {
    dataPath: 'relay',
    uploads,
    finishes: 0,
    drop: (reason) => drop(reason),
    finish: () => {
      connection.finishes += 1
      return Promise.resolve(uploads.length)
    },
    upload: (name) => {
      uploads.push(name)
      return Promise.resolve(name)
    },
    closed: () => closed,
    close: () => Promise.resolve(),
  }
  return connection
}

/** The visible text of `testId`, without the scoped `<style>` a component renders inside itself. */
function text(testId: string): string | undefined {
  const el = host.querySelector(`[data-testid="${testId}"]`)
  if (!el) return undefined
  const copy = el.cloneNode(true) as Element
  for (const style of copy.querySelectorAll('style')) style.remove()
  return copy.textContent?.trim()
}

function status(): string | undefined {
  return text('inject-status')
}

function doneButton(): HTMLButtonElement {
  const button = host.querySelector<HTMLButtonElement>('[data-testid="done"]')
  if (!button) throw new Error('no done button')
  return button
}

function pick(names: string[]): void {
  host.querySelector<HTMLElement>('[data-testid="add-file"]')?.click()
  const input = [...document.querySelectorAll<HTMLInputElement>('input[type=file]')].pop()
  Object.defineProperty(input, 'files', {
    value: names.map((name) => new File([name], name)),
    configurable: true,
  })
  input?.dispatchEvent(new Event('change'))
}

test('an invalid link fails without dialling', async () => {
  let dials = 0
  root = render(
    InjectSession({
      ticket: 'not/base58!',
      connect: () => {
        dials += 1
        return Promise.reject(new Error('unreachable'))
      },
    }),
    host,
  )
  await settle()
  expect(dials).toBe(0)
  expect(host.querySelector('[data-testid="inject-failed"]')?.textContent).toContain(
    'not an agent-inject link',
  )
})

test('picked files upload once connected, and a dropped link redials', async () => {
  const connections: FakeConnection[] = []
  root = render(
    InjectSession({
      ticket: '3xYz',
      connect: () => {
        const opened = fakeConnection()
        connections.push(opened)
        return Promise.resolve(opened)
      },
    }),
    host,
  )
  await settle()
  expect(status()).toBe('Connected')

  host.querySelector<HTMLElement>('[data-testid="add-file"]')?.click()
  const input = document.querySelector<HTMLInputElement>('input[type=file]')
  Object.defineProperty(input, 'files', {
    value: [new File(['a'], 'a.txt'), new File(['b'], 'b.txt')],
    configurable: true,
  })
  input?.dispatchEvent(new Event('change'))
  await settle()

  expect(connections[0]?.uploads).toEqual(['a.txt', 'b.txt'])
  const statuses = [...host.querySelectorAll<HTMLElement>('[data-testid="upload-row"]')].map(
    (row) => row.dataset['status'],
  )
  expect(statuses).toEqual(['saved', 'saved'])

  // A drop redials straight away; backoff only applies to failed dials.
  connections[0]?.drop('receiver went away')
  await settle()
  expect(connections).toHaveLength(2)
  expect(host.textContent).toContain('Connected')
})

test('Done waits for uploads, finishes the session, and stops redialling', async () => {
  const connections: FakeConnection[] = []
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  root = render(
    InjectSession({
      ticket: '3xYz',
      connect: () => {
        const opened = fakeConnection()
        const upload = opened.upload
        opened.upload = async (...args) => {
          await held
          return upload(...args)
        }
        connections.push(opened)
        return Promise.resolve(opened)
      },
    }),
    host,
  )
  await settle()
  expect(doneButton().disabled).toBe(true)

  pick(['a.txt'])
  await settle()
  expect(doneButton().disabled).toBe(true)

  release()
  await settle()
  expect(doneButton().disabled).toBe(false)

  doneButton().click()
  await settle()
  expect(connections[0]?.finishes).toBe(1)
  expect(host.textContent).toContain('Finished')
  expect(host.textContent).toContain('1 file sent')
  expect(host.querySelector('[data-testid="add-file"]')).toBeNull()

  // The receiver closes the connection after done; that is not a drop.
  connections[0]?.drop('closed by peer')
  await settle()
  expect(connections).toHaveLength(1)
})

test('the bar names the app, and the box has the link state', async () => {
  root = render(
    InjectSession({
      ticket: '3xYz',
      connect: () => Promise.resolve(fakeConnection()),
    }),
    host,
  )
  expect(status()).toBe('Connecting')
  await settle()
  expect(text('inject-brand')).toBe('agent-inject')
  // Which path carries the bytes is a debugging detail; it lives on the title.
  expect(status()).toBe('Connected')
  expect(host.querySelector('[data-testid="inject-status"]')?.getAttribute('title')).toBe('over relay')
})

/** The box of the connection: its title, and its badge, which a screen reader hears. */
function box() {
  const card = host.querySelector('[data-testid="connection"]')
  return {
    h1: host.querySelectorAll('h1').length,
    title: card?.querySelector('h2')?.textContent,
    badge: card?.querySelector('[role="status"]')?.textContent.trim(),
  }
}

test('the box of the connection shows its state in every state of a session', async () => {
  const connections: FakeConnection[] = []
  let refuse = false
  root = render(
    InjectSession({
      ticket: '3xYz',
      connect: () => {
        if (refuse) return Promise.reject(new Error('gone'))
        const opened = fakeConnection()
        connections.push(opened)
        return Promise.resolve(opened)
      },
    }),
    host,
  )
  expect(box()).toEqual({ h1: 1, title: 'Connection', badge: 'Connecting' })
  await settle()
  expect(box()).toEqual({ h1: 1, title: 'Connection', badge: 'Connected' })

  refuse = true
  connections[0]?.drop('gone')
  await settle()
  expect(box()).toEqual({ h1: 1, title: 'Connection', badge: 'Reconnecting' })
  refuse = false

  root.unmount()
  root = render(InjectSession({ ticket: '3xYz', connect: () => Promise.resolve(fakeConnection()) }), host)
  await settle()
  pick(['a.jpg'])
  await settle()
  doneButton().click()
  await settle()
  expect(box()).toEqual({ h1: 1, title: 'Connection', badge: 'Finished' })
})

test('the live region stays the same element, so each change is heard', async () => {
  root = render(InjectSession({ ticket: '3xYz', connect: () => Promise.resolve(fakeConnection()) }), host)
  const region = host.querySelector('[data-testid="connection"] [role="status"]')
  await settle()
  pick(['a.jpg'])
  await settle()
  doneButton().click()
  await settle()
  expect(region?.textContent.trim()).toBe('Finished')
  expect(region?.isConnected).toBe(true)
})

test('a finish that fails keeps the files, says so, and offers to reconnect', async () => {
  let dials = 0
  const broken = () => {
    dials += 1
    return Promise.resolve({ ...fakeConnection(), finish: () => Promise.reject(new Error('gone')) })
  }
  root = render(InjectSession({ ticket: '3xYz', connect: broken }), host)
  await settle()
  pick(['a.jpg'])
  await settle()
  doneButton().click()
  await settle()
  expect(box()).toEqual({ h1: 1, title: 'Connection', badge: 'Not connected' })
  expect(host.querySelectorAll('[data-testid="upload-row"]').length).toBe(1)
  host.querySelector<HTMLButtonElement>('[data-testid="reconnect"]')?.click()
  await settle()
  expect(dials).toBe(2)
  expect(box().badge).toBe('Connected')
})

test('a link that is wrong shows the box too', async () => {
  root = render(InjectSession({ ticket: 'no/pe', connect: () => Promise.resolve(fakeConnection()) }), host)
  await settle()
  expect(box()).toEqual({ h1: 1, title: 'Connection', badge: 'Not connected' })
  expect(host.querySelector('[data-testid="reconnect"]')).toBeNull()
})

test('the empty state holds the room of the list, unseen once a file comes', async () => {
  root = render(InjectSession({ ticket: '3xYz', connect: () => Promise.resolve(fakeConnection()) }), host)
  await settle()
  const empty = () => host.querySelector<HTMLElement>('.list-frame > .empty')
  expect(empty()?.dataset.ghost).toBe('false')
  expect(empty()?.hasAttribute('aria-hidden')).toBe(false)
  expect(empty()?.textContent).toContain('Nothing sent yet')

  pick(['a.jpg'])
  await settle()
  expect(host.querySelectorAll('.list-frame > .list > li').length).toBe(1)
  expect(empty()?.dataset.ghost).toBe('true')
  expect(empty()?.getAttribute('aria-hidden')).toBe('true')
})

test('Done starts disabled and turns primary once a file is saved', async () => {
  root = render(
    InjectSession({
      ticket: '3xYz',
      connect: () => Promise.resolve(fakeConnection()),
    }),
    host,
  )
  await settle()
  expect(doneButton().disabled).toBe(true)
  expect(doneButton().classList.contains('btn--primary')).toBe(false)

  pick(['a.jpg'])
  await settle()
  expect(doneButton().disabled).toBe(false)
  // visage's filled button: prominent once there is something to finish.
  expect(doneButton().classList.contains('btn--primary')).toBe(true)
})

test('a session that starts here shows the prompt, and keeps it once the agent connects', async () => {
  let arrive: (connection: Connection) => void = () => {}
  root = render(
    InjectSession({
      ticket: '3xYz',
      invited: true,
      connect: () =>
        new Promise((resolve) => {
          arrive = resolve
        }),
    }),
    host,
  )
  await settle()
  expect(status()).toBe('Waiting')
  const blinking = () => host.querySelectorAll('[data-testid="inject-status"] .dot--live').length
  expect(blinking()).toBe(1)
  expect(text('agent-prompt-text')).toContain('start_inject with the code 3xYz')

  // Files added before the agent is there go when it is.
  pick(['a.txt'])
  await settle()
  const agent = fakeConnection()
  arrive(agent)
  await settle()
  expect(status()).toBe('Connected')
  expect(blinking()).toBe(0)
  expect(agent.uploads).toEqual(['a.txt'])
  expect(text('agent-prompt-text')).toContain('3xYz')
})

test('a session from a link shows no prompt', async () => {
  root = render(InjectSession({ ticket: '3xYz', connect: () => Promise.resolve(fakeConnection()) }), host)
  await settle()
  expect(host.querySelector('[data-testid="agent-prompt"]')).toBeNull()
})

test('Done needs both a connection and a file', async () => {
  const arrivals: ((connection: Connection) => void)[] = []
  root = render(
    InjectSession({
      ticket: '3xYz',
      invited: true,
      connect: () => new Promise((resolve) => arrivals.push(resolve)),
    }),
    host,
  )
  await settle()
  expect(doneButton().disabled).toBe(true)

  // A file, and no connection.
  pick(['a.txt'])
  await settle()
  expect(doneButton().disabled).toBe(true)

  // Both.
  const agent = fakeConnection()
  arrivals[0]?.(agent)
  await settle()
  expect(doneButton().disabled).toBe(false)

  // The connection drops: a saved file is not enough.
  agent.drop('agent went away')
  await settle()
  expect(status()).toBe('Reconnecting')
  expect(doneButton().disabled).toBe(true)
})

test('Done stays disabled when connected with no file', async () => {
  root = render(InjectSession({ ticket: '3xYz', connect: () => Promise.resolve(fakeConnection()) }), host)
  await settle()
  expect(status()).toBe('Connected')
  expect(doneButton().disabled).toBe(true)
})

declare const happyDOM: { setURL(url: string): void }

/** The first paint of the page, on the clock of `performance.now()`. `null`: none yet. */
function paintedAt(time: number | null) {
  const entries = time === null ? [] : [{ startTime: time } as PerformanceEntry]
  return spyOn(performance, 'getEntriesByName').mockReturnValue(entries)
}

/** The page opened at `address`, up to the point where the session shows: the spinner has had its time. */
async function open(address: string): Promise<void> {
  happyDOM.setURL(`http://localhost${address}`)
  using _ = paintedAt(performance.now() - MIN_LOADING_MS)
  root = render(InjectPage({}), host)
  await settle()
}

test('a link opens the session of its ticket, and asks for no agent', async () => {
  await open('/app/inject#ticket=3xYz')
  expect(doneButton()).toBeDefined()
  expect(host.querySelector('[data-testid="agent-prompt"]')).toBeNull()
  expect(location.pathname + location.hash).toBe('/app/inject#ticket=3xYz')
})

test('the app has no footer, with a session or with a bad link', async () => {
  for (const address of ['/app/inject#ticket=3xYz', '/app/inject?transport=udp#ticket=3xYz']) {
    await open(address)
    expect(host.querySelector('[data-testid="connection"]')).not.toBeNull()
    expect(host.querySelector('footer')).toBeNull()
    root?.unmount()
  }
})

test('an old link opens too, and its ticket leaves the path', async () => {
  await open('/app/inject/3xYz?transport=relay')
  expect(doneButton()).toBeDefined()
  expect(host.querySelector('[data-testid="agent-prompt"]')).toBeNull()
  expect(location.pathname + location.search + location.hash).toBe('/app/inject?transport=relay#ticket=3xYz')
})

test('below the path of a shared site, an old link keeps that path', async () => {
  await open('/share/_site/Kq3zXv9a/f1/app/inject/3xYz')
  expect(doneButton()).toBeDefined()
  expect(location.pathname + location.hash).toBe('/share/_site/Kq3zXv9a/f1/app/inject#ticket=3xYz')
})

test('an old link with a bad option loses its ticket from the path too', async () => {
  await open('/app/inject/3xYz?transport=udp')
  expect(host.querySelector('[data-testid="inject-failed"]')?.textContent).toContain('bad option')
  expect(location.pathname + location.hash).toBe('/app/inject#ticket=3xYz')
})

test('a code opens the session that started here, with its prompt', async () => {
  await open('/app/inject#3xYz')
  expect(text('agent-prompt-text')).toContain('start_inject with the code 3xYz')
  expect(location.pathname + location.hash).toBe('/app/inject#3xYz')
})

/** Makes no code: `answer` does, when the test says so. */
function pendingInvite() {
  const codes: ((code: string) => void)[] = []
  const spy = spyOn(client, 'createInvite').mockImplementation(() => new Promise((resolve) => codes.push(resolve)))
  return { codes, [Symbol.dispose]: () => spy.mockRestore() }
}

test('a code that comes after the page moved to another session leaves its address alone', async () => {
  using invite = pendingInvite()
  await open('/app/inject')
  expect(invite.codes.length).toBe(1)
  happyDOM.setURL('http://localhost/app/inject#ticket=4abc')
  window.dispatchEvent(new Event('hashchange'))
  await settle()
  invite.codes[0]?.('3xYz')
  await settle()
  expect(location.pathname + location.hash).toBe('/app/inject#ticket=4abc')
  expect(doneButton()).toBeDefined()
  expect(host.querySelector('[data-testid="agent-prompt"]')).toBeNull()
})

test('a code that comes after the page is gone leaves the address alone', async () => {
  using invite = pendingInvite()
  await open('/app/inject')
  expect(invite.codes.length).toBe(1)
  root?.unmount()
  root = null
  invite.codes[0]?.('3xYz')
  await settle()
  expect(location.pathname + location.hash).toBe('/app/inject')
})

test('a new session puts its code into the address', async () => {
  using invite = pendingInvite()
  await open('/app/inject?transport=relay')
  invite.codes[0]?.('3xYz')
  await settle()
  expect(location.pathname + location.search + location.hash).toBe('/app/inject?transport=relay#3xYz')
  expect(text('agent-prompt-text')).toContain('start_inject with the code 3xYz')
})

const spinner = () => host.querySelector('[data-testid="loading"]')
const boxes = () => host.querySelectorAll('main > section').length

/** The page opened at `address` on a fake clock, painted `paint` ms after its script ran. */
async function start(address: string, paint: number | null = 0) {
  happyDOM.setURL(`http://localhost${address}`)
  jest.useFakeTimers()
  const spy = paintedAt(paint === null ? null : performance.now() + paint)
  root = render(InjectPage({}), host)
  await settle()
  return {
    wait: async (ms: number) => {
      jest.advanceTimersByTime(ms)
      await settle()
    },
    [Symbol.dispose]: () => {
      root?.unmount()
      root = null
      spy.mockRestore()
      jest.useRealTimers()
    },
  }
}

test('a fast start: the spinner stays its minimum, then every box is in its place at once', async () => {
  using invite = pendingInvite()
  using page = await start('/app/inject')
  invite.codes[0]?.('3xYz')
  await page.wait(MIN_LOADING_MS - 1)
  expect(spinner()?.getAttribute('role')).toBe('status')
  expect(spinner()?.textContent).toBe('starting…')
  expect(boxes()).toBe(0)
  await page.wait(1)
  expect(spinner()).toBeNull()
  expect(text('agent-prompt-text')).toContain('3xYz')
  expect(doneButton().disabled).toBe(true)
})

test('the minimum counts from the first paint, also when that comes after the script', async () => {
  using page = await start('/app/inject#ticket=3xYz', 300)
  await page.wait(MIN_LOADING_MS + 299)
  expect(spinner()).not.toBeNull()
  await page.wait(1)
  expect(spinner()).toBeNull()
  expect(doneButton()).toBeDefined()
})

test('a page that is not painted yet, in a tab behind another, still starts', async () => {
  using page = await start('/app/inject#ticket=3xYz', null)
  await page.wait(MIN_LOADING_MS)
  expect(spinner()).toBeNull()
})

test('a slow start: the spinner stays as long as it takes, and no longer', async () => {
  using invite = pendingInvite()
  using page = await start('/app/inject')
  await page.wait(3 * MIN_LOADING_MS)
  expect(spinner()).not.toBeNull()
  expect(boxes()).toBe(0)
  invite.codes[0]?.('3xYz')
  await page.wait(0)
  expect(spinner()).toBeNull()
  expect(text('agent-prompt-text')).toContain('3xYz')
})

test('a start that fails shows its error after the same minimum', async () => {
  using _ = spyOn(client, 'createInvite').mockRejectedValue(new Error('no network'))
  using page = await start('/app/inject')
  await page.wait(MIN_LOADING_MS - 1)
  expect(spinner()).not.toBeNull()
  expect(host.querySelector('[data-testid="inject-failed"]')).toBeNull()
  await page.wait(1)
  expect(spinner()).toBeNull()
  expect(text('inject-failed')).toContain('no network')
})

test('a start that never ends says so, and a code that comes after all opens its session', async () => {
  using invite = pendingInvite()
  using page = await start('/app/inject')
  await page.wait(60_000)
  expect(spinner()).toBeNull()
  expect(text('inject-failed')).toContain('did not load in time')
  invite.codes[0]?.('3xYz')
  await page.wait(0)
  expect(text('agent-prompt-text')).toContain('3xYz')
})

test('a page that is left during the wait ends with nothing to run', async () => {
  using invite = pendingInvite()
  using page = await start('/app/inject')
  root?.unmount()
  root = null
  expect(jest.getTimerCount()).toBe(0)
  invite.codes[0]?.('3xYz')
  await page.wait(60_000)
  expect(host.textContent).toBe('')
  expect(location.hash).toBe('')
})

test('the session connects behind the spinner', async () => {
  const dials: string[] = []
  using _ = spyOn(client, 'connect').mockImplementation((ticket) => {
    dials.push(ticket)
    return Promise.resolve(fakeConnection())
  })
  using page = await start('/app/inject#ticket=3xYz')
  expect(dials).toEqual(['3xYz'])
  expect(boxes()).toBe(0)
  await page.wait(MIN_LOADING_MS)
  expect(status()).toBe('Connected')
})

test('the focus stays where it is when the boxes come', async () => {
  using page = await start('/app/inject#ticket=3xYz')
  const brand = host.querySelector<HTMLElement>('[data-testid="inject-brand"]')
  brand?.focus()
  expect(document.activeElement).toBe(brand)
  await page.wait(MIN_LOADING_MS)
  expect(spinner()).toBeNull()
  expect(document.activeElement).toBe(brand)
})

/** Animations that run until `end`, in a browser that has them. happy-dom has none. */
function animations() {
  const ends: (() => void)[] = []
  const proto = HTMLElement.prototype as { getAnimations?: unknown }
  const before = Object.getOwnPropertyDescriptor(proto, 'getAnimations')
  Object.defineProperty(proto, 'getAnimations', {
    configurable: true,
    value: () => [{ finished: new Promise<void>((resolve) => ends.push(resolve)) }],
  })
  return {
    end: async () => {
      for (const end of ends.splice(0)) end()
      await settle()
    },
    [Symbol.dispose]: () => {
      if (before) Object.defineProperty(proto, 'getAnimations', before)
      else Reflect.deleteProperty(proto, 'getAnimations')
    },
  }
}

/** The marked boxes, each with its title or its words, in the order in which they come. */
function arriving(): (string | undefined)[] {
  const marked = [...host.querySelectorAll<HTMLElement>('[data-arrive]')]
  const at = (box: HTMLElement) => Number(box.style.getPropertyValue('--arrive-at'))
  return marked.sort((a, b) => at(a) - at(b)).map((box) => (box.querySelector('h2') ?? box).textContent?.trim())
}

test('the spinner goes first, then the boxes come in the order of the random numbers, and keep no mark', async () => {
  using _random = spyOn(Math, 'random').mockReturnValue(0)
  using _ = spyOn(client, 'connect').mockReturnValue(new Promise(() => {}))
  using moves = animations()
  using page = await start('/app/inject#ticket=3xYz')
  await page.wait(MIN_LOADING_MS)
  expect(spinner()?.hasAttribute('data-leave')).toBe(true)
  expect(boxes()).toBe(0)

  await moves.end()
  expect(spinner()).toBeNull()
  expect(arriving()).toEqual(['Done', 'Connection', 'Files', 'Camera', 'Uploads'])
  // On the page, and for a screen reader, they stay as one reads them.
  const read = [...host.querySelectorAll('#main h2, [data-testid="done"]')].map((box) => box.textContent?.trim())
  expect(read).toEqual(['Connection', 'Files', 'Camera', 'Uploads', 'Done'])
  // They can be used while they come.
  pick(['a.jpg'])
  await settle()
  expect(host.querySelectorAll('[data-testid="upload-row"]').length).toBe(1)

  await moves.end()
  expect(arriving()).toEqual([])
  expect(host.querySelector('[style*="--arrive"]')).toBeNull()
})

test('the boxes come once: not on a change of state, nor for another link', async () => {
  const opened = fakeConnection()
  using _ = spyOn(client, 'connect').mockReturnValue(Promise.resolve(opened))
  using moves = animations()
  using page = await start('/app/inject#ticket=3xYz')
  await page.wait(MIN_LOADING_MS)
  await moves.end()
  await moves.end()
  pick(['a.jpg'])
  await settle()
  expect(arriving()).toEqual([])
  doneButton().click()
  await settle()
  expect(status()).toBe('Finished')
  expect(arriving()).toEqual([])

  happyDOM.setURL('http://localhost/app/inject#ticket=4abc')
  window.dispatchEvent(new Event('hashchange'))
  await settle()
  expect(doneButton()).toBeDefined()
  expect(arriving()).toEqual([])
})

test('in a tab that nobody sees, and with no animations, the boxes are just there', async () => {
  using _ = spyOn(client, 'connect').mockReturnValue(new Promise(() => {}))
  {
    using page = await start('/app/inject#ticket=3xYz')
    await page.wait(MIN_LOADING_MS)
    expect(doneButton()).toBeDefined()
    expect(arriving()).toEqual([])
  }
  using moves = animations()
  Object.defineProperty(document, 'hidden', { value: true, configurable: true })
  try {
    using page = await start('/app/inject#ticket=3xYz')
    await page.wait(MIN_LOADING_MS)
    expect(doneButton()).toBeDefined()
    expect(arriving()).toEqual([])
    await moves.end()
  } finally {
    Reflect.deleteProperty(document, 'hidden')
  }
})

test('another link in the same tab opens its session, though only the hash changes', async () => {
  await open('/app/inject#3xYz')
  expect(host.querySelector('[data-testid="agent-prompt"]')).not.toBeNull()
  happyDOM.setURL('http://localhost/app/inject#ticket=4abc')
  window.dispatchEvent(new Event('hashchange'))
  await settle()
  expect(doneButton()).toBeDefined()
  expect(host.querySelector('[data-testid="agent-prompt"]')).toBeNull()
})

/** An agent that can go and come back: each dial is the test's to answer. */
function agent() {
  const dials: { signal?: AbortSignal; answer: (connection: Connection) => void; refuse: (error: Error) => void }[] = []
  const connect = (_ticket: string, signal?: AbortSignal) =>
    new Promise<Connection>((answer, refuse) => {
      dials.push({ signal, answer, refuse })
    })
  return { dials, connect }
}

/** A connection that counts how often it is closed. */
function counted(over: Partial<Connection> = {}) {
  const base = fakeConnection()
  const made = Object.assign(base, { closes: 0 }, over)
  made.close = () => {
    made.closes += 1
    return Promise.resolve()
  }
  return made
}

const LIMITS = { dialMs: 40, giveUpMs: 100 }
const rows = () => [...host.querySelectorAll<HTMLElement>('[data-testid="upload-row"]')].map((row) => row.dataset['status'])
const reconnect = () => host.querySelector<HTMLButtonElement>('[data-testid="reconnect"]')

for (const invited of [false, true]) {
  test(`an agent that is gone: the page gives up, and a late dial changes nothing (${invited ? 'code' : 'link'})`, async () => {
    const { dials, connect } = agent()
    root = render(InjectSession({ ticket: '3xYz', invited, connect, limits: LIMITS }), host)
    const first = counted()
    dials[0]?.answer(first)
    await settle()
    pick(['a.txt'])
    await settle()
    first.drop('timed out')
    await settle()
    pick(['b.txt'])
    expect(box().badge).toBe('Reconnecting')

    await Bun.sleep(250)
    expect(box().badge).toBe('Not connected')
    expect(text('connection')).toContain('does not answer')
    expect(rows()).toEqual(['saved', 'failed'])
    expect(reconnect()).not.toBeNull()
    const given = dials.length
    expect(dials.slice(1).every((dial) => dial.signal?.aborted)).toBe(true)

    const late = counted()
    const answerLate = async (badge: string) => {
      dials[1]?.answer(late)
      await settle()
      expect(late.closes).toBe(1)
      expect(late.uploads).toEqual([])
      expect(box().badge).toBe(badge)
    }
    // Late after the page gave up, and late after Reconnect.
    if (!invited) await answerLate('Not connected')
    expect(dials.length).toBe(given)

    // The agent is alive again: the waiting file goes once, the saved one not again.
    reconnect()?.click()
    await settle()
    expect(dials.length).toBe(given + 1)
    if (invited) await answerLate('Connecting')
    const second = counted()
    dials.at(-1)?.answer(second)
    await settle()
    expect(box().badge).toBe('Connected')
    expect(second.uploads).toEqual(['b.txt'])
    expect(rows()).toEqual(['saved', 'saved'])
  })
}

test('a session that starts here waits for its first agent with no end', async () => {
  const { dials, connect } = agent()
  root = render(InjectSession({ ticket: '3xYz', invited: true, connect, limits: LIMITS }), host)
  await Bun.sleep(250)
  expect(box().badge).toBe('Waiting')
  expect(dials.length).toBe(1)
  expect(dials[0]?.signal?.aborted).toBe(false)
})

test('Done to an agent that is gone fails, and stays so when the connection ends after it', async () => {
  const { dials, connect } = agent()
  root = render(InjectSession({ ticket: '3xYz', connect, limits: LIMITS }), host)
  let refuse: (error: Error) => void = () => {}
  const gone = counted({ finish: () => new Promise((_, reject) => (refuse = reject)) })
  dials[0]?.answer(gone)
  await settle()
  pick(['a.txt'])
  await settle()
  doneButton().click()
  await settle()
  expect(box().badge).toBe('Finishing')
  refuse(new Error('timed out'))
  gone.drop('timed out')
  await Bun.sleep(30)
  expect(box().badge).toBe('Not connected')
  expect(text('connection')).toContain('did not confirm Done')
  expect(dials.length).toBe(1)
  expect(gone.closes).toBe(1)

  reconnect()?.click()
  await settle()
  dials[1]?.answer(counted())
  await settle()
  expect(box().badge).toBe('Connected')
  doneButton().click()
  await settle()
  expect(box().badge).toBe('Finished')
})

/** Hide or show the page, as a phone that is locked or opened again. */
function seen(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}

/** A page that parks at its first failed dial: every wait before a next one is over its time. */
const PARKS_AT_ONCE = { dialMs: 60_000, giveUpMs: 400 }

/** A session whose agent goes while the page is hidden, up to where no dial is left. */
async function parkedSession() {
  const { dials, connect } = agent()
  root = render(InjectSession({ ticket: '3xYz', connect, limits: PARKS_AT_ONCE }), host)
  const first = counted()
  dials[0]?.answer(first)
  await settle()
  seen(true)
  first.drop('timed out')
  await settle()
  expect(dials.length).toBe(2)
  dials[1]?.refuse(new Error('gone'))
  await settle()
  return dials
}

test('a parked page that is seen at once dials at once', async () => {
  try {
    const dials = await parkedSession()
    // Much sooner than the 5 s in which a dial is fresh.
    await Bun.sleep(20)
    expect(dials.length).toBe(2)
    seen(false)
    await settle()
    expect(dials.length).toBe(3)
    dials[2]?.answer(counted())
    await settle()
    expect(box().badge).toBe('Connected')
  } finally {
    Reflect.deleteProperty(document, 'hidden')
  }
})

test('a parked page stays parked while it is hidden, and dials when the network is back', async () => {
  try {
    const dials = await parkedSession()
    seen(true)
    await Bun.sleep(600)
    expect(dials.length).toBe(2)
    expect(box().badge).toBe('Reconnecting')
    window.dispatchEvent(new Event('online'))
    await settle()
    expect(dials.length).toBe(3)
    // No answer: parked again, and seen it still wakes.
    dials[2]?.refuse(new Error('gone'))
    await Bun.sleep(20)
    expect(dials.length).toBe(3)
    seen(false)
    await settle()
    expect(dials.length).toBe(4)
  } finally {
    Reflect.deleteProperty(document, 'hidden')
  }
})

test('a session that starts here, parked before its first agent, dials when it is seen', async () => {
  using delay = spyOn(client, 'reconnectDelayMs').mockReturnValue(1)
  const { dials, connect } = agent()
  try {
    seen(true)
    root = render(InjectSession({ ticket: '3xYz', invited: true, connect }), host)
    for (let at = 0; at < 4; at += 1) {
      dials[at]?.refuse(new Error('no relay'))
      await Bun.sleep(10)
    }
    expect(delay).toHaveBeenCalledTimes(4)
    expect(dials.length).toBe(4)
    seen(false)
    await settle()
    expect(dials.length).toBe(5)
    dials[4]?.answer(counted())
    await settle()
    expect(box().badge).toBe('Connected')
  } finally {
    Reflect.deleteProperty(document, 'hidden')
  }
})

test('a page that nobody sees does not give up: it tries again once it is seen', async () => {
  const { dials, connect } = agent()
  root = render(InjectSession({ ticket: '3xYz', connect, limits: LIMITS }), host)
  const first = counted()
  dials[0]?.answer(first)
  await settle()
  try {
    seen(true)
    first.drop('timed out')
    await Bun.sleep(250)
    expect(box().badge).toBe('Reconnecting')
    const before = dials.length
    seen(false)
    await settle()
    expect(dials.length).toBe(before + 1)
    dials.at(-1)?.answer(counted())
    await settle()
    expect(box().badge).toBe('Connected')
  } finally {
    Reflect.deleteProperty(document, 'hidden')
  }
})
