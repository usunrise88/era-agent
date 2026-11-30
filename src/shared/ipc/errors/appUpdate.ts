/** App-update IpcApi error codes. Import directly from this module on both sides. */
export const appUpdateErrorCodes = {
  /** The downloaded file does not match the published SHA-256; it was deleted. */
  CHECKSUM_MISMATCH: 'APP_UPDATE_CHECKSUM_MISMATCH',
  /** The folder of the portable executable cannot be written to. */
  NOT_WRITABLE: 'APP_UPDATE_NOT_WRITABLE',
  /** This build cannot install the requested version by itself. */
  UNAVAILABLE: 'APP_UPDATE_UNAVAILABLE',
  /** The user cancelled the download. */
  CANCELLED: 'APP_UPDATE_CANCELLED',
  DOWNLOAD_FAILED: 'APP_UPDATE_DOWNLOAD_FAILED'
} as const
