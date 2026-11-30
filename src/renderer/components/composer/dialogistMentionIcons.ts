import { Bot, Library, type LucideIcon, Workflow, Wrench } from 'lucide-react'

import type { DialogistMentionType } from '@shared/ai/dialogist'

/** One glyph per mentionable type, shared by the `@` menu and the chip. */
export const DIALOGIST_MENTION_ICONS: Record<DialogistMentionType, LucideIcon> = {
  knowledge_base: Library,
  robot: Bot,
  agent: Workflow,
  instrument: Wrench
}
