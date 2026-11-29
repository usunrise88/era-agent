import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  createAgentAndRefresh: vi.fn(),
  invalidate: vi.fn()
}))

vi.mock('@renderer/services/createAgent', () => ({ createAgentAndRefresh: mocks.createAgentAndRefresh }))
vi.mock('@data/hooks/useDataApi', () => ({
  useInvalidateCache: () => mocks.invalidate,
  useMutation: () => ({ trigger: vi.fn() }),
  useQuery: () => ({ data: undefined, isLoading: false, refetch: vi.fn() })
}))

import { buildAutoConfigInput, parseAutoConfigDraft, toFeaturedMcpId } from '@renderer/utils/resourceCatalog'

describe('resource auto create', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('offers the organization knowledge bases the picker shows, so a generated draft can bind one', () => {
    // The wizard's knowledge step lists Atlas bases; the creator skill must see the same ids or
    // it can never pick one, and a hand-picked one is what the Agent create then rejected.
    const input = buildAutoConfigInput({
      kind: 'agent',
      agentType: 'pi-durable',
      purpose: 'Answer HR questions',
      name: 'HR Helper',
      catalogs: {
        skills: [],
        knowledgeBases: [{ id: 'ca2d135a-a876-44c0-9cad-c7fb058a7bd9', name: 'Atlas' }],
        mcpServers: [{ id: toFeaturedMcpId('github'), name: 'github', description: 'GitHub' }]
      }
    })

    expect(input).toContain('ca2d135a-a876-44c0-9cad-c7fb058a7bd9: Atlas')
  })

  it('keeps an organization base id in the parsed draft instead of dropping it as unknown', () => {
    const draft = parseAutoConfigDraft(
      JSON.stringify({
        name: 'HR Helper',
        emoji: '📚',
        description: 'Answers HR questions',
        prompt: 'You answer HR questions.',
        knowledgeBaseIds: ['ca2d135a-a876-44c0-9cad-c7fb058a7bd9'],
        mcpServerIds: [],
        skillIds: [],
        permissionMode: 'default'
      }),
      {
        kind: 'agent',
        agentType: 'pi-durable',
        catalogs: {
          skills: [],
          knowledgeBases: [{ id: 'ca2d135a-a876-44c0-9cad-c7fb058a7bd9', name: 'Atlas' }],
          mcpServers: []
        }
      }
    )

    expect(draft?.knowledgeBaseIds).toEqual(['ca2d135a-a876-44c0-9cad-c7fb058a7bd9'])
  })
})
