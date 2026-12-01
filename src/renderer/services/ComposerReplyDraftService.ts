export type ComposerReplyDraft = {
  selectedText: string
  text: string
  sourceMessageId?: string
}

/** The composers able to take something, by tab and topic; subscribers learn when one comes or goes. */
export class ComposerDestinationRegistry<T> {
  private readonly destinations = new Map<string, (value: T) => boolean>()
  private readonly listeners = new Set<() => void>()
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getDestination(tabId: string | null, topicId?: string): ((value: T) => boolean) | undefined {
    return topicId ? this.destinations.get(JSON.stringify([tabId, topicId])) : undefined
  }

  register(tabId: string | null, topicId: string, destination: (value: T) => boolean): () => void {
    const key = JSON.stringify([tabId, topicId])
    this.destinations.set(key, destination)
    this.listeners.forEach((listener) => listener())

    return () => {
      if (this.destinations.get(key) !== destination) return
      this.destinations.delete(key)
      this.listeners.forEach((listener) => listener())
    }
  }
}

export const composerReplyDraftService = new ComposerDestinationRegistry<ComposerReplyDraft>()
