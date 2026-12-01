import { ComposerDestinationRegistry } from './ComposerReplyDraftService'

/** The part of a request's text that goes into the input field as an `@type:name` chip. */
export type ComposerRequestChip = {
  id: string
  kind: 'reference'
  label: string
  promptText: string
  description: string
  index: number
  textOffset: number
}

/** A request prepared for the person to read and send. */
export type ComposerRequest = { text: string; chip?: ComposerRequestChip }

export const composerRequestService = new ComposerDestinationRegistry<ComposerRequest>()
