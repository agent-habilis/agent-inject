/**
 * A button that copies `text` and says so in a toast. A client component: the
 * landing page around it is the server's HTML, and only this hydrates.
 */
import { component } from 'visage-dom'

import { copy } from '../toast/index.tsx'

export const CopyButton = component<{ text: string; label: string }>(function* CopyButton(props) {
  const render = () => (
    <button class="icon-btn" type="button" attrs={{ 'aria-label': props.label }} onclick={() => void copy(props.text)}>
      <span class="i i-copy"></span>
    </button>
  )
  yield this.client(render)
  yield render
})
