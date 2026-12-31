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
  const files = {
    'dist/index.html': 'home',
    'dist/app/index.html': 'app',
    'dist/docs/index.html': 'docs',
    'dist/docs/how-it-works/index.html': 'how',
    'dist/app.js': 'script',
    'dist/wasm/a.bin': 'wasm',
    // Beside dist: no path may reach it.
    'secret.txt': 'secret',
  }
  await Promise.all(Object.entries(files).map(([name, body]) => Bun.write(path.join(out, name), body)))
})
afterAll(() => rm(out, { recursive: true, force: true }))

test('each address gets its page', async () => {
  // A server: Bun's own Response, which reads a file, and not happy-dom's. Only
  // in here: scripts/test-setup.ts needs happy-dom before each test.
  await GlobalRegistrator.unregister()
  try {
    const fetch = createFetch(pathToFileURL(`${out}/dist/`))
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

test('a path that names no file is a 404, and none leaves dist', async () => {
  // A server: Bun's own Response, which reads a file, and not happy-dom's. Only
  // in here: scripts/test-setup.ts needs happy-dom before each test.
  await GlobalRegistrator.unregister()
  try {
    const fetch = createFetch(pathToFileURL(`${out}/dist/`))
    const get = async (pathname: string) => {
      try {
        const response = await fetch(new Request(`http://localhost${pathname}`))
        return response.ok ? await response.text() : response.status
      } catch (error) {
        return `threw ${error}`
      }
    }
    const answers = async (paths: string[]) => Object.fromEntries(await Promise.all(paths.map(async (p) => [p, await get(p)])))
    const all = (paths: string[], answer: unknown) => Object.fromEntries(paths.map((p) => [p, answer]))

    const bad = ['', '/wasm', '/app', '/app/inject', '/docs'].flatMap((below) =>
      ['%ff', '%00', 'a%2fb', 'a%2Fb', 'a%5cb', '%', '%zz'].map((name) => `${below}/${name}`),
    )
    expect(await answers(bad)).toEqual(all(bad, 404))

    const escapes = [
      '/../secret.txt',
      '/%2e%2e/secret.txt',
      '/..%2fsecret.txt',
      '/..%5csecret.txt',
      '/x%2f..%2f..%2fsecret.txt',
      '/wasm/..%2f..%2fsecret.txt',
      '/docs/..%2f..%2fsecret.txt',
      '/%252e%252e%252fsecret.txt',
      '/app/%2e%2e/%2e%2e/secret.txt',
      '/app.js%00',
    ]
    expect(await answers(escapes)).toEqual(all(escapes, 404))

    expect(await get('/')).toBe('home')
    expect(await get('/app.js')).toBe('script')
    expect(await get('/wasm/a.bin')).toBe('wasm')
    // An escape of a plain character is a good path: the page tells what is wrong with the link.
    expect(await get('/app/inject/abc%20')).toBe('app')
  } finally {
    GlobalRegistrator.register({ url: 'http://localhost/' })
  }
})
