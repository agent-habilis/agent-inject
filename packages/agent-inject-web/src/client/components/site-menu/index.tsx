/**
 * The menu of the bar on a narrow screen of the docs, as on agent-gossip.com:
 * the pages of the site, and under a line each the pages of the docs and our
 * links outside. A `<details>`, so it opens with no script; the script closes it
 * on Escape and on a press outside.
 */
import { component } from 'visage-dom'

import { APP_BASE } from '../../utils/ticket/index.ts'
import { DOCS_LINKS, outsideLink } from '../docs-links/index.tsx'

export type DocLink = { href: string; title: string }

export const SiteMenu = component<{ pages: DocLink[]; open: string }>(function* SiteMenu(props) {
  const link = (href: string, title: string, current?: 'page' | 'true') => (
    <a class="pill" href={href} attrs={current ? { 'aria-current': current } : {}}>
      {title}
    </a>
  )
  const render = () => (
    <details class="site-menu">
      <summary class="icon-btn" attrs={{ 'aria-label': 'Menu' }}>
        <span class="i i-menu" attrs={{ 'aria-hidden': 'true' }}></span>
      </summary>
      <div class="site-menu-panel glass">
        {link('/', 'Home')}
        {link('/docs', 'Docs', 'true')}
        {link(`${APP_BASE}/inject`, 'App')}
        <hr class="rule" />
        <span class="eyebrow">Docs</span>
        {props.pages.map(({ href, title }) => link(href, title, href === props.open ? 'page' : undefined))}
        <hr class="rule" />
        <span class="eyebrow">Links</span>
        {DOCS_LINKS.map(outsideLink)}
      </div>
    </details>
  )
  yield this.client(render)
  const close = (event: Event) => {
    const menu = document.querySelector<HTMLDetailsElement>('.site-menu')
    if (!menu?.open) return
    if (event instanceof KeyboardEvent) {
      if (event.key !== 'Escape') return
      menu.querySelector('summary')?.focus()
    } else if (event.target instanceof Node && menu.contains(event.target)) return
    menu.open = false
  }
  document.addEventListener('keydown', close, { signal: this.aborted })
  document.addEventListener('pointerdown', close, { signal: this.aborted })
  yield render
})
