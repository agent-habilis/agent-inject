/**
 * The pages of the docs, beside the article on a wide window: a plain list.
 * It works with no script. The script only scrolls the list, not the window, to
 * the open page, where the window is too low for the whole list.
 */
import { component } from 'visage-dom'

import type { DocLink } from '../site-menu/index.tsx'

/** Safari reads a list with no markers as plain text, unless it has its role. */
const LIST = { role: 'list' }

export const DocsMenu = component<{ pages: DocLink[]; open: string }>(function* DocsMenu(props) {
  const render = () => (
    <nav class="sidebar" attrs={{ 'aria-label': 'Docs' }}>
      <ul attrs={LIST}>
        {props.pages.map(({ href, title }) => (
          <li>
            <a class="pill" href={href} attrs={href === props.open ? { 'aria-current': 'page' } : {}}>
              {title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
  yield this.client(render)
  const list = document.querySelector<HTMLElement>('.sidebar')
  const link = list?.querySelector<HTMLElement>('[aria-current]')
  if (list && link) list.scrollTop = link.offsetTop - (list.clientHeight - link.offsetHeight) / 2
  yield render
})
