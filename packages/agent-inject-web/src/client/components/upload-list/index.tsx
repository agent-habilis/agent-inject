/**
 * The files of the session, as visage's list in a card: one row per file, its
 * kind, its name, its size and where it is. An upload shows its progress, a
 * saved file a check, and a failed one why, with Retry.
 * With no file yet, visage's empty state, as agent-tunnel's lists. It stays,
 * unseen, in the same cell as the rows, so the first file does not shrink the
 * card. A longer list grows it, up to 5 rows, and then scrolls inside.
 */
import { component } from 'visage-dom'

import type { Item } from '../../utils/upload-queue/index.ts'
import { FileName } from '../file-name/index.tsx'

export function humanBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return unit === 0 ? `${bytes} B` : `${value.toFixed(1)} ${units[unit]}`
}

const IMAGE = /\.(avif|bmp|gif|heic|heif|jpe?g|png|tiff?|webp)$/i
const hidden = { 'aria-hidden': 'true' }

/** The line under the name: the size, and the state in words. */
function detail(item: Item): string {
  const size = humanBytes(item.size)
  switch (item.status) {
    case 'queued':
      return `${size} · queued`
    case 'uploading':
      return `${humanBytes(item.sent)} of ${size}`
    case 'saved':
      return item.savedAs && item.savedAs !== item.name ? `${size} · saved as ${item.savedAs}` : `${size} · saved`
    case 'failed':
      return size
  }
}

const Row = component<{ item: Item; onRetry: (id: number) => void }>(function* Row(props) {
  yield () => {
    const item = props.item
    const fraction = item.size === 0 ? 0 : item.sent / item.size
    return (
      <li class="item upload-row" data-testid="upload-row" data-status={item.status}>
        <span class="i-badge" dataset={item.status === 'saved' ? { hue: 'green' } : {}} attrs={hidden}>
          <span class={`i i-${item.status === 'saved' ? 'check' : IMAGE.test(item.name) ? 'image' : 'file'}`}></span>
        </span>
        <span class="grow stack stack--tight">
          <FileName value={item.name} />
          {item.status === 'failed' ? (
            <span class="label upload-error selectable" title={item.error}>{item.error ?? 'failed'}</span>
          ) : (
            <span class="label quiet">{detail(item)}</span>
          )}
          {item.status === 'uploading' && (
            <span
              class="upload-progress"
              role="progressbar"
              attrs={{ 'aria-label': `uploading ${item.name}`, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(fraction * 100)) }}
            >
              <span style={{ width: `${fraction * 100}%` }}></span>
            </span>
          )}
        </span>
        {item.status === 'failed' && (
          <button type="button" class="btn btn--sm" onclick={() => props.onRetry(item.id)}>
            Retry
          </button>
        )}
      </li>
    )
  }
})

export const UploadList = component<{ items: readonly Item[]; onRetry: (id: number) => void }>(function* UploadList(props) {
  yield () => {
    const items = props.items
    return (
      <section class="card span-12 upload-card" data-testid="upload-list" attrs={{ 'aria-labelledby': 'h-files' }}>
        <div class="stack">
          <h2 class="h3" id="h-files">
            Uploads
          </h2>
          <div class="list-frame">
            <div class="empty" dataset={{ ghost: String(items.length > 0) }} attrs={items.length > 0 ? hidden : {}}>
              <span class="i-badge" attrs={hidden}>
                <span class="i i-file"></span>
              </span>
              <h3 class="h3">Nothing sent yet</h3>
              <p>Each file you add goes at once, and shows here.</p>
            </div>
            {items.length > 0 && (
              <ul class="list">
                {items.map((item) => (
                  <Row key={item.id} item={item} onRetry={props.onRetry} />
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    )
  }
})
