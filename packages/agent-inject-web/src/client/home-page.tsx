/**
 * The landing page at `/`. The build writes all of it as HTML; in the browser,
 * only its client components run: the copy buttons and the toast.
 */
import { renderToString } from 'visage-dom/server'

import { HomePage } from './pages/home/index.tsx'

export function homeHtml(): string {
  return renderToString(<HomePage />)
}
