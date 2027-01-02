import { expect, test } from 'bun:test'

import { codeUrl, looksLikeTicket, sessionOf, ticketUrl } from './index.ts'

const at = (pathname: string, hash = '') => sessionOf({ pathname, hash })

test('reads the ticket of a link, after the #', () => {
  expect(at('/app/inject', '#ticket=3xYz')).toEqual({ kind: 'ticket', ticket: '3xYz' })
  expect(at('/app/inject/', '#ticket=3xYz')).toEqual({ kind: 'ticket', ticket: '3xYz' })
})

test('reads the ticket of an old link, in the path', () => {
  expect(at('/app/inject/3xYz')).toEqual({ kind: 'ticket', ticket: '3xYz', inPath: true })
  expect(at('/app/inject/3xYz/')).toEqual({ kind: 'ticket', ticket: '3xYz', inPath: true })
})

test('reads the code of a session that started on the page', () => {
  expect(at('/app/inject', '#3xYz')).toEqual({ kind: 'code', code: '3xYz' })
})

test('keeps a ticket that is not Base58, for the page to refuse', () => {
  expect(at('/app/inject', '#ticket=')).toEqual({ kind: 'ticket', ticket: '' })
  expect(at('/app/inject', '#ticket=not-base58!')).toEqual({ kind: 'ticket', ticket: 'not-base58!' })
  expect(at('/app/inject/not-base58!')).toEqual({ kind: 'ticket', ticket: 'not-base58!', inPath: true })
})

test('no session: a new one starts', () => {
  for (const path of ['/app', '/app/inject', '/app/files/3xYz', '/app/inject/3xYz/extra', '/x/inject/3xYz']) {
    expect(at(path)).toBeNull()
    expect(at(path, '#')).toBeNull()
  }
})

test('a ticket is never a code, nor a code a ticket: = is not Base58', () => {
  expect(looksLikeTicket('ticket=3xYz')).toBe(false)
})

test('the address of a ticket keeps the options in the query, and the ticket out of it', () => {
  const url = new URL(ticketUrl('3xYz', { pathname: '/app/inject/3xYz', search: '?transport=relay' }), 'https://a.example')
  expect(url.pathname + url.search).toBe('/app/inject?transport=relay')
  expect(sessionOf(url)).toEqual({ kind: 'ticket', ticket: '3xYz' })
})

test('Base58 excludes 0, O, I and l', () => {
  expect(looksLikeTicket('abc123')).toBe(true)
  for (const bad of ['', '0abc', 'Oabc', 'Iabc', 'labc', 'ab c', 'ab%20']) {
    expect(looksLikeTicket(bad)).toBe(false)
  }
})

// agent-tunnel shows a shared server below a path of its own, and finds the
// site of a click by the address of the page.
for (const base of ['', '/share/_site/Kq3zXv9a/f1']) {
  test(`the address keeps what is before /app: "${base}"`, () => {
    for (const path of ['/app', '/app/', '/app/inject', '/app/inject/', '/app/inject/3xYz', '/app/files/3xYz']) {
      const from = { pathname: base + path, search: '?transport=relay' }
      expect(codeUrl('3xYz', from)).toBe(`${base}/app/inject?transport=relay#3xYz`)
      expect(ticketUrl('3xYz', from)).toBe(`${base}/app/inject?transport=relay#ticket=3xYz`)
    }
    expect(at(`${base}/app`)).toBeNull()
    expect(at(`${base}/app/inject`, '#3xYz')).toEqual({ kind: 'code', code: '3xYz' })
    expect(at(`${base}/app/inject`, '#ticket=3xYz')).toEqual({ kind: 'ticket', ticket: '3xYz' })
    expect(at(`${base}/app/inject/3xYz`)).toEqual({ kind: 'ticket', ticket: '3xYz', inPath: true })
    expect(at(`${base}/app/inject/3xYz/extra`)).toBeNull()
  })
}
