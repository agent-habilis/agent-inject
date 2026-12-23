/**
 * The Home page, the landing page at `/`: the hero, the install steps, how a
 * session goes, the features and the footer. A server component: the build
 * writes it as HTML, and only its copy buttons and the toast hydrate.
 */
import { component } from 'visage-dom'

import { CopyButton } from '../../components/copy-button/index.tsx'
import { SiteBar } from '../../components/site-bar/index.tsx'
import { SiteFooter } from '../../components/site-footer/index.tsx'
import { ToastView } from '../../components/toast/index.tsx'
import { APP_BASE } from '../../utils/ticket/index.ts'

const STEPS = [
  { label: 'Install the binary', command: 'cargo install --git https://github.com/agent-habilis/agent-inject agent-inject' },
  { label: 'Add it to your agent apps', command: 'agent-inject plug' },
  { label: 'Or receive files yourself', command: 'agent-inject ~/inbox' },
]

const HOW = [
  { icon: 'bot', title: 'Ask', text: 'Tell your agent that you want to send it a photo or a file.' },
  { icon: 'qr-code', title: 'Scan', text: 'The agent shows a link and a QR code. Scan it with your phone.' },
  { icon: 'send', title: 'Send', text: 'Add photos or any other file, or take photos with the camera.' },
  { icon: 'file-check', title: 'Done', text: 'Press Done. The agent gets the path of every file.' },
] as const

const FEATURES = [
  { icon: 'globe', title: 'No app', text: 'The phone opens a web page. Nothing to install, no account to create.' },
  {
    icon: 'network',
    title: 'Peer to peer',
    text: 'The files go over a WebRTC data channel, straight from the phone to the computer. No server keeps a copy.',
  },
  { icon: 'lock', title: 'Encrypted', text: 'Every connection runs over QUIC with TLS 1.3. Only the phone with the link can send.' },
  { icon: 'camera', title: 'Camera', text: 'Take many photos in a row. Each one uploads as soon as you take it.' },
  {
    icon: 'bot',
    title: 'Built for agents',
    text: 'The agent gets a tool to open a session, and the path of every file you send.',
  },
  { icon: 'puzzle', title: 'MCP', text: ['', 'agent-inject mcp', ' works with Claude Code, Codex, Cursor and any other MCP client.'] },
] as const

const hidden = { 'aria-hidden': 'true' }

/** Text with code in it: plain, code, plain, code… */
const Text = component<{ text: string | readonly string[] }>(function* Text(props) {
  yield () => {
    const text = props.text
    if (typeof text === 'string') return text
    return <>{text.map((part, at) => (at % 2 === 1 ? <code>{part}</code> : part))}</>
  }
})

/**
 * The landing page. Its text is in divs, not paragraphs, as agent-tunnel's:
 * Safari offers Reader for a page that reads as an article, and this one is
 * the door to an app.
 */
export const HomePage = component(function* HomePage() {
  yield () => (
    <>
      <SiteBar>
        <span class="sitebar-links row row--tight">
          <a class="pill" href="#overview">
            Overview
          </a>
          <a class="pill" href="#install">
            Install
          </a>
          <a class="pill" href="#how">
            How it works
          </a>
          <a class="pill" href="#features">
            Features
          </a>
        </span>
      </SiteBar>

      <main class="bento" id="main">
        <section class="card span-12 hero" id="overview" attrs={{ 'aria-labelledby': 'h-hero' }}>
          <div class="row row--between row--top">
            <h1 class="poster" id="h-hero">
              agent-
              <br />
              inject
            </h1>
            <span class="i-badge i-badge--lg hero-mark" attrs={hidden}>
              <span class="i i-syringe"></span>
            </span>
          </div>
          <div class="stack hero-body">
            <div class="lead">
              Send photos and files from your phone to your AI agent. No app to install, no account to create. The bytes go
              peer to peer.
            </div>
            <div class="row row--wrap fill-row">
              <a class="btn btn--primary btn--lg" href={`${APP_BASE}/inject`}>
                Get started
              </a>
            </div>
          </div>
        </section>

        <div class="span-12 section-head" id="install">
          <h2 class="h1" id="h-install">
            Install
          </h2>
        </div>
        <section class="card card--spread install span-12" attrs={{ 'aria-labelledby': 'h-install' }}>
          <div>To receive photos and files from a phone, on this computer:</div>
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
            <code>plug</code> sets up Claude Code, Codex, agy, Claude Desktop, pi, Cursor and opencode. Any other MCP client
            works too: its command is <code>agent-inject mcp</code>.
          </div>
        </section>

        <div class="span-12 section-head" id="how">
          <h2 class="h1">How it works</h2>
        </div>
        {HOW.map((step, at) => (
          <section class="card feature span-3">
            <span class="i-badge" dataset={{ hue: 'accent' }} attrs={hidden}>
              <span class={`i i-${step.icon}`}></span>
            </span>
            <div class="stack stack--sm">
              <h3 class="h3">
                <span class="quiet">{at + 1}.</span> {step.title}
              </h3>
              <div class="quiet">
                <Text text={step.text} />
              </div>
            </div>
          </section>
        ))}

        <div class="span-12 section-head" id="features">
          <h2 class="h1">Features</h2>
        </div>
        {FEATURES.map((feature) => (
          <section class="card feature span-4">
            <span class="i-badge" dataset={{ hue: 'accent' }} attrs={hidden}>
              <span class={`i i-${feature.icon}`}></span>
            </span>
            <div class="stack stack--sm">
              <h3 class="h3">{feature.title}</h3>
              <div class="quiet">
                <Text text={feature.text} />
              </div>
            </div>
          </section>
        ))}
      </main>

      <SiteFooter />
      <ToastView />
    </>
  )
})
