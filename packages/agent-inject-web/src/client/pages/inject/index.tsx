/**
 * The page that sends photos and files into one session. The session starts
 * at either end:
 *
 * - the agent's: its link, `/app/inject#ticket=<ticket>`, opened on a phone;
 * - here: `/app/inject` makes a code, keeps it in the hash, and shows the
 *   prompt that gives it to an agent. The page waits for that agent.
 *
 * Files can be added before the connection is up; the queue holds them. When
 * the connection drops, the page redials with backoff for a limited time and
 * puts anything that failed back in line. Then it says that the agent is gone,
 * and the user can reconnect.
 */
import { loadWasm } from 'agent-inject-wasm'
import { component, flushSync, signal, untrack, type Child } from 'visage-dom'

import { AddButtons } from '../../components/add-buttons/index.tsx'
import { CameraSheet } from '../../components/camera/index.tsx'
import { ConnectionCard, type Phase } from '../../components/connection-card/index.tsx'
import { Loading, MIN_LOADING_MS } from '../../components/loading/index.tsx'
import { SiteBar } from '../../components/site-bar/index.tsx'
import { ToastView } from '../../components/toast/index.tsx'
import { UploadList } from '../../components/upload-list/index.tsx'
import {
  type Connection,
  connect,
  createInvite,
  parseOverrides,
  reconnectDelayMs,
} from '../../utils/client/index.ts'
import { arrivalSteps } from '../../utils/arrival/index.ts'
import { codeUrl, looksLikeTicket, sessionOf, ticketUrl } from '../../utils/ticket/index.ts'
import { type Item, UploadQueue, isIdle } from '../../utils/upload-queue/index.ts'

/** Dials in a row that may fail, with no connection yet, before the page gives up and asks. */
const MAX_FAILED_DIALS = 4

export interface Limits {
  /** One dial. */
  dialMs: number
  /** All dials, from the loss of the connection to giving up. */
  giveUpMs: number
}

/**
 * QUIC takes 30 s to find a path dead. So a dial gets 40 s: where WebRTC is
 * blocked, its 30 s and then the relay. All of them get 75 s, which is 2 dials,
 * and comes after the 30 to 35 s in which the loss itself is found.
 */
const LIMITS: Limits = { dialMs: 40_000, giveUpMs: 75_000 }

/**
 * To make a code, which needs the wasm. Past it the page says so, and still
 * opens the session if the code comes after all.
 */
const START_LIMIT_MS = 60_000

/** A dial this young is not started again because the page is seen or online again. */
const FRESH_MS = 5_000

const MAYBE = 'Its session may have ended, or one of the two devices is offline.'

const hidden = { 'aria-hidden': 'true' }

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        resolve()
      },
      { once: true },
    )
  })
}

/** Rejects when `signal` ends. */
function ended(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    const end = () => reject(new Error('no answer in time'))
    if (signal.aborted) end()
    else signal.addEventListener('abort', end, { once: true })
  })
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** A state with nothing to do on this page: a symbol, a title and a line. */
const Notice = component<{ testId: string; icon: string; hue?: string; title: string; text: Child; action?: Child }>(
  function* Notice(props) {
    yield () => (
      <section class="card span-12 empty notice" data-testid={props.testId}>
        <span class="i-badge" dataset={props.hue ? { hue: props.hue } : {}} attrs={hidden}>
          <span class={`i i-${props.icon}`}></span>
        </span>
        <h2 class="h2">{props.title}</h2>
        <div class="quiet">{props.text}</div>
        {props.action ?? null}
      </section>
    )
  },
)

/** What failed, and the raw error, which is exactly what gets pasted into a report. */
const Failure = component<{ testId: string; title: string; text?: string; reason: string; action?: Child }>(function* Failure(props) {
  yield () => (
    <section class="error-card span-12" data-testid={props.testId}>
      <span class="i-badge" attrs={hidden}>
        <span class="i i-alert"></span>
      </span>
      <h2 class="h2">{props.title}</h2>
      {props.text && <div>{props.text}</div>}
      <div class="mono quiet selectable reason">{props.reason}</div>
      {props.action ?? null}
    </section>
  )
})

