import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { GlobalRegistrator } from '@happy-dom/global-registrator'

import { createFetch } from '../../../../scripts/serve.ts'

let out: string
beforeAll(async () => {
  out = await mkdtemp(path.join(tmpdir(), 'agent-inject-serve-'))
  const files = { 'index.html': 'home', 'app/index.html': 'app', 'docs/index.html': 'docs', 'docs/how-it-works/index.html': 'how' }
  await Promise.all(Object.entries(files).map(([name, body]) => Bun.write(path.join(out, name), body)))
})
afterAll(() => rm(out, { recursive: true, force: true }))

test('each address gets its page', async () => {
  // A server: Bun's own Response, which reads a file, and not happy-dom's. Only
  // in here: scripts/test-setup.ts needs happy-dom before each test.
  await GlobalRegistrator.unregister()
  try {
    const fetch = createFetch(pathToFileURL(`${out}/`))
    const get = async (pathname: string) => {
      const response = await fetch(new Request(`http://localhost${pathname}`))
      return response.ok ? await response.text() : response.status
    }
    expect(await get('/')).toBe('home')
    expect(await get('/docs')).toBe('docs')
    expect(await get('/docs/')).toBe('docs')
    expect(await get('/docs/how-it-works')).toBe('how')
    expect(await get('/docs/how-it-works/')).toBe('how')
    expect(await get('/docs/nope')).toBe(404)
    expect(await get('/docs/how-it-works/more')).toBe(404)
    expect(await get('/app/inject')).toBe('app')
    expect(await get('/app/inject/abc')).toBe('app')
  } finally {
    GlobalRegistrator.register({ url: 'http://localhost/' })
  }
})
