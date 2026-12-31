/**
 * The two ways in, a card each: files (photos too, the picker offers both), and
 * the camera.
 *
 * Each handler opens its picker before anything else happens. The picker
 * spends the click's user activation, and an `await` in front of it turns the
 * dialog into a `NotAllowedError` in Safari.
 */
import { component } from 'visage-dom'

import { isAbort, pickFiles } from '../../utils/pick-files/index.ts'

export interface AddButtonsProps {
  onFiles: (files: File[]) => void
  onCamera: () => void
}

/** Any file, photos too: the phone's picker offers its library. */
function pick(onFiles: (files: File[]) => void): void {
  pickFiles({ multiple: true }).then(onFiles, (error: unknown) => {
    if (!isAbort(error)) console.warn('[inject] picking files failed', error)
  })
}

/**
 * One way in, as a card: what it adds, and the button that does it.
 */
const AddCard = component<{
  title: string
  text: string
  action: string
  testId: string
  onclick: () => void
}>(function* AddCard(props) {
  yield () => (
    <section class="card add-card span-6 md-3" attrs={{ 'aria-label': props.title }}>
      <div class="stack stack--tight">
        <h2 class="h3">{props.title}</h2>
        <div class="quiet">{props.text}</div>
      </div>
      <button type="button" class="btn btn--primary" data-testid={props.testId} onclick={() => props.onclick()}>
        {props.action}
      </button>
    </section>
  )
})

export const AddButtons = component<AddButtonsProps>(function* AddButtons(props) {
  yield () => (
    <div class="span-12 bento">
      <AddCard
        title="Files"
        text="Photos or any file."
        action="Add files"
        testId="add-file"
        onclick={() => pick(props.onFiles)}
      />
      <AddCard
        title="Camera"
        text="Photos in a row."
        action="Open camera"
        testId="camera"
        onclick={() => props.onCamera()}
      />
    </div>
  )
})