/**
 * What every state of the page is in: the bar, and the title, which only a
 * screen reader needs. It stays the same from the first paint on, so the focus
 * is not lost when the spinner gives way to the boxes.
 */
export const Screen = component<{ children?: Child | Child[] }>(function* Screen(props) {
  yield () => (
    <>
      <SiteBar page="app" />
      <main class="bento" id="main">
        <h1 class="visually-hidden">Send files</h1>
        {props.children}
      </main>
    </>
  )
})

export interface InjectSessionProps {
  /** The ticket, or the code when `invited`. */
  ticket: string
  /** Started on this page: show the prompt, and wait for the agent. */
  invited?: boolean
  /** `signal` ends the dial. */
  connect: (ticket: string, signal: AbortSignal) => Promise<Connection>
  /** Shorter in tests. */
  limits?: Limits
  /** The spinner is still there: the session starts, and shows nothing yet. */
  unseen?: boolean
}

/** One session: the ticket's connection, the queue, and the boxes of the page. */
export const InjectSession = component<InjectSessionProps>(function* InjectSession(props) {
  const ctx = this
  const ticket = props.ticket
  const dial = props.connect
  const invited = props.invited ?? false
  const limits = props.limits ?? LIMITS
  const first: Phase = { kind: invited ? 'waiting' : 'connecting' }
  const phase = signal<Phase>(
    looksLikeTicket(ticket) ? first : { kind: 'failed', reason: 'This is not an agent-inject link.' },
  )
  const items = signal<readonly Item[]>([])
  const cameraOpen = signal(false)
  const queue = new UploadQueue({
    concurrency: 2,
    onChange: (next) => {
      items.value = next
    },
  })
  let connection: Connection | null = null
  /** An agent was there: from now on its silence means that it is gone. */
  let met = !invited
  /** The one run of dials that counts. Ended, it changes nothing any more. */
  let turn: AbortController | null = null
  /** When the dials end, and the wait or the dial of now, to cut it short. */
  let deadline = Infinity
  let step: { since: number; cut: AbortController } | null = null
  /** Ends the wait of a parked turn, see {@link parked}. `null`: none is parked. */
  let wake: (() => void) | null = null

  /** One dial, with its limit. One that answers after its end is closed. */
  async function dialOnce(cut: AbortController, ms: number): Promise<Connection> {
    const timer = ms === Infinity ? undefined : setTimeout(() => cut.abort(), ms)
    const dialled = dial(ticket, cut.signal)
    dialled.then(
      (late) => {
        if (cut.signal.aborted) void late.close()
      },
      () => {},
    )
    try {
      return await Promise.race([dialled, ended(cut.signal)])
    } finally {
      clearTimeout(timer)
    }
  }

  /** A part of a turn that can be cut short: by the turn's end, or by {@link again}. */
  async function inStep<T>(signal: AbortSignal, part: (cut: AbortController) => Promise<T>): Promise<T> {
    const cut = new AbortController()
    const end = () => cut.abort()
    signal.addEventListener('abort', end, { once: true })
    step = { since: Date.now(), cut }
    try {
      return await part(cut)
    } finally {
      signal.removeEventListener('abort', end)
      if (step?.cut === cut) step = null
    }
  }

  /**
   * No dial is left, and nobody sees the page: a phone in a pocket, whose
   * network sleeps. Waits with no time limit, for {@link again} or the turn's end.
   */
  async function parked(signal: AbortSignal): Promise<void> {
    await new Promise<void>((resolve) => {
      wake = resolve
      signal.addEventListener('abort', () => resolve(), { once: true })
    })
    wake = null
  }

  async function run(): Promise<void> {
    turn?.abort()
    turn = new AbortController()
    const { signal } = turn
    let failures = 0
    let held = false
    deadline = met ? Date.now() + limits.giveUpMs : Infinity
    while (!signal.aborted) {
      let opened: Connection
      const until = deadline
      try {
        const ms = met ? Math.min(limits.dialMs, deadline - Date.now()) : Infinity
        opened = await inStep(signal, (cut) => dialOnce(cut, ms))
      } catch (error) {
        if (signal.aborted) return
        // Seen or online again: a new time, and a dial at once.
        if (deadline !== until) {
          failures = 0
          continue
        }
        failures += 1
        const delay = reconnectDelayMs(failures - 1)
        if (Date.now() + delay >= deadline || (!held && failures >= MAX_FAILED_DIALS)) {
          if (document.hidden) {
            await parked(signal)
            if (signal.aborted) return
            failures = 0
            if (met) deadline = Date.now() + limits.giveUpMs
            continue
          }
          fail(`Your agent does not answer. ${MAYBE}`, message(error))
          return
        }
        phase.value = { kind: 'reconnecting', reason: message(error) }
        await inStep(signal, (cut) => sleep(delay, cut.signal))
        continue
      }
      failures = 0
      held = true
      met = true
      connection = opened
      phase.value = { kind: 'connected', dataPath: opened.dataPath }
      queue.retryFailed()
      queue.setUploader(opened)
      const reason = await opened.closed()
      if (signal.aborted) return
      queue.setUploader(null)
      // After Done the receiver closes the connection on purpose. `finish` says how it went.
      if (isOver()) return
      connection = null
      void opened.close()
      phase.value = { kind: 'reconnecting', reason }
      deadline = Date.now() + limits.giveUpMs
    }
  }

  function isOver(): boolean {
    const kind = untrack(() => phase.value).kind
    return kind === 'finishing' || kind === 'finished'
  }

  /** The end of a turn: nothing of it is left open, and the user decides. */
  function fail(reason: string, detail: string): void {
    turn?.abort()
    queue.setUploader(null)
    void connection?.close()
    connection = null
    queue.holdBack()
    phase.value = { kind: 'failed', reason, detail }
  }

  async function finish(): Promise<void> {
    const current = connection
    if (!current) return
    phase.value = { kind: 'finishing' }
    try {
      phase.value = { kind: 'finished', count: await current.finish() }
    } catch (error) {
      if (!ctx.aborted.aborted) fail(`Your agent did not confirm Done. The files marked as saved did arrive. ${MAYBE}`, message(error))
    }
  }

  function start(): void {
    phase.value = met ? { kind: 'connecting' } : first
    void run()
  }

  /**
   * The page is seen again, or the network is back: what was dialled before may
   * be dead, so the time starts again, with a new dial. Either one ends a park.
   */
  function again(event: Event): void {
    if (wake) {
      if (event.type === 'online' || !document.hidden) wake()
      return
    }
    if (document.hidden || deadline === Infinity || !step) return
    deadline = Date.now() + limits.giveUpMs
    if (Date.now() - step.since >= Math.min(FRESH_MS, limits.dialMs / 2)) step.cut.abort()
  }

  if (looksLikeTicket(ticket)) void run()
  document.addEventListener('visibilitychange', again, { signal: ctx.aborted })
  window.addEventListener('online', again, { signal: ctx.aborted })
  ctx.aborted.addEventListener('abort', () => {
    turn?.abort()
    void connection?.close()
  })

  const failed = () => untrack(() => phase.value).kind === 'failed'

  function add(files: readonly File[]): void {
    queue.add(files.map((file) => ({ name: file.name, blob: file })))
    if (failed()) queue.holdBack()
  }

  /** With no connection, a retry of a file is a retry of that first. */
  function retry(id: number): void {
    queue.retry(id)
    if (failed()) start()
  }

  yield () => {
    const current = phase.value
    if (props.unseen) return null
    if (current.kind === 'finished') {
      return (
        <>
          <ConnectionCard phase={current} />
          <Notice
            testId="inject-finished"
            icon="check"
            hue="green"
            title="Finished"
            text={`${current.count === 1 ? '1 file' : `${current.count} files`} sent. You can close this page.`}
          />
        </>
      )
    }
    if (current.kind === 'failed' && items.value.length === 0) {
      return (
        <>
          <ConnectionCard phase={current} />
          <Failure
            testId="inject-failed"
            title="Could not reach agent-inject"
            text={current.detail === undefined ? undefined : current.reason}
            reason={current.detail ?? current.reason}
            action={
              looksLikeTicket(ticket) ? (
                <button type="button" class="btn btn--primary" onclick={() => start()}>
                  Try again
                </button>
              ) : null
            }
          />
        </>
      )
    }
    // Done means "I sent what I meant to", so it waits for a file to land.
    const canFinish =
      current.kind === 'connected' && isIdle(items.value) && items.value.some((item) => item.status === 'saved')
    return (
      <>
        <ConnectionCard
          phase={current}
          code={invited ? ticket : undefined}
          onReconnect={current.kind === 'failed' ? start : undefined}
        />
        <AddButtons
          onFiles={add}
          onCamera={() => {
            cameraOpen.value = true
          }}
        />
        <UploadList items={items.value} onRetry={retry} />
        <button
          type="button"
          class={`span-12 btn btn--lg btn--block${canFinish ? ' btn--primary' : ''}`}
          data-testid="done"
          disabled={!canFinish}
          onclick={() => void finish()}
        >
          Done
        </button>
        {/* Over the page, not in it: no card moves for the camera. */}
        {cameraOpen.value && (
          <CameraSheet
            onShot={(file: File) => add([file])}
            onClose={() => {
              cameraOpen.value = false
            }}
          />
        )}
      </>
    )
  }
})

