/**
 * The phone page under `/app`. The build writes it as HTML in the state every
 * session starts in; in the browser, the page is one client component that
 * reads the ticket from the address and takes over.
 */
import { renderToString } from 'visage-dom/server'

import { InjectPage } from './pages/inject/index.tsx'

export function appHtml(): string {
  return renderToString(<InjectPage />)
}
