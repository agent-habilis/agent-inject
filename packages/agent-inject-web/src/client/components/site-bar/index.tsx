/**
 * The site bar: visage's glass capsule at the top, as agent-tunnel's. The
 * brand on the left, GitHub on the right, and between them `children`: the
 * landing page's section links.
 */
import { component, type Child } from 'visage-dom'

export const SiteBar = component<{ children?: Child | Child[] }>(function* SiteBar(props) {
  yield () => (
    <header class="sitebar">
      <nav class="sitebar-box" attrs={{ 'aria-label': 'Main' }}>
        <a class="sitebar-name" href="/" data-testid="inject-brand">
          <span class="i-badge brand-badge" attrs={{ 'aria-hidden': 'true' }}>
            <span class="i i-syringe"></span>
          </span>
          agent-inject
        </a>
        {props.children}
        <a class="btn" href="https://github.com/agent-habilis/agent-inject">
          GitHub
        </a>
      </nav>
    </header>
  )
})
