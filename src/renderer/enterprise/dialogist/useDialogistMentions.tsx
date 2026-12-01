import type { TFunction } from 'i18next'
import { AtSign } from 'lucide-react'
import { useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { loggerService } from '@logger'
import {
  formatFact,
  formatUnit,
  statusView
} from '@renderer/components/chat/messages/tools/mcp/dialogist/dialogistLabels'
import { DIALOGIST_MENTION_ICONS } from '@renderer/components/composer/dialogistMentionIcons'
import type { ComposerSuggestionItem } from '@renderer/components/composer/quickPanel'
import { useLatest } from '@renderer/hooks/useLatest'
import { useMcpServers } from '@renderer/hooks/useMcpServer'
import { ipcApi } from '@renderer/ipc'
import {
  DIALOGIST_MENTION_TYPES,
  type DialogistEntity,
  type DialogistEntityList,
  dialogistMentionLabel,
  dialogistMentionTokenId,
  type DialogistMentionType,
  isManagedDialogistServer,
  parseDialogistMentionQuery
} from '@shared/ai/dialogist'
import { getActiveBrand } from '@shared/utils/brand'

const logger = loggerService.withContext('useDialogistMentions')

/** Rows past this are reached by typing a part of the name. */
const ENTITY_ITEM_LIMIT = 50

export const DIALOGIST_MENTION_TYPE_KEYS: Record<DialogistMentionType, string> = {
  knowledge_base: 'chat.input.dialogist_mention.type.knowledge_base',
  robot: 'chat.input.dialogist_mention.type.robot',
  agent: 'chat.input.dialogist_mention.type.agent',
  instrument: 'chat.input.dialogist_mention.type.instrument'
}

type MentionState = Exclude<DialogistEntityList['status'], 'ok'> | 'not_bound' | 'empty' | 'no_match'

const STATE_KEYS: Record<MentionState, { label: string; description: string }> = {
  not_bound: {
    label: 'chat.input.dialogist_mention.not_bound.label',
    description: 'chat.input.dialogist_mention.not_bound.description'
  },
  unavailable: {
    label: 'chat.input.dialogist_mention.unavailable.label',
    description: 'chat.input.dialogist_mention.unavailable.description'
  },
  unauthorized: {
    label: 'chat.input.dialogist_mention.unauthorized.label',
    description: 'chat.input.dialogist_mention.unauthorized.description'
  },
  forbidden: {
    label: 'chat.input.dialogist_mention.forbidden.label',
    description: 'chat.input.dialogist_mention.forbidden.description'
  },
  error: {
    label: 'chat.input.dialogist_mention.error.label',
    description: 'chat.input.dialogist_mention.error.description'
  },
  empty: {
    label: 'chat.input.dialogist_mention.empty.label',
    description: 'chat.input.dialogist_mention.empty.description'
  },
  no_match: {
    label: 'chat.input.dialogist_mention.no_match.label',
    description: 'chat.input.dialogist_mention.no_match.description'
  }
}

const stateRow = (state: MentionState, t: TFunction): ComposerSuggestionItem => ({
  id: `dialogist-state:${state}`,
  label: t(STATE_KEYS[state].label),
  description: t(STATE_KEYS[state].description),
  icon: <AtSign size={16} />,
  disabled: true,
  command: () => undefined
})

function entityTraits(entity: DialogistEntity, t: TFunction, language: string): string[] {
  return [
    entity.state && statusView(entity.state, t).text,
    entity.agentKind && formatFact({ kind: 'term', group: 'agent_kind', value: entity.agentKind }, t, language),
    entity.version !== undefined && formatFact({ kind: 'version', value: String(entity.version) }, t, language),
    entity.code !== entity.name && entity.code,
    entity.chunks !== undefined && formatUnit('chunks', entity.chunks, t, language)
  ].filter((trait): trait is string => !!trait)
}

/** The chip an `@type:name` mention is written as; the object's id travels only in the token id. */
export function createDialogistMentionToken(
  type: DialogistMentionType,
  entityId: string,
  name: string,
  description: string
) {
  const label = dialogistMentionLabel(type, name)
  const id = dialogistMentionTokenId(type, entityId)
  return { id, kind: 'reference' as const, label, promptText: label, description }
}

/**
 * What tells entities apart under their names: state, kind, version, code, size. Same-named ones also
 * get their creation time, and a number when even that does not separate them. Never an id.
 */
export function describeDialogistEntities(
  entities: readonly DialogistEntity[],
  t: TFunction,
  language: string
): Map<string, { traits: string; line: string }> {
  const names = new Map<string, number>()
  for (const entity of entities) names.set(entity.name, (names.get(entity.name) ?? 0) + 1)

  const seen = new Map<string, number>()
  return new Map(
    entities.map((entity) => {
      const traits = entityTraits(entity, t, language)
      if ((names.get(entity.name) ?? 0) > 1) {
        if (entity.createdAt) traits.unshift(formatFact({ kind: 'date', value: entity.createdAt }, t, language))
        const twin = `${entity.name}\n${traits.join()}`
        const number = (seen.get(twin) ?? 0) + 1
        seen.set(twin, number)
        if (number > 1 || !entity.createdAt) traits.unshift(`№${number}`)
      }
      const line = [...traits, entity.description].filter(Boolean).join(' · ')
      return [entity.id, { traits: traits.join(' · '), line }]
    })
  )
}

export interface DialogistMentionProvider {
  /** The panel's whole content for a query that names a type; `null` for any other query. */
  getTypedItems: (query: string) => Promise<ComposerSuggestionItem[]> | null
  /** The rows offering the types that match the query. */
  getTypeItems: (query: string) => ComposerSuggestionItem[]
  /** Whether a typed query with spaces still leads to some name. */
  allowsSpaces: (query: string) => boolean
}

/**
 * `@type:name` mentions of Dialogist objects for the agent composer: first the type, then the object.
 * An agent without the managed Dialogist server is told so, since it could not read what is mentioned.
 */
export function useDialogistMentions(agentMcpIds: readonly string[] | undefined): DialogistMentionProvider | undefined {
  const { t, i18n } = useTranslation()
  const enabled = getActiveBrand().features.dialogistAuth
  const { mcpServers, isLoading } = useMcpServers(undefined, { enabled })
  // `undefined` while the Agent or the servers are still loading: neither claim is true yet.
  const bound =
    agentMcpIds && !isLoading
      ? mcpServers.some((server) => isManagedDialogistServer(server) && agentMcpIds.includes(server.id))
      : undefined
  const stateRef = useLatest({ bound, t, language: i18n.language })
  /** Names last listed, so that matching, which cannot wait, knows whether a space continues one. */
  const namesRef = useRef(new Map<DialogistMentionType, string[]>())

  const provider = useMemo<DialogistMentionProvider>(() => {
    const load = async (type: DialogistMentionType): Promise<DialogistEntityList> => {
      try {
        const list = await ipcApi.request('dialogist.entities.list', { type })
        namesRef.current.set(
          type,
          list.entities.map((entity) => entity.name.toLowerCase())
        )
        return list
      } catch (error) {
        logger.warn('Failed to list Dialogist entities', error as Error)
        return { status: 'error', entities: [] }
      }
    }

    const entityItem = (
      type: DialogistMentionType,
      entity: DialogistEntity,
      details: { traits: string; line: string } | undefined
    ): ComposerSuggestionItem => {
      const Icon = DIALOGIST_MENTION_ICONS[type]
      return {
        id: dialogistMentionTokenId(type, entity.id),
        label: entity.name,
        description: details?.line,
        icon: <Icon size={16} />,
        command: ({ editor }) => {
          const description = [stateRef.current.t(DIALOGIST_MENTION_TYPE_KEYS[type]), details?.traits]
            .filter(Boolean)
            .join(' · ')
          editor
            .chain()
            .focus()
            .insertComposerToken(createDialogistMentionToken(type, entity.id, entity.name, description))
            .insertContent(' ')
            .run()
        }
      }
    }

    return {
      getTypedItems: (query) => {
        const typed = parseDialogistMentionQuery(query)
        const { bound, t } = stateRef.current
        if (!typed || bound === undefined) return null
        if (!bound) return Promise.resolve([stateRow('not_bound', t)])

        return load(typed.type).then(({ status, entities }) => {
          const { t, language } = stateRef.current
          if (status !== 'ok') return [stateRow(status, t)]
          if (!entities.length) return [stateRow('empty', t)]
          const needle = typed.name.trim().toLowerCase()
          const matched = entities.filter(
            (entity) => entity.name.toLowerCase().includes(needle) || entity.code?.toLowerCase().includes(needle)
          )
          if (!matched.length) return [stateRow('no_match', t)]
          // Described over the whole list: a namesake filtered out still makes a name ambiguous.
          const details = describeDialogistEntities(entities, t, language)
          return matched
            .slice(0, ENTITY_ITEM_LIMIT)
            .map((entity) => entityItem(typed.type, entity, details.get(entity.id)))
        })
      },
      getTypeItems: (query) => {
        const { bound, t } = stateRef.current
        const needle = query.trim().toLowerCase()
        // By the start of a word, so that searching files is not padded with types.
        const types = DIALOGIST_MENTION_TYPES.filter((type) =>
          [
            type,
            ...type.split('_'),
            t(DIALOGIST_MENTION_TYPE_KEYS[type]),
            ...t(DIALOGIST_MENTION_TYPE_KEYS[type]).split(' ')
          ].some((word) => word.toLowerCase().startsWith(needle))
        )
        if (!types.length || bound === undefined) return []
        // An Agent without the server keeps its menu as it was, until a person reaches for a type.
        if (!bound) return needle.length >= 3 ? [stateRow('not_bound', t)] : []

        return types.map((type) => {
          const Icon = DIALOGIST_MENTION_ICONS[type]
          // Asked for as `@` is typed, so the list is there when the type is picked.
          if (!needle) void load(type)
          return {
            id: `dialogist-type:${type}`,
            label: `@${type}:`,
            description: t(DIALOGIST_MENTION_TYPE_KEYS[type]),
            icon: <Icon size={16} />,
            command: ({ editor }) => {
              editor
                .chain()
                .focus()
                .insertContent({ type: 'text', text: `@${type}:` })
                .run()
            }
          }
        })
      },
      allowsSpaces: (query) => {
        const typed = parseDialogistMentionQuery(query)
        if (!typed || !typed.name || /^\s/.test(typed.name)) return false
        const needle = typed.name.toLowerCase()
        return namesRef.current.get(typed.type)?.some((name) => name.includes(needle)) ?? false
      }
    }
  }, [stateRef])

  return enabled ? provider : undefined
}
