/**
 * The session in the page URL: `/app/inject#ticket=<ticket>` for one that an
 * agent started, `/app/inject#<code>` for one that started on the page.
 *
 * Both are bearer capabilities, so they are in the hash, which a browser sends
 * to no server, in a request or in a Referer. Both are bare ASCII Base58, which
 * has no `=`, so a ticket and a code are never taken for each other. Only the
 * shape is checked here; the wasm client decodes it for real.
 *
 * A link of an older agent-inject has its ticket in the path,
 * `/app/inject/<ticket>`. It still opens, and the page then moves the ticket to
 * the hash.
 *
 * The site can be below a path of its own, as through `agent-tunnel port`, which
 * finds the site of a click by the address of the page. So an address that the
 * page writes keeps what it has before `/app`.
 */

/** Where the phone page is mounted. */
export const APP_BASE = '/app'

/** What `pathname` has before {@link APP_BASE}: nothing for a site at the root. */
function siteBase(pathname: string): string {
  return /^(.*?)\/app(?:\/|$)/.exec(pathname)?.[1] ?? ''
}

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]+$/

/** Whether `ticket` could be a ticket at all: non-empty Base58. */
export function looksLikeTicket(ticket: string): boolean {
  return BASE58.test(ticket)
}

const TICKET = '#ticket='

export type Session =
  /** `inPath`: from an old link. */
  | { kind: 'ticket'; ticket: string; inPath?: true }
  /** In the address so that a reload keeps the session the agent was told of. */
  | { kind: 'code'; code: string }

/**
 * The session that an address names, or `null` for none. A ticket that is not
 * Base58 still comes back, so the page can say the link is wrong rather than
 * start a session of its own.
 */
export function sessionOf({ pathname, hash }: { pathname: string; hash: string }): Session | null {
  const [base, view, segment, ...rest] = pathname.slice(siteBase(pathname).length).split('/').filter(Boolean)
  if (`/${base}` !== APP_BASE || view !== 'inject' || rest.length > 0) return null
  if (segment !== undefined) return { kind: 'ticket', ticket: segment, inPath: true }
  if (hash.startsWith(TICKET)) return { kind: 'ticket', ticket: hash.slice(TICKET.length) }
  const code = hash.replace(/^#/, '')
  return code === '' ? null : { kind: 'code', code }
}

/** The page that the new address is for: its site and the options of its query stay. */
type From = { pathname: string; search: string }

function sessionUrl({ pathname, search }: From, hash: string): string {
  return `${siteBase(pathname)}${APP_BASE}/inject${search}${hash}`
}

/** The address of the session of a ticket, on the site of the page at `from`. */
export function ticketUrl(ticket: string, from: From): string {
  return sessionUrl(from, TICKET + ticket)
}

/** The address of a session that started on the page at `from`. */
export function codeUrl(code: string, from: From): string {
  return sessionUrl(from, `#${code}`)
}
