import { beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'

GlobalRegistrator.register()

/**
 * happy-dom starts on `about:blank`, where `pushState` and `replaceState` are
 * rejected and `location.pathname` is not a path, because there is no origin.
 * The page reads its ticket from the address, so the tests need a real one.
 *
 * Per test, not once per process, because the whole run shares one document:
 * a test that moves to `/app/inject#ticket=<ticket>` would otherwise leak its address
 * into every file after it. `replaceState` cannot undo a change of origin, so
 * the reset is `setURL`.
 */
declare const happyDOM: { setURL(url: string): void }

happyDOM.setURL('http://localhost/')
beforeEach(() => {
  happyDOM.setURL('http://localhost/')
})