type Route =
  | { kind: 'starting' }
  | { kind: 'bad'; title: string; error: string }
  | { kind: 'session'; ticket: string; invited: boolean }

/**
 * The session the address names, or a new one, its code put in the address. A
 * code takes a moment to make: once `isCurrent` says no, the address is that of
 * another session, and stays.
 */
async function openRoute(isCurrent: () => boolean): Promise<Route> {
  // Start the wasm fetch and compile now: it is the largest download on the
  // connect path, and the promise memo makes the later real call free.
  loadWasm().catch(() => {})
  const session = sessionOf(location)
  // The ticket of an old link leaves the path, whatever comes next: from here on
  // a reload, or a copy of the address, shows it to no server.
  if (session?.kind === 'ticket' && session.inPath) {
    history.replaceState(null, '', ticketUrl(session.ticket, location))
  }
  const overrides = parseOverrides()
  // A mistake in the link, not a network problem, so it fails at once instead
  // of spending the redial budget.
  if ('error' in overrides) return { kind: 'bad', title: 'This link has a bad option', error: overrides.error }
  if (session?.kind === 'ticket') return { kind: 'session', ticket: session.ticket, invited: false }
  if (session?.kind === 'code') return { kind: 'session', ticket: session.code, invited: true }
  try {
    const code = await createInvite()
    if (isCurrent()) history.replaceState(null, '', codeUrl(code, location))
    return { kind: 'session', ticket: code, invited: true }
  } catch (error) {
    return { kind: 'bad', title: 'Could not start', error: message(error) }
  }
}

