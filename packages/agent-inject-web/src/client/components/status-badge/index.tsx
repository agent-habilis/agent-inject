/**
 * A state as visage's badge: a dot and a word, in a hue, or grey with none.
 * The dot takes the badge's hue (`--hue`), so the hue is set once. `live`: the
 * dot blinks, for a state that waits for somebody.
 */
import { component, type Child } from 'visage-dom'

export const StatusBadge = component<{ hue?: string; live?: boolean; children?: Child | Child[] }>(function* StatusBadge(props) {
  yield () => (
    <span class="badge self-start" dataset={props.hue ? { hue: props.hue } : {}}>
      <span class={props.live ? 'dot dot--live' : 'dot'}></span>
      {props.children}
    </span>
  )
})
