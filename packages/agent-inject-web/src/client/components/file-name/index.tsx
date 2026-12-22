/** A file name that keeps its extension: when it is too long, the stem gives way. */
import { component } from 'visage-dom'

export const FileName = component<{ value: string }>(function* FileName(props) {
  yield () => {
    const value = props.value
    const dot = value.lastIndexOf('.')
    const split = dot > 0 ? dot : value.length
    return (
      <span class="file-name item-title" title={value}>
        <span>{value.slice(0, split)}</span>
        <span>{value.slice(split)}</span>
      </span>
    )
  }
})
