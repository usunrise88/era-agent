/** Every search engine refused the client or is resting from doing so; asking again right away cannot help. */
export class WebSearchSlowedError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'WebSearchSlowedError'
  }
}
