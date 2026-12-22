/**
 * How a session that starts in the browser reaches an agent: a prompt to paste
 * into it, with the session's code. The card stays, at its size, once the agent
 * is there, so nothing under it moves.
 */
import { component } from 'visage-dom'

import { copy } from '../toast/index.tsx'

/** The words for the agent. `origin` serves the install steps, for one without the tools. */
export function agentPrompt(code: string, origin: string): string {
  return [
    `I want to send you files with agent-inject. Call its MCP tool start_inject with the code ${code}, then call wait_for_files until its status is "done", and read the files.`,
    `If you do not have these tools, help me install agent-inject first: ${origin}/#install`,
  ].join('\n\n')
}

const hidden = { 'aria-hidden': 'true' }

export const AgentPrompt = component<{ code: string }>(function* AgentPrompt(props) {
  yield () => {
    const prompt = agentPrompt(props.code, location.origin)
    return (
      <section class="card agent-prompt span-12" data-testid="agent-prompt" attrs={{ 'aria-label': 'Connect your agent' }}>
        <div class="row">
          <span class="i-badge" dataset={{ hue: 'accent' }} attrs={hidden}>
            <span class="i i-bot"></span>
          </span>
          <div class="stack stack--tight grow">
            <h2 class="h3">Connect your agent</h2>
            <div class="quiet">Paste this prompt into your agent. What you add before it connects is sent when it does.</div>
          </div>
        </div>
        <div class="agent-prompt-text mono selectable" data-testid="agent-prompt-text">
          {prompt}
        </div>
        <button type="button" class="btn btn--primary" data-testid="copy-prompt" onclick={() => void copy(prompt)}>
          Copy prompt
        </button>
      </section>
    )
  }
})
