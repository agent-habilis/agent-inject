/**
 * The mascot of agent-inject: a large cell with eyes, the agent, and a small
 * one that flows into it, the context. It is the app icon (assets/app-icon)
 * without its tile, and the numbers are those of its layers, on the same
 * square of 1024. Every place of the site takes the shape from here: the hero,
 * the site bar and the favicon.
 */
import { svg } from 'visage-dom'

type Tones = { agent: string; context: string; eyes: string }

/** The icon's light look, for a purple ground. */
const LIGHT: Tones = { agent: '#fff', context: '#e6a8f1', eyes: '#2a0a30' }
/** The icon's dark look, for a dark ground. */
const DARK: Tones = { agent: '#c455d7', context: '#f3c9fb', eyes: '#1c1c1e' }

/** The agent, with the neck that flows into the context. */
const AGENT =
  'M678.7 653.4C699.4 524.1 713 509.4 785.3 466.7A168 168 0 1 0 552.4 241.8C512.3 315.6 498.1 329.7 369.6 354.9A262 262 0 1 0 678.7 653.4Z'
const CONTEXT = { cx: 700, cy: 322, r: 168 }

/** Around the 2 cells, edge to edge. */
const BOX = '158 154 710 720'

/** 2 round eyes around a middle, `apart` from centre to centre. */
const pair = (cx: number, cy: number, r: number, apart: number) =>
  [cx - apart / 2, cx + apart / 2].map((x) => ({ cx: x, cy, r }))

/** As in the app icon. All our icons have eyes of this size. */
const EYES = pair(400, 610, 56, 192)
/** In the site bar, where 32 px show 720 units: 5 px wide, 8 px apart. */
const MARK_EYES = pair(400, 610, 56.25, 180)

const cells = (tones: Tones) => [svg.path({ d: AGENT, fill: tones.agent }), svg.circle({ ...CONTEXT, fill: tones.context })]

const eyes = (tones: Tones, at: typeof EYES) => at.map((eye) => svg.circle({ ...eye, fill: tones.eyes }))

const image = (name: string, tones: Tones, at: typeof EYES) =>
  svg.svg({ class: name, viewBox: BOX, attrs: { 'aria-hidden': 'true', focusable: 'false' } }, ...cells(tones), ...eyes(tones, at))

/** The large mascot of the hero. */
export const mascotLarge = () => image('mascot', LIGHT, EYES)

/** The mark of the site bar: the dark look, which holds on the dark bar. */
export const mascotMark = () => image('brand-mark', DARK, MARK_EYES)

/**
 * The favicon, on a tile. 2 units are 1 pixel at 16 px, and each eye is on
 * whole pixels there, 2 by 2.
 */
export const favicon = () =>
  svg.svg(
    { viewBox: '0 0 32 32', role: 'img', attrs: { 'aria-label': 'agent-inject' } },
    svg.rect({ width: 32, height: 32, rx: 7, fill: 'rgb(136 32 150)' }),
    svg.g({ transform: 'translate(-3.95 -3.99) scale(0.0389)' }, ...cells(LIGHT)),
    ...eyes(LIGHT, pair(11, 20, 2, 6)),
  )