/** When the page, with its spinner, was first painted. `undefined`: not yet, as in a tab behind another. */
function firstPaint(): number | undefined {
  return performance.getEntriesByName('first-contentful-paint')[0]?.startTime
}

/**
 * Resolves when the spinner has had its time, see {@link MIN_LOADING_MS}. The
 * script can run before the first paint, so it looks again at the end.
 */
async function spinnerSeen(signal: AbortSignal): Promise<void> {
  const ran = performance.now()
  while (!signal.aborted) {
    const left = (firstPaint() ?? ran) + MIN_LOADING_MS - performance.now()
    if (left <= 0) return
    await sleep(left, signal)
  }
}

/**
 * Gives `element` the mark that starts its animation in app.css, and takes it
 * away at the end. Resolves then: at once with Reduce Motion, in a tab that
 * nobody sees, or where a browser cannot say when the end is.
 */
async function animated(element: HTMLElement, mark: 'leave' | 'arrive'): Promise<void> {
  if (document.hidden) return
  element.dataset[mark] = ''
  const running = element.getAnimations?.() ?? []
  await Promise.allSettled(running.map((animation) => animation.finished))
  delete element.dataset[mark]
}

/** The boxes of the page. */
const BOXES = '#main > :not(.visually-hidden, .bento), #main > .bento > *'

