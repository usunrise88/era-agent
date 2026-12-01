import type { JsonValue } from '@earendil-works/chord/json'
import type { TextContent, ImageContent } from '@earendil-works/pi-ai'
import type { ToolRegistration } from '@earendil-works/pi-durable'
import type { Schema } from '@earendil-works/pi-schema'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'

import { loggerService } from '@logger'
import { MCP_FORWARDING_TIMEOUT_MS } from '@main/ai/mcp/mcpRequestOptions'
import { buildDialogistCard, DIALOGIST_CARD_KEY, type PrismTitles, readPrismTitles } from '@shared/ai/dialogist'

import type { AgentMcpServer } from '../agentMcpServers'
import { buildPiMcpToolName } from '../pi/piMcpExtension'

const logger = loggerService.withContext('durableMcp')

/** Dialogist tools whose cards name ids by the Prism catalog. */
const NAMED_BY_CATALOG = new Set(['prism_query', 'prism_conversation_get'])

/** A single MCP answer can otherwise pour tens of thousands of tokens into the next full-context request. */
export const MAX_MCP_TEXT_BYTES = 16 * 1024

/** Keeps the beginning of the text within the byte budget and says how much was dropped. */
export function boundMcpContent(content: Array<TextContent | ImageContent>): Array<TextContent | ImageContent> {
  const sizes = content.map((part) => Buffer.byteLength(part.type === 'text' ? part.text : '', 'utf8'))
  const total = sizes.reduce((sum, size) => sum + size, 0)
  if (total <= MAX_MCP_TEXT_BYTES) return content
  const bounded: Array<TextContent | ImageContent> = []
  let room = MAX_MCP_TEXT_BYTES
  let kept = 0
  for (const [index, part] of content.entries()) {
    if (part.type !== 'text') {
      bounded.push(part)
      continue
    }
    if (room <= 0) continue
    if (sizes[index] <= room) {
      bounded.push(part)
      room -= sizes[index]
      kept += sizes[index]
      continue
    }
    // A byte cut can split a multi-byte character; the decoder writes U+FFFD there.
    const cut = Buffer.from(part.text, 'utf8')
      .subarray(0, room)
      .toString('utf8')
      .replace(/\uFFFD$/, '')
    bounded.push({ type: 'text', text: cut })
    kept += Buffer.byteLength(cut, 'utf8')
    room = 0
  }
  bounded.push({
    type: 'text',
    text: `[MCP result truncated: kept the first ${kept} of ${total} bytes. Request a smaller range or page from the server.]`
  })
  return bounded
}

/** Native Durable tools retain replay policy; MCP remains a desktop transport. */
export async function createDurableMcp(servers: Record<string, AgentMcpServer>) {
  const { defineTool, defineExtension } = await import('@earendil-works/pi-durable')
  const clients: Client[] = []
  const metadata = new Map<
    string,
    { type: 'mcp'; name: string; serverId: string; serverName: string; label?: string }
  >()
  const close = () => Promise.all(clients.map((client) => client.close())).then(() => undefined)
  const tools: ToolRegistration[] = []
  try {
    for (const server of Object.values(servers)) {
      const client = new Client(
        { name: 'cherry-pi-durable', version: '1' },
        { versionNegotiation: { mode: { pin: '2026-07-28' }, probe: { timeoutMs: 10_000, maxRetries: 0 } } }
      )
      clients.push(client)
      const [local, remote] = InMemoryTransport.createLinkedPair()
      await server.connect(remote)
      await client.connect(local)
      const catalog: Awaited<ReturnType<Client['listTools']>>['tools'] = []
      let cursor: string | undefined
      do {
        const page = await client.listTools(cursor ? { cursor } : {})
        catalog.push(...page.tools)
        cursor = page.nextCursor
      } while (cursor)
      const serverId = server.id ?? server.name
      const names = catalog.map((tool) => buildPiMcpToolName(serverId, tool.name))
      // Prism answers with column and robot ids only; their names for people come from its catalog. It is
      // taken from the model's own catalog call when there was one, else asked once for the cards.
      const canReadCatalog = server.dialogist && catalog.some((tool) => tool.name === 'prism_catalog')
      let prismTitles: PrismTitles | undefined
      const readTitles = async (signal: AbortSignal | undefined) => {
        if (!canReadCatalog || prismTitles) return prismTitles
        try {
          const answer = await client.callTool({ name: 'prism_catalog', arguments: {} }, { signal, timeout: 5000 })
          if ('content' in answer && answer.isError !== true)
            prismTitles = readPrismTitles(answer.structuredContent ?? {})
        } catch (error) {
          logger.warn('Prism cards keep the ids: the catalog did not answer', error as Error)
        }
        return prismTitles
      }
      for (const tool of catalog) {
        const raw = buildPiMcpToolName(serverId, tool.name)
        const name = buildPiMcpToolName(serverId, tool.name, names.indexOf(raw) !== names.lastIndexOf(raw))
        metadata.set(name, { type: 'mcp', name: tool.name, serverId, serverName: server.name, label: server.label })
        const parameters: Schema<Record<string, unknown>> = tool.inputSchema
        tools.push(
          defineTool({
            name,
            contextSource: { kind: 'mcp-tools', source: server.name },
            description: tool.description ?? tool.name,
            parameters,
            ...(tool.outputSchema && { structuredOutputSchema: tool.outputSchema }),
            replay: tool.annotations?.readOnlyHint === true ? 'safe' : 'unsafe',
            callers: ['model', 'tools'],
            deferred: serverId !== 'automation' ? true : undefined,
            async execute(args, _api, context) {
              const result = await client.callTool(
                { name: tool.name, arguments: args },
                {
                  signal: context.abortSignal,
                  timeout: MCP_FORWARDING_TIMEOUT_MS
                }
              )
              if (!('content' in result)) throw new Error('MCP returned no tool content')
              const content = result.content.flatMap<TextContent | ImageContent>((part) => {
                if (part.type === 'text') return [{ type: 'text' as const, text: part.text }]
                if (part.type === 'image') return [{ type: 'image' as const, data: part.data, mimeType: part.mimeType }]
                return [{ type: 'text' as const, text: JSON.stringify(part) }]
              })
              const structured = result.structuredContent as JsonValue | undefined
              const answered = server.dialogist && result.isError !== true
              if (answered && tool.name === 'prism_catalog') prismTitles = readPrismTitles(structured)
              // Built here, from the whole answer: the model's text is cut at 16 KB and no longer parses.
              const card = answered
                ? buildDialogistCard(
                    tool.name,
                    structured ?? content,
                    args,
                    NAMED_BY_CATALOG.has(tool.name) ? await readTitles(context.abortSignal) : undefined
                  )
                : null
              // A Dialogist call carries its card or nothing: a whole copy can cost a script's result its retention.
              const details = card
                ? { [DIALOGIST_CARD_KEY]: card as JsonValue }
                : server.dialogist
                  ? undefined
                  : structured
              // The model reads `output` only: details and structuredOutput are UI and program contracts, not context.
              return {
                output: boundMcpContent(content),
                isError: result.isError === true,
                ...(details !== undefined && { details }),
                ...(structured !== undefined && tool.outputSchema && { structuredOutput: structured })
              }
            }
          })
        )
      }
    }
    return { extension: defineExtension({ name: 'cherry.mcp', tools }), metadata, close }
  } catch (error) {
    await close()
    throw error
  }
}
