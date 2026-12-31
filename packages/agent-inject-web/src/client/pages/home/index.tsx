/**
 * The Home page, the landing page at `/`: the hero, the install steps, how a
 * session goes, the features and the footer. A server component: the build
 * writes it as HTML, and only its copy buttons and the toast hydrate.
 */
import { component } from 'visage-dom'

import { CopyButton } from '../../components/copy-button/index.tsx'
import { mascotLarge } from '../../components/mascot/index.ts'
import { SiteBar } from '../../components/site-bar/index.tsx'
import { SiteFooter } from '../../components/site-footer/index.tsx'
import { ToastView } from '../../components/toast/index.tsx'
import { APP_BASE } from '../../utils/ticket/index.ts'

const STEPS = [
  { label: 'Install the binary', command: 'cargo install --git https://github.com/agent-habilis/agent-inject agent-inject' },
  { label: 'Add the MCP server to your agent', command: 'claude mcp add --scope user agent-inject -- agent-inject mcp' },
  { label: 'Or receive files yourself', command: 'agent-inject ~/inbox' },
]

const HOW = [
  { title: 'Ask', text: 'Tell your agent to expect a photo or a file.' },
  { title: 'Scan', text: 'The agent shows a QR code. Scan it.' },
  { title: 'Send', text: 'Add photos or files, or use the camera.' },
  { title: 'Done', text: 'Press Done. The agent gets every path.' },
] as const

/**
 * 4 cards in a row, then 2 wide ones that fill a row of their own. A text
 * takes 2 lines at most, also where the 4 are narrowest: 47 characters there.
 */
const FEATURES = [
  { icon: 'globe', title: 'No app', text: 'It is a web page. No install, no account.' },
  { icon: 'network', title: 'Peer to peer', text: 'From phone to computer. No server keeps a copy.' },
  { icon: 'lock', title: 'Encrypted', text: 'QUIC with TLS 1.3. Sending needs the link.' },
  { icon: 'camera', title: 'Camera', text: 'Photos in a row. Each one uploads right away.' },
  { icon: 'bot', title: 'Built for agents', text: 'Your agent opens a session and gets the path of each file.' },
  { icon: 'puzzle', title: 'MCP', text: 'Claude Code, Codex, Cursor, and any other MCP client.' },
] as const

const hidden = { 'aria-hidden': 'true' }
/** Safari reads a list with no markers as plain text, unless it has its role. */
const LIST = { role: 'list' }

/** The brand, what it is for, and the 2 ways on. */
const hero = () => (
  <section class="card span-12 hero" id="overview" attrs={{ 'aria-labelledby': 'h-hero' }}>
    <div class="hero-text">
      <h1 class="poster" id="h-hero">
        agent-
        <br />
        inject
      </h1>
      <div class="lead">
        Send photos and files from your phone to your AI agent. No app to install, no account to create. The bytes go peer to
        peer.
      </div>
      <div class="row row--wrap fill-row">
        <a class="btn btn--dark btn--lg" href={`${APP_BASE}/inject`}>
          Get started
          <span class="i i-arrow-right" attrs={hidden}></span>
        </a>
        <a class="btn btn--lg" href="https://github.com/agent-habilis/agent-inject" target="_blank" rel="noopener noreferrer">
          GitHub
          <span class="i i-arrow" attrs={hidden}></span>
        </a>
      </div>
    </div>
    <div class="hero-mascot">{mascotLarge()}</div>
  </section>
)

/**
 * The landing page: the hero, then the site bar, which sticks to the top once
 * the hero is gone, then a box for each section. Its text is in divs, not
 * paragraphs, as agent-tunnel's: Safari offers Reader for a page that reads as
 * an article, and this one is the door to an app.
 */
export const HomePage = component(function* HomePage() {
  yield () => (
    <>
      <div class="bento landing">{hero()}</div>
      {/* Not inside main: it sticks for as long as its parent, down to the footer. */}
      <SiteBar page="home" />
      <main class="bento landing" id="main" attrs={{ tabindex: '-1' }}>
        <section class="card install span-12" id="install" attrs={{ 'aria-labelledby': 'h-install' }}>
          <div class="section-title">
            <h2 class="h2" id="h-install">
              Install
            </h2>
            <div class="quiet">To receive photos and files from a phone, on this computer.</div>
          </div>
          <ol class="steps numbered">
            {STEPS.map((step) => (
              <li>
                <span>{step.label}</span>
                <span class="field field--block">
                  <span class="mono">{step.command}</span>
                  <CopyButton text={step.command} label="Copy the command" />
                </span>
              </li>
            ))}
          </ol>
          <div class="quiet">
            Any MCP client works: its command is <code>agent-inject mcp</code>.
          </div>
        </section>

        <section class="card how span-12" id="how" attrs={{ 'aria-labelledby': 'h-how' }}>
          <div class="section-title">
            <h2 class="h2" id="h-how">
              How it works
            </h2>
            <div class="quiet">From the phone in your hand to the agent, in 4 steps.</div>
          </div>
          <ol class="connected-steps" attrs={LIST}>
            {HOW.map((step) => (
              <li>
                <h3 class="h3">{step.title}</h3>
                <div class="quiet">{step.text}</div>
              </li>
            ))}
          </ol>
        </section>

        <section class="card card--flush features span-12" id="features" attrs={{ 'aria-labelledby': 'h-features' }}>
          <h2 class="h2 box-head" id="h-features">
            Features
          </h2>
          <ul class="bento" attrs={LIST}>
            {FEATURES.map((feature, at) => (
              <li class={`card card--raised feature ${at < 4 ? 'span-3' : 'span-6'} md-3`}>
                <span class="i-badge" dataset={{ hue: 'accent' }} attrs={hidden}>
                  <span class={`i i-${feature.icon}`}></span>
                </span>
                <div class="stack stack--sm">
                  <h3 class="h3">{feature.title}</h3>
                  <div class="quiet">{feature.text}</div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <SiteFooter />
      <ToastView />
    </>
  )
})
