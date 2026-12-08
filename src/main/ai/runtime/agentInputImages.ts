import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import type { ImageProcessor } from '@earendil-works/pi-durable/tools'

import type { InputImage } from '@cherrystudio/agent-runtime'
import { loggerService } from '@logger'
import { isDialogistProviderId } from '@shared/data/presets/dialogist'
import type { CherryMessagePart, FileUIPart } from '@shared/data/types/message'

const logger = loggerService.withContext('agentInputImages')

/** Every turn resends the history's images and the Dialogist proxy caps a request body, so theirs are smaller. */
export function agentImageLimits(providerId: string) {
  const maxBytes = isDialogistProviderId(providerId) ? 768 * 1024 : 4.5 * 1024 * 1024
  return { maxWidth: 2000, maxHeight: 2000, maxBytes }
}

export function imageAttachments(parts: readonly CherryMessagePart[] = []): FileUIPart[] {
  return parts.filter(
    (part): part is FileUIPart =>
      part.type === 'file' && part.url.startsWith('file://') && part.mediaType.startsWith('image/')
  )
}

let processor: Promise<ImageProcessor> | undefined

/** Attached images as the model takes them. One that cannot be prepared stays reachable by its path. */
export async function loadInputImages(attachments: FileUIPart[], providerId: string): Promise<InputImage[]> {
  processor ??= import('@earendil-works/pi-durable/images/node').then((images) => images.createNodePhotonImages())
  const images: InputImage[] = []
  for (const { url, mediaType } of attachments) {
    try {
      const bytes = await readFile(fileURLToPath(url))
      const prepared = await (await processor).prepare(bytes, mediaType, agentImageLimits(providerId))
      if (prepared) images.push({ data: prepared.data, mimeType: prepared.mimeType })
      else logger.warn('Attached image could not be prepared for the model', { mediaType })
    } catch (error) {
      logger.warn('Attached image could not be read', error as Error)
    }
  }
  return images
}
