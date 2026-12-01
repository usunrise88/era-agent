/**
 * Reads the Russian providers' model lists: which entries an agent can chat with, their context
 * windows where only the documentation states them, and which are documented to call tools.
 */

import type { RussianProviderPreset } from '@shared/data/presets/russianProviders'
import { MODEL_CAPABILITY, type ModelCapability } from '@shared/data/types/model'

import type { RussianListedModel } from '../listModelsSchemas'

/** Words in a model id that mark an embedding, rerank, speech, image or OCR model. */
const NON_CHAT_WORDS = new Set(
  (
    'embed embedding embeddings rerank reranker e5 bge frida whisper gigaam asr tts diarization lyria ' +
    'image upscale avatar enhance background ocr decisions clef'
  ).split(' ')
)

const isChatModel = ({ id, metadata }: RussianListedModel): boolean =>
  !/embed|rerank|audio|speech|ocr|image/i.test(metadata?.type ?? '') &&
  !id
    .slice(id.lastIndexOf('/') + 1)
    .toLowerCase()
    .split(/[-_. ]/)
    .some((word) => NON_CHAT_WORDS.has(word))

/** These hosts' GigaChat models are not offered, whatever the id or the name spells it like. */
const isGigaChat = ({ id, name }: RussianListedModel): boolean => /giga[-_. ]?chat/i.test(`${id} ${name ?? ''}`)

/**
 * Yandex ids the catalog does not know whose tool calling its documentation or SDK shows.
 * Anything else carries no capability, so the picker reports it as unconfirmed.
 */
const YANDEX_TOOL_MODELS = /^(?:yandexgpt\/|aliceai-llm-flash|qwen|gpt-oss|gemma-3|llama)/

/** Context windows from the documentation; neither host's list carries them. */
const CONTEXT_WINDOWS: Partial<Record<RussianProviderPreset, ReadonlyArray<readonly [prefix: string, size: number]>>> =
  {
    yandex: [
      ['yandexgpt', 32_768],
      ['aliceai-llm/', 32_768],
      ['qwen3-235b', 262_144],
      ['gemma-3-27b', 131_072],
      ['gpt-oss', 131_072]
    ],
    mws: [
      ['qwen3-6-35b-a3b', 256_000],
      ['glm-5-3', 256_000],
      ['kimi-k2-6', 256_000],
      ['deepseek-v4-1-flash', 1_000_000],
      ['gemma-4-31b', 256_000],
      ['gpt-oss-120b', 128_000]
    ]
  }

/** The id the catalog could know: no Yandex version, no NeuralDeep serving variant. */
const catalogId = (preset: RussianProviderPreset, id: string): string => {
  if (preset === 'yandex') return id.split('/')[0]
  if (preset === 'neuraldeep') return id.replace(/-(?:noreason|unlim(?:-xl)?)(?=-|$)/g, '')
  return id
}

export interface RussianModelFacts {
  apiModelId: string
  capabilities: ModelCapability[]
  contextWindow?: number
  ownedBy?: string
  name?: string
}

export function describeRussianModel(
  preset: RussianProviderPreset,
  model: RussianListedModel,
  options: { folderId?: string; findCatalogCapabilities: (modelId: string) => readonly string[] }
): RussianModelFacts | undefined {
  if (isGigaChat(model)) return undefined

  let apiModelId = model.id
  if (preset === 'yandex') {
    // The list also holds embedding (`emb://`) and image models.
    if (!apiModelId.startsWith('gpt://')) return undefined
    const folderPrefix = `gpt://${options.folderId}/`
    if (apiModelId.startsWith(folderPrefix)) apiModelId = apiModelId.slice(folderPrefix.length)
  } else if (!isChatModel(model)) {
    return undefined
  }

  // A model of another folder keeps its URI; what is known about it goes by the part after the folder.
  const slug = apiModelId.replace(/^gpt:\/\/[^/]+\//, '')
  const lower = slug.toLowerCase()
  // MWS deployment names may keep or replace the dots of the model name.
  const contextKey = preset === 'mws' ? lower.replaceAll('.', '-') : lower
  const contextWindow =
    model.limit?.context ??
    model.max_model_len ??
    model.context_length ??
    CONTEXT_WINDOWS[preset]?.find(([prefix]) => contextKey.startsWith(prefix))?.[1]
  const callsTools =
    (preset === 'yandex' && YANDEX_TOOL_MODELS.test(slug)) ||
    options.findCatalogCapabilities(catalogId(preset, slug)).includes(MODEL_CAPABILITY.FUNCTION_CALL)

  return {
    apiModelId,
    capabilities: callsTools ? [MODEL_CAPABILITY.FUNCTION_CALL] : [],
    ...(contextWindow && { contextWindow }),
    ...(model.owned_by && { ownedBy: model.owned_by }),
    ...(model.name && { name: model.name })
  }
}
