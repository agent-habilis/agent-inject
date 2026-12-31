/**
 * A page of the docs: the pages at the left, the article, and its sections at
 * the right, as on agent-gossip.com. A server component: the build writes it as
 * HTML, and only the menu, the copy buttons and the toast hydrate.
 */
import { component } from 'visage-dom'

import { CopyButton } from '../../components/copy-button/index.tsx'
import { DOCS_LINKS, outsideLink } from '../../components/docs-links/index.tsx'
import { SiteBar } from '../../components/site-bar/index.tsx'
import { SiteFooter } from '../../components/site-footer/index.tsx'
import { SiteMenu } from '../../components/site-menu/index.tsx'
import { ToastView } from '../../components/toast/index.tsx'

export type Heading = { id: string; title: string }

/** A piece of an article. The HTML is from the Markdown files of this repo. */
export type Block =
  | { kind: 'html'; html: string }
  | { kind: 'code'; text: string }
  | { kind: 'steps'; steps: Block[][] }

export type DocPage = { href: string; title: string; description: string; headings: Heading[]; content: Block[] }

const hidden = { 'aria-hidden': 'true' }
/** Safari reads a list with no markers as plain text, unless it has its role. */
const LIST = { role: 'list' }

const piece = (block: Block) => {
  switch (block.kind) {
    case 'html':
      return <div class="prose-part" innerHTML={block.html}></div>
    case 'code':
      return (
        <div class="code-block">
          <pre>
            <code>{block.text}</code>
          </pre>
          <CopyButton text={block.text} label="Copy the code" />
        </div>
      )
    case 'steps':
      return (
        <ol class="connected-steps" attrs={LIST}>
          {block.steps.map((step) => (
            <li>{step.map(piece)}</li>
          ))}
        </ol>
      )
  }
}

export const DocsPage = component<{ pages: readonly DocPage[]; at: number }>(function* DocsPage(props) {
  yield () => {
    const { pages, at } = props
    const page = pages[at]!
    const previous = pages[at - 1]
    const next = pages[at + 1]
    const links = pages.map(({ href, title }) => ({ href, title }))
    return (
      <>
        <SiteBar page="docs" docsHref={page.href} menu={<SiteMenu pages={links} open={page.href} />} />
        <div class="docs">
          <nav class="docs-side sidebar" attrs={{ 'aria-labelledby': 'h-docs' }}>
            <h2 class="eyebrow" id="h-docs">
              Docs
            </h2>
            <ul attrs={LIST}>
              {links.map(({ href, title }) => (
                <li>
                  <a class="pill" href={href} attrs={href === page.href ? { 'aria-current': 'page' } : {}}>
                    {title}
                  </a>
                </li>
              ))}
            </ul>
            <h2 class="eyebrow" id="h-links">
              Links
            </h2>
            <ul attrs={{ ...LIST, 'aria-labelledby': 'h-links' }}>
              {DOCS_LINKS.map((link) => (
                <li>{outsideLink(link)}</li>
              ))}
            </ul>
          </nav>

          <main class="article" id="main" attrs={{ tabindex: '-1' }}>
            <article>{page.content.map(piece)}</article>
            <nav class="pager" attrs={{ 'aria-label': 'Pages' }}>
              {previous ? (
                <a class="btn btn--lg" href={previous.href}>
                  <span class="i i-arrow-left" attrs={hidden}></span>
                  {previous.title}
                </a>
              ) : (
                <span></span>
              )}
              {next && (
                <a class="btn btn--primary btn--lg" href={next.href}>
                  {next.title}
                  <span class="i i-arrow-right" attrs={hidden}></span>
                </a>
              )}
            </nav>
          </main>

          <nav class="toc" attrs={{ 'aria-labelledby': 'h-toc' }}>
            <h2 class="eyebrow" id="h-toc">
              On this page
            </h2>
            <ul attrs={LIST}>
              {page.headings.map(({ id, title }) => (
                <li>
                  <a href={`#${id}`}>{title}</a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <SiteFooter />
        <ToastView />
      </>
    )
  }
})
