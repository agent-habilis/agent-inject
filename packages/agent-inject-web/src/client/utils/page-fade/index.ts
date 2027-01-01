/**
 * A move to another page of the site cross-fades (`@view-transition` in
 * site.css). While it runs, the browser gives every click to the root of the
 * document, and no style changes that. So a click ends the fade, and then goes
 * to the link or button that is under it.
 */

interface Fade {
  skipTransition(): void
  finished: Promise<unknown>
}

/** Until `signal` ends. Where a browser does not tell its fade, a click in that quarter of a second is lost. */
export function passClicksInFade(signal: AbortSignal): void {
  const pass = async (event: MouseEvent) => {
    const fade = (document as Document & { activeViewTransition?: Fade | null }).activeViewTransition
    if (!fade || event.target !== document.documentElement) return
    fade.skipTransition()
    await fade.finished.catch(() => {})
    const under = document.elementFromPoint(event.clientX, event.clientY)?.closest('a, button, summary')
    // The same keys, so a click for a new tab opens one.
    under?.dispatchEvent(new MouseEvent('click', event))
  }
  document.addEventListener('click', (event) => void pass(event), { signal })
}
