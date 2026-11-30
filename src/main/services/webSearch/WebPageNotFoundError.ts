/** The site itself says there is no page at this URL: an answer about the URL, not a provider failure. */
export class WebPageNotFoundError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'WebPageNotFoundError'
  }
}
