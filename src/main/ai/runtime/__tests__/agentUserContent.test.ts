import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import type { AgentSessionMessageEntity } from '@shared/data/api/schemas/agentSessionMessages'
import type { CherryMessagePart } from '@shared/data/types/message'

import { buildAgentUserContent } from '../agentUserContent'

function message(parts: CherryMessagePart[]): AgentSessionMessageEntity {
  return { data: { parts } } as unknown as AgentSessionMessageEntity
}

function filePart(url: string, filename?: string): CherryMessagePart {
  return { type: 'file', url, mediaType: 'image/jpeg', filename } as unknown as CherryMessagePart
}

describe('buildAgentUserContent', () => {
  it('delivers original filenames alongside local attachment paths', () => {
    const firstUrl = 'file:///C:/managed/uuid-a'
    const secondUrl = 'file:///C:/managed/uuid-b'
    const content = buildAgentUserContent(
      message([
        { type: 'text', text: 'Classify these images.' },
        filePart(firstUrl, '20260406_184133 Alex Diaz.jpg'),
        filePart(secondUrl, 'scan "final".jpg')
      ])
    )

    expect(content).toContain(JSON.stringify('20260406_184133 Alex Diaz.jpg'))
    expect(content).toContain(fileURLToPath(firstUrl))
    expect(content).toContain(JSON.stringify('scan "final".jpg'))
    expect(content).toContain(fileURLToPath(secondUrl))
  })

  it('gives the model the id behind a mention chip after the text the person sees', () => {
    const label = '@agent:Продажник'
    const content = buildAgentUserContent(
      message([
        {
          type: 'text',
          text: `Проверь ${label}`,
          providerMetadata: {
            cherry: {
              composer: {
                version: 1,
                tokens: [
                  { id: 'dialogist:agent:sales', kind: 'reference', label, index: 0, textOffset: 8, promptText: label }
                ]
              }
            }
          }
        } as unknown as CherryMessagePart
      ])
    )

    expect(content.startsWith(`Проверь ${label}\n\n`)).toBe(true)
    expect(content).toContain('forge_agent_get(agent="sales")')
  })

  it('keeps path-only output for legacy file parts without a filename', () => {
    const url = 'file:///C:/managed/uuid-legacy'
    const content = buildAgentUserContent(message([filePart(url)]))

    expect(content).toContain(fileURLToPath(url))
  })
})
