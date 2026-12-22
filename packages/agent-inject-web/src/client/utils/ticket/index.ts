/**
 * The session in the page URL: `/app/inject/<ticket>` for one that an agent
 * started, `/app/inject#<code>` for one that started on the page.
 *
 * The ticket is a bearer capability in one path segment. It is bare ASCII
 * Base58, so it survives a URL path verbatim. Only the shape is checked here;
 * the wasm client decodes it for real.
 */

/** Where the phone page is mounted. */
export const APP_BASE = '/app'

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]+$/

/**
 * The code of a session that started on this page, from the address's hash, or
 * `null`. In the hash, which no server sees, and in the address at all so that
 * a reload keeps the session the agent was told of.
 */
export function inviteCode(hash: string): string | null {
  const code = hash.replace(/^#/, '')
  return code === '' ? null : code
}

/** Whether `ticket` could be a ticket at all: non-empty Base58. */
export function looksLikeTicket(ticket: string): boolean {
  return BASE58.test(ticket)
}

/**
 * The ticket segment of a `/app/inject/<segment>` pathname, as it is, or
 * `null` for any other path. A segment that is not Base58 still comes back,
 * so the page can say the link is wrong rather than show how to get one.
 */
export function ticketSegment(pathname: string): string | null {
  const parts = pathname.replace(/\/+$/, '').split('/').filter(Boolean)
  const [base, view, segment, ...rest] = parts
  if (`/${base}` !== APP_BASE || view !== 'inject' || segment === undefined || rest.length > 0) return null
  return segment
}
