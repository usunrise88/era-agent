/** What a Dialogist card offers to do next. The page that has an input field carries it out. */

import type { DialogistCard, DialogistView } from '@shared/ai/dialogist'

/** The buttons under a card; a source row's reindex is the one action that is not. */
export type DialogistButtonId =
  | 'add_files'
  | 'agent_changes'
  | 'agent_versions'
  | 'analyze_conversation'
  | 'ask_base'
  | 'connect_agents'
  | 'repeat_run'
  | 'run_report'
  | 'test_agent'

export type DialogistActionId = DialogistButtonId | 'reindex_source'

export interface DialogistCardAction {
  id: DialogistActionId
  card: DialogistCard
  /** The id of the knowledge base or agent the card is about, when it is known. */
  targetId?: string
  /** The source a reindex is asked for, as its row names it. */
  source?: string
}

const CARD_BUTTONS: Partial<Record<DialogistView, readonly DialogistButtonId[]>> = {
  agent: ['test_agent', 'agent_versions', 'agent_changes'],
  conversation: ['analyze_conversation'],
  knowledge_base: ['ask_base', 'add_files', 'connect_agents'],
  run: ['run_report', 'repeat_run']
}

/** Where a view keeps its object's id: its page, or the argument of the call that read it. */
const TARGETS: Partial<Record<DialogistView, { page: RegExp; argument: string }>> = {
  agent: { page: /^\/agents\/([A-Za-z0-9_-]+)$/, argument: 'agent' },
  knowledge_base: { page: /^\/kb\/([A-Za-z0-9_-]+)$/, argument: 'kb' },
  sources: { page: /^\/kb\/([A-Za-z0-9_-]+)$/, argument: 'kb' }
}

export function dialogistCardTarget(card: DialogistCard, args: unknown): string | undefined {
  const target = TARGETS[card.view]
  if (!target) return undefined
  // A card saved by an earlier version has no page; the call still says what it read.
  const asked = (args as Record<string, unknown> | undefined)?.[target.argument]
  return card.path?.match(target.page)?.[1] ?? (typeof asked === 'string' && asked ? asked : undefined)
}

export function dialogistCardButtons(card: DialogistCard, targetId: string | undefined): readonly DialogistButtonId[] {
  // The app's own windows work on a base by its id; a request can do with its name.
  return (CARD_BUTTONS[card.view] ?? []).filter((id) => targetId || (id !== 'add_files' && id !== 'connect_agents'))
}
