# visage design system, vendored

`system.css` is visage's design system: static CSS, no build, no web fonts.
Copied from agent-tunnel's `web/vendor/visage/system.css` at 3c45d73, which
copied it from visage (`packages/visage-components/ideas/spikes/opus/system.css`).
Edit upstream first, then copy.

`site-footer.css` is the look of the footer that all our sites share: the rules
between the 2 footer marks of visage's `system.css`, at the commit in the file.
The build adds it to the end of `system.css`. It goes when that file is updated.

The view library itself, visage-dom and visage-router, and the footer component,
`visage/site-footer`, are not vendored: they are the `visage` git dependency in
`../package.json`, pinned to the commit agent-tunnel uses.
