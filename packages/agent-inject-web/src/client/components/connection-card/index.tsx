/**
 * The box of the connection, first in every state of the page: its title, and
 * its state as a badge at the right. A session that starts here has its prompt
 * for the agent in it too. The prompt stays once the agent is there, so nothing
 * under it moves.
 */
import { component } from 'visage-dom'

import { StatusBadge } from '../status-badge/index.tsx'
import { copy } from '../toast/index.tsx'

export type Phase =
  /** Started here, and no agent yet. */
  | { kind: 'waiting' }
  | { kind: 'connecting' }
  | { kind: 'connected'; dataPath: string }
  | { kind: 'reconnecting'; reason: string }
  /** `reason` in plain words; `detail`, the raw error, when there is one. */
  | { kind: 'failed'; reason: string; detail?: string }
  | { kind: 'finishing' }
  | { kind: 'finished'; count: number }

const BADGES: Record<Phase['kind'], { label: string; hue?: string; live?: boolean }> = {
  waiting: { label: 'Waiting', hue: 'yellow', live: true },
  connecting: { label: 'Connecting', hue: 'yellow' },
  connected: { label: 'Connected', hue: 'green' },
  reconnecting: { label: 'Reconnecting', hue: 'orange' },
  failed: { label: 'Not connected', hue: 'red' },
  finishing: { label: 'Finishing' },
  finished: { label: 'Finished', hue: 'green' },
}

/** The tooltip of the badge, for debugging: which path carries the bytes, or why none does. */
function detail(phase: Phase): string | undefined {
  if (phase.kind === 'connected') return `over ${phase.dataPath}`
  if (phase.kind === 'failed') return phase.detail ?? phase.reason
  return phase.kind === 'reconnecting' ? phase.reason : undefined
}

/** The words for the agent. `origin` serves the install steps, for one without the tools. */
export function agentPrompt(code: string, origin: string): string {
  return [
    `I want to send you files with agent-inject. Call its MCP tool start_inject with the code ${code}, then call wait_for_files until its status is "done", and read the files.`,
    `If you do not have these tools, help me install agent-inject first: ${origin}/#install`,
  ].join('\n\n')
}

const AgentPrompt = component<{ code: string }>(function* AgentPrompt(props) {
  yield () => {
    const prompt = agentPrompt(props.code, location.origin)
    return (
      <div class="agent-prompt" data-testid="agent-prompt">
        <div class="quiet">Paste this prompt into your agent. What you add before it connects is sent when it does.</div>
        <div class="agent-prompt-text mono selectable" data-testid="agent-prompt-text">
          {prompt}
        </div>
        <button type="button" class="btn" data-testid="copy-prompt" onclick={() => void copy(prompt)}>
          Copy prompt
        </button>
      </div>
    )
  }
})

export const ConnectionCard = component<{
  /** `null` before the address is read: a guess would blink. */
  phase: Phase | null
  /** The code of a session that starts here: shows its prompt. */
  code?: string
  /** After a failure that leaves files on the page. */
  onReconnect?: () => void
}>(function* ConnectionCard(props) {
  yield () => {
    const { phase, code, onReconnect } = props
    const badge = phase && BADGES[phase.kind]
    return (
      <section class="card connection-card span-12" data-testid="connection" attrs={{ 'aria-labelledby': 'h-connection' }}>
        <div class="row row--between">
          <h2 class="h3" id="h-connection">
            Connection
          </h2>
          {/* The same element in every state: a screen reader hears each change. */}
          <span class="link-state" role="status" data-testid="inject-status" title={(phase && detail(phase)) ?? ''}>
            {badge && (
              <StatusBadge hue={badge.hue} live={badge.live}>
                {badge.label}
              </StatusBadge>
            )}
          </span>
        </div>
        {code !== undefined && <AgentPrompt code={code} />}
        {onReconnect && phase?.kind === 'failed' && <div class="quiet">{phase.reason}</div>}
        {onReconnect && (
          <button type="button" class="btn btn--primary" data-testid="reconnect" onclick={() => onReconnect()}>
            Reconnect
          </button>
        )}
      </section>
    )
  }
})
