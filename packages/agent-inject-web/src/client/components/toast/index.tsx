/**
 * The toast: visage's toast, at the bottom centre, as agent-tunnel's. 1
 * element, 1 motion: it rises from below the screen and sinks back, fading as
 * it moves (home.css). A copy says Copied, or that it could not, for 2.5 s.
 */
import { component, flushSync, signal, untrack } from 'visage-dom'

import { passClicksInFade } from '../../utils/page-fade/index.ts'

type Content = { ok: boolean; title: string }

const content = signal<Content | null>(null)
const shown = signal(false)
let hideTimer: ReturnType<typeof setTimeout> | undefined

/**
 * Show `next`. Out of sight, the content goes in hidden, its style is taken,
 * and then it is shown, so the rise is the transition's; in sight, it changes
 * in place.
 */
export function toast(ok: boolean, title: string): void {
  clearTimeout(hideTimer)
  content.value = { ok, title }
  if (!untrack(() => shown.value)) {
    flushSync()
    document.querySelector('.toast-host')?.getBoundingClientRect()
    shown.value = true
  }
  hideTimer = setTimeout(() => {
    shown.value = false
  }, 2500)
}

/** Copy `text`, and say so: Copied, or that the copy failed. */
export async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    toast(true, 'Copied')
  } catch {
    toast(false, 'Could not copy')
  }
}

/** The host and its toast. The host is a live region: a screen reader reads the toast out. */
export const ToastView = component(function* ToastView() {
  this.aborted.addEventListener('abort', () => clearTimeout(hideTimer))
  const render = () => {
    const now = content.value
    return (
      <div class="toast-host" role="status" attrs={{ 'aria-live': 'polite' }} dataset={{ shown: String(shown.value) }}>
        {now && (
          <div class="toast" dataset={{ ok: String(now.ok) }}>
            <span class={`i ${now.ok ? 'i-check' : 'i-alert'}`} attrs={{ 'aria-hidden': 'true' }}></span>
            <span title={now.title}>{now.title}</span>
          </div>
        )}
      </div>
    )
  }
  yield this.client(render)
  // Here as this is the one component that runs on every page.
  passClicksInFade(this.aborted)
  yield render
})
