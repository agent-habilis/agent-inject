import { expect, test } from 'bun:test'

import { inviteCode, looksLikeTicket, ticketSegment } from './index.ts'

test('reads the ticket out of an inject path', () => {
  expect(ticketSegment('/app/inject/3xYz')).toBe('3xYz')
  expect(ticketSegment('/app/inject/3xYz/')).toBe('3xYz')
})

test('keeps a segment that is not Base58, for the page to refuse', () => {
  expect(ticketSegment('/app/inject/not-base58!')).toBe('not-base58!')
})

test('rejects anything that is not one inject route', () => {
  for (const path of ['/', '/app', '/app/inject', '/app/files/3xYz', '/app/inject/3xYz/extra', '/x/inject/3xYz']) {
    expect(ticketSegment(path)).toBeNull()
  }
})

test('Base58 excludes 0, O, I and l', () => {
  expect(looksLikeTicket('abc123')).toBe(true)
  for (const bad of ['', '0abc', 'Oabc', 'Iabc', 'labc', 'ab c', 'ab%20']) {
    expect(looksLikeTicket(bad)).toBe(false)
  }
})

test('reads the code of a session that started on the page', () => {
  expect(inviteCode('#3xYz')).toBe('3xYz')
  expect(inviteCode('')).toBeNull()
  expect(inviteCode('#')).toBeNull()
})
