# visage design system, vendored

`system.css` is visage's design system: static CSS, no build, no web fonts.
Copied from agent-tunnel's `web/vendor/visage/system.css` at 3c45d73, which
copied it from visage (`packages/visage-components/ideas/spikes/opus/system.css`).
Edit upstream first, then copy.

The view library itself, visage-dom and visage-router, is not vendored: it is
the `visage` git dependency in `../package.json`, pinned to the commit
agent-tunnel uses.