/** The boxes that are there now come one after the other, in a mixed order. All of them can be used at once. */
function arrive(): void {
  const boxes = document.querySelectorAll<HTMLElement>(BOXES)
  const steps = arrivalSteps(boxes.length, Math.random)
  for (const [at, box] of boxes.entries()) {
    box.style.setProperty('--arrive-at', String(steps[at]))
    void animated(box, 'arrive').then(() => box.style.removeProperty('--arrive-at'))
  }
}

/**
 * The page: a client component. The server writes the bar and a spinner, the
 * same for every session; in the browser, the address names the session. Its
 * boxes take their places all at once, when the session is known and the spinner
 * has had its time. The session does not wait for that: it connects behind the
 * spinner.
 */
export const InjectPage = component(function* InjectPage() {
  const route = signal<Route>({ kind: 'starting' })
  const shown = signal(false)
  const boxes = (loading: boolean) => {
    const now = route.value
    switch (now.kind) {
      case 'starting':
        return null
      case 'bad':
        return loading ? null : (
          <>
            <ConnectionCard phase={{ kind: 'failed', reason: now.error }} />
            <Failure testId="inject-failed" title={now.title} reason={now.error} />
          </>
        )
      case 'session':
        return <InjectSession key={now.ticket} ticket={now.ticket} invited={now.invited} connect={connect} unseen={loading} />
    }
  }
  const render = () => {
    const loading = !shown.value
    return (
      <>
        <Screen>
          {loading && <Loading label="starting…" />}
          {boxes(loading)}
        </Screen>
        <ToastView />
      </>
    )
  }
  yield this.client(render)
  /** The spinner has had its time. */
  let seen = false
  let leaving = false
  /** Once for a page: the spinner goes, and the boxes come. */
  const reveal = async () => {
    if (!seen || leaving || untrack(() => route.value).kind === 'starting') return
    leaving = true
    const spinner = document.querySelector<HTMLElement>('.app-loading')
    if (spinner) await animated(spinner, 'leave')
    if (this.aborted.aborted) return
    shown.value = true
    // The boxes are there now, and not painted yet: no frame shows them before they fade in.
    flushSync()
    arrive()
  }
  let opens = 0
  const open = async () => {
    const turn = ++opens
    // A newer address may open in the meantime.
    const isCurrent = () => !this.aborted.aborted && turn === opens
    const late = setTimeout(() => {
      if (!isCurrent()) return
      route.value = { kind: 'bad', title: 'Could not start', error: 'agent-inject did not load in time' }
      void reveal()
    }, START_LIMIT_MS)
    this.aborted.addEventListener('abort', () => clearTimeout(late), { once: true })
    const opened = await openRoute(isCurrent)
    clearTimeout(late)
    if (!isCurrent()) return
    route.value = opened
    void reveal()
  }
  // Another link in the same tab changes only the hash, and loads no page.
  // replaceState does not fire this.
  window.addEventListener('hashchange', () => void open(), { signal: this.aborted })
  void open()
  void spinnerSeen(this.aborted).then(() => {
    seen = true
    void reveal()
  })
  yield render
})
