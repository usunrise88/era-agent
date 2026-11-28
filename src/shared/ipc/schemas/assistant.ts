import * as z from 'zod'

import { AssistantIdSchema } from '@shared/data/types/assistant'
import { AvatarEmojiSchema } from '@shared/utils/avatarIcon'

import { defineRoute } from '../define'
import { ImageBytesSchema } from './entityImage'

export const assistantRequestSchemas = {
  'assistant.set_avatar': defineRoute({
    input: z.strictObject({
      assistantId: AssistantIdSchema,
      avatar: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('image'), data: ImageBytesSchema }),
        z.strictObject({ kind: z.literal('emoji'), emoji: AvatarEmojiSchema }),
        z.strictObject({ kind: z.literal('default') })
      ])
    }),
    output: z.void()
  })
}
