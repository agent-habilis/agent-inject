/**
 * The page that sends photos and files into one session. The session starts
 * at either end:
 *
 * - the agent's: its link, `/app/inject#ticket=<ticket>`, opened on a phone;
 * - here: `/app/inject` makes a code, keeps it in the hash, and shows the
 *   prompt that gives it to an agent. The page waits for that agent.
 *
 * Files can be added before the connection is up; the queue holds them. When
 * the connection drops, the page redials with backoff and puts anything that
 * failed back in line.
 */
import { loadWasm } from 'agent-inject-wasm'
import { component, signal, untrack, type Child } from 'visage-dom'

import { AddButtons } from '../../components/add-buttons/index.tsx'
import { AgentPrompt } from '../../components/agent-prompt/index.tsx'
import { CameraSheet } from '../../components/camera/index.tsx'
import { SiteBar } from '../../components/site-bar/index.tsx'
import { SiteFooter } from '../../components/site-footer/index.tsx'
import { StatusBadge } from '../../components/status-badge/index.tsx'
import { ToastView } from '../../components/toast/index.tsx'
import { UploadList } from '../../components/upload-list/index.tsx'
import {
  type Connection,
  connect,
  createInvite,
  parseOverrides,
  reconnectDelayMs,
} from '../../utils/client/index.ts'
import { APP_BASE, looksLikeTicket, sessionOf, ticketUrl } from '../../utils/ticket/index.ts'
import { type Item, UploadQueue, isIdle } from '../../utils/upload-queue/index.ts'

/** Dials in a row that may fail before the page gives up and asks. */
const MAX_FAILED_DIALS = 4

type Phase =
  /** Started here, and no agent yet. */
  | { kind: 'waiting' }
  | { kind: 'connecting' }
  | { kind: 'connected'; dataPath: string }
  | { kind: 'reconnecting'; reason: string }
  | { kind: 'failed'; reason: string }
  | { kind: 'finishing' }
  | { kind: 'finished'; count: number }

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
        <h1 class="h2">{props.title}</h1>
        <div class="quiet">{props.text}</div>
        {props.action ?? null}
      </section>
    )
  },
)

/** What failed, and the raw error, which is exactly what gets pasted into a report. */
const Failure = component<{ testId: string; title: string; reason: string; action?: Child }>(function* Failure(props) {
  yield () => (
    <section class="error-card span-12" data-testid={props.testId}>
      <span class="i-badge" attrs={hidden}>
        <span class="i i-alert"></span>
      </span>
      <h1 class="h2">{props.title}</h1>
      <div class="mono quiet selectable reason">{props.reason}</div>
      {props.action ?? null}
    </section>
  )
})

/**
 * Before the address is read: the bar and the title. The server writes this. No
 * state yet: a session starts Connecting or Waiting, and a guess would blink.
 */
const Starting = component(function* Starting() {
  yield () => (
    <>
      <SiteBar />
      <main class="bento" id="main">
        <PageHead phase={null} />
      </main>
    </>
  )
})

/** The link's state, as a badge beside the page's title. */
const LinkState = component<{ phase: Phase; onReconnect?: () => void }>(function* LinkState(props) {
  yield () => {
    const phase = props.phase
    switch (phase.kind) {
      case 'waiting':
        return (
          <span class="link-state" data-testid="inject-status">
            <StatusBadge hue="yellow">Waiting</StatusBadge>
          </span>
        )
      case 'connecting':
        return (
          <span class="link-state" data-testid="inject-status">
            <StatusBadge hue="yellow">Connecting</StatusBadge>
          </span>
        )
      case 'connected':
        // Which path carries the bytes is a debugging detail, so it is a tooltip.
        return (
          <span class="link-state" data-testid="inject-status" title={`over ${phase.dataPath}`}>
            <StatusBadge hue="green">Connected</StatusBadge>
          </span>
        )
      case 'reconnecting':
        return (
          <span class="link-state" data-testid="inject-status" title={phase.reason}>
            <StatusBadge hue="orange">Reconnecting</StatusBadge>
          </span>
        )
      case 'finishing':
        return (
          <span class="link-state" data-testid="inject-status">
            <StatusBadge>Finishing</StatusBadge>
          </span>
        )
      case 'failed':
        return (
          <button type="button" class="btn btn--sm" onclick={() => props.onReconnect?.()}>
            Reconnect
          </button>
        )
      case 'finished':
        return null
    }
  }
})

/** The page's title, outside the cards as agent-tunnel's dashboard has it, and the link's state. */
const PageHead = component<{ phase: Phase | null; onReconnect?: () => void }>(function* PageHead(props) {
  yield () => (
    <div class="span-12 section-head page-head row row--between">
      <h1 class="h1">Inject into agent context</h1>
      {/* With no state yet, its room: on a phone the title wraps around it. */}
      {props.phase ? <LinkState phase={props.phase} onReconnect={props.onReconnect} /> : <span class="link-state"></span>}
    </div>
  )
})

export interface InjectSessionProps {
  /** The ticket, or the code when `invited`. */
  ticket: string
  /** Started on this page: show the prompt, and wait for the agent. */
  invited?: boolean
  connect: (ticket: string) => Promise<Connection>
}

