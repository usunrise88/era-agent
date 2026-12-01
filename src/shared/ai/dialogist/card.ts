import * as z from 'zod'

/**
 * View model of a Dialogist MCP result card. Main stores it with the tool part and the renderer draws it,
 * so it holds data and closed vocabularies only: every word the UI says is translated by the renderer.
 */

export const dialogistProductSchema = z.enum(['atlas', 'forge', 'polygon', 'prism', 'secondchain'])

export const dialogistViewSchema = z.enum([
  'agent',
  'agents',
  'answer',
  'calls',
  'comparison',
  'comparisons',
  'conversation',
  'costs',
  'dashboard',
  'dashboards',
  'knowledge_base',
  'knowledge_bases',
  'live',
  'passages',
  'robot',
  'robots',
  'run',
  'run_report',
  'runs',
  'scenario',
  'scenarios',
  'session',
  'sessions',
  'sources',
  'statistics',
  'suite',
  'suites',
  'tool',
  'tools',
  'usage',
  'version',
  'versions'
])

export const dialogistFieldSchema = z.enum([
  'active_conversations',
  'average_score',
  'busy_robots',
  'caller',
  'calls',
  'change',
  'chunks',
  'comment',
  'configuration',
  'configurations',
  'created',
  'description',
  'dialogs',
  'direction',
  'duration',
  'ended_by',
  'error',
  'failed',
  'goals',
  'kind',
  'minutes',
  'model',
  'month',
  'name',
  'outcome',
  'parent',
  'passed',
  'previous',
  'progress',
  'repeats',
  'requests',
  'robot',
  'role',
  'runs',
  'scenarios',
  'score',
  'sentiment',
  'sources',
  'started',
  'status',
  'suite',
  'time',
  'today',
  'tokens',
  'tokens_in',
  'tokens_out',
  'tool_calls',
  'turns',
  'type',
  'updated',
  'version',
  'versions',
  'warnings'
])

export const dialogistUnitSchema = z.enum([
  'agents',
  'calls',
  'chunks',
  'dialogs',
  'items',
  'knowledge_bases',
  'passages',
  'robots',
  'runs',
  'sessions',
  'sources',
  'versions'
])

export const dialogistTermGroupSchema = z.enum([
  'agent_kind',
  'direction',
  'outcome',
  'sentiment',
  'side',
  'source_type',
  'status'
])

/** A name the products give in both of their languages; the renderer picks by the interface language. */
const titlesSchema = z.object({ ru: z.string(), en: z.string() })

const label = dialogistFieldSchema.optional()
const factSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), text: z.string(), titles: titlesSchema.optional(), label }),
  z.object({ kind: z.literal('term'), group: dialogistTermGroupSchema, value: z.string(), label }),
  z.object({ kind: z.literal('count'), unit: dialogistUnitSchema, value: z.number(), label }),
  z.object({ kind: z.literal('date'), value: z.string(), dayOnly: z.boolean().optional(), label }),
  z.object({ kind: z.literal('duration'), seconds: z.number(), label }),
  z.object({ kind: z.literal('number'), value: z.number(), signed: z.boolean().optional(), label }),
  z.object({ kind: z.literal('percent'), value: z.number(), label }),
  z.object({ kind: z.literal('version'), value: z.string(), label })
])

/** A translated field name, or the name the data itself carries (a statistics column, an unknown key). */
const labelSchema = z.object({
  field: dialogistFieldSchema.optional(),
  text: z.string().optional(),
  titles: titlesSchema.optional()
})

const rowSchema = z.object({
  title: factSchema,
  /** A web address outside the products. */
  href: z.string().optional(),
  /** The object's page, relative to its product's address. */
  path: z.string().optional(),
  facts: z.array(factSchema).optional(),
  status: z.string().optional(),
  note: z.string().optional()
})

const sourceSchema = z.object({ title: z.string(), href: z.string().optional(), snippet: z.string().optional() })

const passageSchema = z.object({
  text: z.string(),
  title: z.string().optional(),
  href: z.string().optional(),
  path: z.string().optional(),
  context: z.string().optional()
})

const labeledSchema = z.object({ label: labelSchema, value: factSchema })

const more = z.number().optional()
const blockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('answer'), text: z.string(), sources: z.array(sourceSchema) }),
  z.object({ type: z.literal('rows'), rows: z.array(rowSchema), more }),
  z.object({ type: z.literal('passages'), items: z.array(passageSchema), more }),
  z.object({ type: z.literal('stats'), items: z.array(labeledSchema) }),
  z.object({ type: z.literal('fields'), items: z.array(labeledSchema) }),
  z.object({ type: z.literal('table'), columns: z.array(labelSchema), rows: z.array(z.array(factSchema)), more }),
  z.object({ type: z.literal('outcomes'), passed: z.number(), warned: z.number(), failed: z.number() })
])

export const dialogistCardSchema = z.object({
  v: z.literal(1),
  product: dialogistProductSchema,
  view: dialogistViewSchema,
  /** The page of what the card shows, relative to the product's address: the organization may move it. */
  path: z.string().optional(),
  /** The call made this object. */
  created: z.boolean().optional(),
  subject: z.string().optional(),
  /** The span a statistics query covered. */
  period: z.object({ from: z.string(), to: z.string() }).optional(),
  total: z.object({ unit: dialogistUnitSchema, value: z.number() }).optional(),
  blocks: z.array(blockSchema)
})

export type DialogistTitles = z.infer<typeof titlesSchema>
export type DialogistProduct = z.infer<typeof dialogistProductSchema>
export type DialogistView = z.infer<typeof dialogistViewSchema>
export type DialogistField = z.infer<typeof dialogistFieldSchema>
export type DialogistUnit = z.infer<typeof dialogistUnitSchema>
export type DialogistFact = z.infer<typeof factSchema>
export type DialogistLabel = z.infer<typeof labelSchema>
export type DialogistRow = z.infer<typeof rowSchema>
export type DialogistSource = z.infer<typeof sourceSchema>
export type DialogistPassage = z.infer<typeof passageSchema>
export type DialogistBlock = z.infer<typeof blockSchema>
export type DialogistCard = z.infer<typeof dialogistCardSchema>
