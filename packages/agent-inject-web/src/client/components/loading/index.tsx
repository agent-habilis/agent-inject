/**
 * The page while it starts: a spinner and a word in the middle, and no box, as
 * agent-share's. The HTML of the page has it, so it is there at the first paint.
 */
import { component } from 'visage-dom'

/**
 * How long the spinner stays at least, from the moment it is first seen: a
 * shorter one is a flicker. A start that takes longer is not made longer.
 */
export const MIN_LOADING_MS = 1_000

export const Loading = component<{ label: string }>(function* Loading(props) {
  yield () => (
    <div class="row app-loading" role="status" data-testid="loading">
      <span class="spinner" attrs={{ 'aria-hidden': 'true' }}></span>
      <span>{props.label}</span>
    </div>
  )
})
