/**
 * The last group of the docs menus, "Links": our places outside this site. Each
 * opens in a new tab, and an arrow at the end of its row says so. In the side
 * list and in the menu of a narrow screen.
 */
export const DOCS_LINKS = [
  { href: 'https://github.com/agent-habilis/agent-inject', title: 'GitHub' },
  { href: 'https://discord.gg/Y88YJwEeuZ', title: 'Discord' },
] as const

export const outsideLink = ({ href, title }: (typeof DOCS_LINKS)[number]) => (
  <a class="pill" href={href} target="_blank" rel="noopener noreferrer">
    {title}
    <span class="i i-arrow" attrs={{ 'aria-hidden': 'true' }}></span>
  </a>
)
