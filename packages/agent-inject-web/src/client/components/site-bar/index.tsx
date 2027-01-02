/**
 * The site bar: visage's glass capsule, with the brand and the 3 parts of
 * the site. They fit beside the brand on a phone; the docs, which have pages of
 * their own, give a `menu` that takes their place there (docs.css).
 */
import { type Child, component } from 'visage-dom'

import { APP_BASE } from '../../utils/ticket/index.ts'
import { mascotMark } from '../mascot/index.ts'

export const SiteBar = component<{ page: 'home' | 'docs' | 'app'; docsHref?: string; menu?: Child }>(function* SiteBar(props) {
  /**
   * A link to a page. The open one has no address: the App page keeps its
   * session in its own, and a link to a plain one would end that session.
   */
  const pill = (name: string, href: string, open: boolean) =>
    open ? (
      <a class="pill" attrs={{ 'aria-current': 'page' }}>
        {name}
      </a>
    ) : (
      <a class="pill" href={href}>
        {name}
      </a>
    )
  yield () => (
    <header class="sitebar">
      <nav class="sitebar-box" attrs={{ 'aria-label': 'Main' }}>
        <a class="sitebar-name" href="/" data-testid="inject-brand">
          {mascotMark()}
          agent-inject
        </a>
        {pill('Home', '/', props.page === 'home')}
        {props.docsHref && props.docsHref !== '/docs' ? (
          <a class="pill" href="/docs" attrs={{ 'aria-current': 'true' }}>
            Docs
          </a>
        ) : (
          pill('Docs', '/docs', props.page === 'docs')
        )}
        {pill('App', `${APP_BASE}/inject`, props.page === 'app')}
        {props.menu ?? null}
      </nav>
    </header>
  )
})
