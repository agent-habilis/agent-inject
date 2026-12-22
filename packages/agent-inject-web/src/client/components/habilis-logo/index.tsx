/**
 * The agent-habilis logo, drawn here: the square mark of agent-habilis.com
 * (its favicon.svg), a 16 by 16 grid. A grey tile, a white monolith on the
 * left (the cursor), and a figure of single cells. The tile has rounded
 * corners, the cursor slightly rounded ones; the figure keeps its square
 * cells, crisp at any size. The colours are the logo's own.
 */
import { component, svg } from 'visage-dom'

/** The figure, cell by cell: runs of the grid, 1 high. */
const FIGURE =
  'M10 7h2v1h-2zM9 8h4v1h-4zM7 9h7v1h-7zM10 10h2v1h-2zM13 10h1v1h-1zM10 11h2v1h-2zM9 12h1v1h-1zM12 12h1v1h-1zM9 13h1v1h-1zM12 13h1v1h-1z'

/** `size` in pixels; without it, the page's CSS sizes the logo. */
export const HabilisLogo = component<{ size?: number }>(function* HabilisLogo(props) {
  yield () => {
    const size = props.size === undefined ? {} : { width: props.size, height: props.size }
    return svg.svg(
      { class: 'habilis-logo', viewBox: '0 0 16 16', ...size, role: 'img', attrs: { 'aria-label': 'agent-habilis' } },
      svg.rect({ width: 16, height: 16, rx: 3.5, fill: '#414141' }),
      svg.rect({ x: 2, y: 2, width: 4, height: 12, rx: 0.75, fill: '#fefefe' }),
      svg.path({ d: FIGURE, fill: '#b8b8b8', 'shape-rendering': 'crispEdges' }),
    )
  }
})