/** One session: the ticket's connection, the queue, and the page around them. */
export const InjectSession = component<InjectSessionProps>(function* InjectSession(props) {
  const ctx = this
  const ticket = props.ticket
  const dial = props.connect
  const invited = props.invited ?? false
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

  async function run(): Promise<void> {
    let failures = 0
    while (!ctx.aborted.aborted) {
      let opened: Connection
      try {
        opened = await dial(ticket)
      } catch (error) {
        if (ctx.aborted.aborted) return
        failures += 1
        if (failures >= MAX_FAILED_DIALS) {
          phase.value = { kind: 'failed', reason: message(error) }
          return
        }
        phase.value = { kind: 'reconnecting', reason: message(error) }
        await sleep(reconnectDelayMs(failures - 1), ctx.aborted)
        continue
      }
      if (ctx.aborted.aborted) {
        void opened.close()
        return
      }
      failures = 0
      connection = opened
      phase.value = { kind: 'connected', dataPath: opened.dataPath }
      queue.retryFailed()
      queue.setUploader(opened)
      const reason = await opened.closed()
      queue.setUploader(null)
      connection = null
      // After Done the receiver closes the connection on purpose.
      if (ctx.aborted.aborted || isOver()) return
      phase.value = { kind: 'reconnecting', reason }
    }
  }

  function isOver(): boolean {
    const kind = untrack(() => phase.value).kind
    return kind === 'finishing' || kind === 'finished'
  }

  async function finish(): Promise<void> {
    const current = connection
    if (!current) return
    phase.value = { kind: 'finishing' }
    try {
      phase.value = { kind: 'finished', count: await current.finish() }
    } catch (error) {
      phase.value = { kind: 'failed', reason: message(error) }
    }
  }

  function start(): void {
    phase.value = first
    void run()
  }

  if (looksLikeTicket(ticket)) void run()
  ctx.aborted.addEventListener('abort', () => {
    void connection?.close()
  })

  function add(files: readonly File[]): void {
    queue.add(files.map((file) => ({ name: file.name, blob: file })))
  }

  yield () => {
    const current = phase.value
    if (current.kind === 'finished') {
      return (
        <>
          <SiteBar />
          <main class="bento" id="main">
            <Notice
              testId="inject-finished"
              icon="check"
              hue="green"
              title="Finished"
              text={`${current.count === 1 ? '1 file' : `${current.count} files`} sent. You can close this page.`}
            />
          </main>
        </>
      )
    }
    if (current.kind === 'failed' && items.value.length === 0) {
      return (
        <>
          <SiteBar />
          <main class="bento" id="main">
            <Failure
              testId="inject-failed"
              title="Could not reach agent-inject"
              reason={current.reason}
              action={
                looksLikeTicket(ticket) ? (
                  <button type="button" class="btn" onclick={() => start()}>
                    Try again
                  </button>
                ) : null
              }
            />
          </main>
        </>
      )
    }
    // Done means "I sent what I meant to", so it waits for a file to land.
    const canFinish =
      current.kind === 'connected' && isIdle(items.value) && items.value.some((item) => item.status === 'saved')
    return (
      <>
        <SiteBar />
        <main class="bento" id="main" data-testid="inject-page">
          <PageHead phase={current} onReconnect={start} />
          {invited && <AgentPrompt code={ticket} />}
          <AddButtons
            onFiles={add}
            onCamera={() => {
              cameraOpen.value = true
            }}
          />
          <UploadList items={items.value} onRetry={(id) => queue.retry(id)} />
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
        </main>
      </>
    )
  }
})

type Route =
  | { kind: 'starting' }
  | { kind: 'bad'; title: string; error: string }
  | { kind: 'session'; ticket: string; invited: boolean }

/** The session the address names, or a new one, its code put in the address. */
async function openRoute(): Promise<Route> {
  // Start the wasm fetch and compile now: it is the largest download on the
  // connect path, and the promise memo makes the later real call free.
  loadWasm().catch(() => {})
  const session = sessionOf(location)
  // The ticket of an old link leaves the path, whatever comes next: from here on
  // a reload, or a copy of the address, shows it to no server.
  if (session?.kind === 'ticket' && session.inPath) {
    history.replaceState(null, '', ticketUrl(session.ticket, location.search))
  }
  const overrides = parseOverrides()
  // A mistake in the link, not a network problem, so it fails at once instead
  // of spending the redial budget.
  if ('error' in overrides) return { kind: 'bad', title: 'This link has a bad option', error: overrides.error }
  if (session?.kind === 'ticket') return { kind: 'session', ticket: session.ticket, invited: false }
  if (session?.kind === 'code') return { kind: 'session', ticket: session.code, invited: true }
  try {
    const code = await createInvite()
    history.replaceState(null, '', `${APP_BASE}/inject${location.search}#${code}`)
    return { kind: 'session', ticket: code, invited: true }
  } catch (error) {
    return { kind: 'bad', title: 'Could not start', error: message(error) }
  }
}

/**
 * The page: a client component. The server writes the bar and the title,
 * the same for every session; in the browser, the address names the
 * session, and it takes over.
 */
export const InjectPage = component(function* InjectPage() {
  const route = signal<Route>({ kind: 'starting' })
  const screen = () => {
    const now = route.value
    switch (now.kind) {
      case 'starting':
        return <Starting />
      case 'bad':
        return (
          <>
            <SiteBar />
            <main class="bento" id="main">
              <Failure testId="inject-failed" title={now.title} reason={now.error} />
            </main>
          </>
        )
      case 'session':
        return <InjectSession key={now.ticket} ticket={now.ticket} invited={now.invited} connect={connect} />
    }
  }
  // The footer last, on every state: site.css keeps it at the bottom.
  const render = () => (
    <>
      {screen()}
      <SiteFooter />
      <ToastView />
    </>
  )
  yield this.client(render)
  let opens = 0
  const open = async () => {
    const turn = ++opens
    const opened = await openRoute()
    // A newer address may have opened in the meantime.
    if (!this.aborted.aborted && turn === opens) route.value = opened
  }
  // Another link in the same tab changes only the hash, and loads no page.
  // replaceState does not fire this.
  window.addEventListener('hashchange', () => void open(), { signal: this.aborted })
  void open()
  yield render
})
