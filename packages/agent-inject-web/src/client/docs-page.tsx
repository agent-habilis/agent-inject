/**
 * The docs at `/docs`. The build writes each page as HTML; in the browser, only
 * its client components run: the menu, the copy buttons and the toast.
 */
import { renderToString } from 'visage-dom/server'

import { type DocPage, DocsPage } from './pages/docs/index.tsx'

export function docsHtml(pages: readonly DocPage[], at: number): string {
  return renderToString(<DocsPage pages={pages} at={at} />)
}
