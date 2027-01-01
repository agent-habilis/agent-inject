import { afterEach, beforeEach, expect, test } from 'bun:test'
import { flushSync, render } from 'visage-dom'
import type { Root } from 'visage-dom'

import type { Connection } from '../../utils/client/index.ts'
import { InjectPage, InjectSession } from './index.tsx'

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
  const pulses = () => host.querySelectorAll('[data-testid="inject-status"] .dot--live').length
  expect(pulses()).toBe(1)
  expect(text('agent-prompt-text')).toContain('start_inject with the code 3xYz')

  // Files added before the agent is there go when it is.
  pick(['a.txt'])
  await settle()
  const agent = fakeConnection()
  arrive(agent)
  await settle()
  expect(status()).toBe('Connected')
  expect(pulses()).toBe(0)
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

/** The page opened at `address`, up to the point where the session shows. */
async function open(address: string): Promise<void> {
  happyDOM.setURL(`http://localhost${address}`)
  root = render(InjectPage({}), host)
  await settle()
}

test('a link opens the session of its ticket, and asks for no agent', async () => {
  await open('/app/inject#ticket=3xYz')
  expect(host.querySelector('[data-testid="inject-page"]')).not.toBeNull()
  expect(host.querySelector('[data-testid="agent-prompt"]')).toBeNull()
  expect(location.pathname + location.hash).toBe('/app/inject#ticket=3xYz')
})

test('an old link opens too, and its ticket leaves the path', async () => {
  await open('/app/inject/3xYz?transport=relay')
  expect(host.querySelector('[data-testid="inject-page"]')).not.toBeNull()
  expect(host.querySelector('[data-testid="agent-prompt"]')).toBeNull()
  expect(location.pathname + location.search + location.hash).toBe('/app/inject?transport=relay#ticket=3xYz')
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

test('another link in the same tab opens its session, though only the hash changes', async () => {
  await open('/app/inject#3xYz')
  expect(host.querySelector('[data-testid="agent-prompt"]')).not.toBeNull()
  happyDOM.setURL('http://localhost/app/inject#ticket=4abc')
  window.dispatchEvent(new Event('hashchange'))
  await settle()
  expect(host.querySelector('[data-testid="inject-page"]')).not.toBeNull()
  expect(host.querySelector('[data-testid="agent-prompt"]')).toBeNull()
})
