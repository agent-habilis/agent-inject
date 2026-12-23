/**
 * A state as visage's badge: a dot and a word, in a hue, or grey with none.
 * The dot takes the badge's hue (`--hue`), so the hue is set once.
 */
import { component, type Child } from 'visage-dom'

export const StatusBadge = component<{ hue?: string; children?: Child | Child[] }>(function* StatusBadge(props) {
  yield () => (
    <span class="badge self-start" dataset={props.hue ? { hue: props.hue } : {}}>
      <span class="dot"></span>
      {props.children}
    </span>
  )
})
