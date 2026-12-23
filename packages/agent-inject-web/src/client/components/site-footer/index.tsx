/**
 * The agent-habilis footer: its logo and name, linking to agent-habilis.com,
 * and its sibling projects. Any page of ours puts it last; `class` places it
 * in that page's layout.
 */
import { component } from 'visage-dom'

import { HabilisLogo } from '../habilis-logo/index.tsx'

const SIBLINGS = [
  ['agent-gossip', 'https://agent-gossip.com'],
  ['agent-graph', 'https://github.com/agent-habilis/agent-graph'],
  ['agent-tunnel', 'https://github.com/agent-habilis/agent-tunnel'],
  ['agent-share', 'https://github.com/agent-habilis/agent-share'],
] as const

export const SiteFooter = component<{ class?: string }>(function* SiteFooter(props) {
  yield () => (
    <footer class={`card row row--wrap row--between site-footer${props.class ? ` ${props.class}` : ''}`}>
      <a class="row habilis-link" href="https://agent-habilis.com" target="_blank" rel="noopener noreferrer">
        <HabilisLogo />
        <span class="stack stack--tight">
          <span class="strong">agent-habilis</span>
          <span class="label quiet">primitives for agents</span>
        </span>
      </a>
      <nav class="foot-links" attrs={{ 'aria-label': 'agent-habilis' }}>
        {SIBLINGS.map(([name, href]) => (
          <a class="btn btn--sm" href={href} target="_blank" rel="noopener noreferrer">
            {name}
          </a>
        ))}
      </nav>
    </footer>
  )
})
