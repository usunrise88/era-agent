import * as z from 'zod'

import {
  DIALOGIST_MENTION_TYPES,
  DIALOGIST_STARTERS,
  dialogistEntityListSchema,
  type DialogistStarterId
} from '@shared/ai/dialogist'

import { defineRoute } from '../define'

export const dialogistOrgSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  role: z.string(),
  kind: z.string().optional(),
  status: z.string().optional(),
  suspend_reason: z.string().nullable().optional()
})

export type DialogistOrg = z.infer<typeof dialogistOrgSchema>

export const dialogistProvisioningSchema = z.object({
  installation: z.object({
    id: z.string(),
    name: z.record(z.string(), z.string()),
    portal_url: z.string()
  }),
  profile: z.object({
    sub: z.string(),
    name: z.string(),
    email: z.string(),
    locale: z.string().nullable().optional(),
    active_org: dialogistOrgSchema.nullable(),
    orgs: z.array(dialogistOrgSchema)
  }),
  ai_gateway: z.object({
    enabled: z.boolean(),
    base_url: z.string().nullable(),
    default_model: z.string().nullable(),
    context_window: z.number().optional(),
    max_output_tokens: z.number().optional()
  }),
  atlas: z.object({
    enabled: z.boolean(),
    base_url: z.string().nullable(),
    audience: z.string(),
    token_endpoint: z.string().nullable(),
    state: z.string().nullable(),
    roles: z.array(z.string())
  }),
  mcp: z.object({
    enabled: z.boolean(),
    url: z.string().nullable(),
    oauth_metadata_url: z.string().nullable()
  }),
  /** Absent from servers that cannot hand a web session over; an unknown shape counts as absent. */
  web_session: z
    .object({
      enabled: z.boolean(),
      ticket_endpoint: z.string().nullable(),
      endpoint: z.string().nullable()
    })
    .optional()
    .catch(undefined),
  products: z.array(
    z.object({
      id: z.string(),
      name: z.record(z.string(), z.string()),
      url: z.string(),
      roles: z.array(z.string()),
      state: z.string()
    })
  )
})

export type DialogistProvisioning = z.infer<typeof dialogistProvisioningSchema>

export const dialogistAuthStateSchema = z.strictObject({
  phase: z.enum(['signed-out', 'authorizing', 'signed-in']),
  issuerUrl: z.string(),
  activeOrgId: z.string().nullable(),
  expiresAt: z.number().nullable(),
  provisioningStatus: z.enum(['idle', 'loading', 'ready', 'error']),
  provisioningError: z.string().nullable(),
  lastSyncedAt: z.number().nullable(),
  provisioning: dialogistProvisioningSchema.nullable(),
  /** Set when the server stopped accepting the sign-in, with its answer; not on a chosen sign-out. */
  sessionExpiredError: z.string().optional()
})

export type DialogistAuthState = z.infer<typeof dialogistAuthStateSchema>

export const dialogistLoginResultSchema = z.strictObject({
  outcome: z.enum(['signed-in', 'cancelled', 'failed']),
  state: dialogistAuthStateSchema,
  error: z.string().optional()
})

export type DialogistLoginResult = z.infer<typeof dialogistLoginResultSchema>

export const dialogistRequestSchemas = {
  'dialogist.auth.get_state': defineRoute({
    input: z.void(),
    output: dialogistAuthStateSchema
  }),
  'dialogist.auth.login': defineRoute({
    input: z
      .strictObject({
        issuerUrl: z.string().optional(),
        orgHint: z.string().optional()
      })
      .optional(),
    output: dialogistLoginResultSchema
  }),
  'dialogist.auth.cancel_login': defineRoute({
    input: z.void(),
    output: dialogistAuthStateSchema
  }),
  'dialogist.auth.logout': defineRoute({
    input: z.void(),
    output: dialogistAuthStateSchema
  }),
  'dialogist.auth.set_issuer': defineRoute({
    input: z.strictObject({
      issuerUrl: z.string().min(1)
    }),
    output: dialogistAuthStateSchema
  }),
  'dialogist.auth.switch_org': defineRoute({
    input: z.strictObject({
      orgId: z.string().min(1)
    }),
    output: dialogistAuthStateSchema
  }),
  /** The objects of one type the `@` menu offers. Read-only and cached; never opens a sign-in. */
  'dialogist.entities.list': defineRoute({
    input: z.strictObject({ type: z.enum(DIALOGIST_MENTION_TYPES) }),
    output: dialogistEntityListSchema
  }),
  /** Starter questions for an empty chat of the provisioned Dialogist Agent; none for any other. */
  'dialogist.starters.list': defineRoute({
    input: z.strictObject({ agentId: z.string().min(1) }),
    output: z.strictObject({
      /** The server to watch: set only for an Agent that can have starters, even while it has none yet. */
      serverId: z.string().nullable(),
      starters: z.array(z.enum(DIALOGIST_STARTERS.map((starter) => starter.id) as [DialogistStarterId]))
    })
  }),
  /** Loads a product address in the caller's own Dialogist webview, signed in when the server allows it. */
  'dialogist.product.open': defineRoute({
    input: z.strictObject({ webviewId: z.number().int().positive(), url: z.url() }),
    output: z.void()
  }),
  'dialogist.provisioning.refresh': defineRoute({
    input: z.void(),
    output: dialogistAuthStateSchema
  })
}

export type DialogistEventSchemas = {
  'dialogist.auth.state_changed': DialogistAuthState
  /** Auto-started Dialogist MCP OAuth failed; the renderer surfaces a toast, onboarding keeps running. */
  'dialogist.mcp.authorization_failed': { message: string }
  /** A product was loaded without Era's sign-in although the server offers to hand it over. */
  'dialogist.web_session.failed': { reason: string }
}
