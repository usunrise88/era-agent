import * as z from 'zod'

import { DiagnosticProcessingStatusSchema } from '@shared/data/types/diagnosticReport'
import { AbsoluteFilePathSchema } from '@shared/types/file'
import { DIAGNOSTIC_DESCRIPTION_MAX_BYTES, diagnosticDescriptionByteLength } from '@shared/utils/diagnostics'
import { FAILURE_KINDS } from '@shared/utils/failure'

import { defineRoute } from '../define'

export const diagnosticRangeSchema = z.enum(['24h', '3d', '7d'])
export type DiagnosticRange = z.infer<typeof diagnosticRangeSchema>

export const diagnosticUploadFailureReasonSchema = z.enum([
  'invalid_archive',
  'archive_too_large',
  'authentication_failed',
  'rate_limited',
  'service_unavailable',
  'submission_rejected'
])
export type DiagnosticUploadFailureReason = z.infer<typeof diagnosticUploadFailureReasonSchema>

const diagnosticSourceSummarySchema = z.object({
  available: z.boolean(),
  estimatedBytes: z.number().int().nonnegative(),
  fileCount: z.number().int().nonnegative()
})

const diagnosticChatSourceSummarySchema = z.object({
  available: z.boolean(),
  estimatedBytes: z.number().int().nonnegative(),
  messageCount: z.number().int().nonnegative()
})

const diagnosticBundleInputSchema = z
  .object({
    includeChatRecords: z.boolean(),
    includeLogs: z.boolean(),
    includeTraces: z.boolean(),
    range: diagnosticRangeSchema
  })
  .strict()

/** Extras of a report the user saves and hands over themselves. */
const diagnosticExportInputSchema = diagnosticBundleInputSchema.extend({
  includeSettings: z.boolean().optional(),
  /** Narrows chat records to one conversation. */
  chatTopicId: z.string().min(1).optional(),
  description: z
    .string()
    .refine((value) => diagnosticDescriptionByteLength(value) <= DIAGNOSTIC_DESCRIPTION_MAX_BYTES)
    .optional()
})

const diagnosticDescriptionSchema = z
  .string()
  .transform((value) => value.trim())
  .pipe(z.string().min(1))
  .refine((value) => diagnosticDescriptionByteLength(value) <= DIAGNOSTIC_DESCRIPTION_MAX_BYTES)

const diagnosticUploadInputSchema = diagnosticBundleInputSchema.omit({ includeChatRecords: true }).extend({
  description: diagnosticDescriptionSchema,
  chatTopicId: z.string().min(1).optional()
})

const nonblankStringSchema = z.string().refine((value) => value.trim().length > 0)

const diagnosticRetainedUploadSchema = z.object({
  bundleId: z.string().uuid(),
  fileName: z.string()
})

const diagnosticUploadResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('busy') }),
  z.object({
    reportId: nonblankStringSchema,
    reportUrl: z.url(),
    processingStatus: DiagnosticProcessingStatusSchema.nullable(),
    historySaved: z.boolean(),
    status: z.literal('uploaded')
  }),
  diagnosticRetainedUploadSchema.extend({
    reason: diagnosticUploadFailureReasonSchema,
    status: z.literal('submission_failed')
  }),
  diagnosticRetainedUploadSchema.extend({ status: z.literal('submission_unknown') })
])

export const CONNECTION_CHECK_ITEM_IDS = [
  'dialogist',
  'model',
  'atlas',
  'mcp',
  'web_session',
  'proxy',
  'update'
] as const
export type ConnectionCheckItemId = (typeof CONNECTION_CHECK_ITEM_IDS)[number]

const connectionCheckItemSchema = z.object({
  id: z.enum(CONNECTION_CHECK_ITEM_IDS),
  status: z.enum(['ok', 'warning', 'error', 'off']),
  /** Which sentence describes the item: `connection_check.state.<id>.<state>`. */
  state: z.string(),
  values: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  failure: z.enum(FAILURE_KINDS).optional(),
  /** The original text of the failure. */
  error: z.string().optional(),
  servers: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        state: z.enum(['connected', 'connecting', 'error']),
        toolCount: z.number().int().nonnegative(),
        retryStopped: z.boolean(),
        error: z.string().optional()
      })
    )
    .optional()
})
export type ConnectionCheckItem = z.infer<typeof connectionCheckItemSchema>

const connectionCheckResultSchema = z.object({
  checkedAt: z.number(),
  items: z.array(connectionCheckItemSchema)
})
export type ConnectionCheckResult = z.infer<typeof connectionCheckResultSchema>

const modelTrialResultSchema = z.object({
  checkedAt: z.number(),
  modelName: z.string(),
  latencyMs: z.number().int().nonnegative().optional(),
  failure: z.enum(FAILURE_KINDS).optional(),
  error: z.string().optional()
})
export type ModelTrialResult = z.infer<typeof modelTrialResultSchema>

export const diagnosticsRequestSchemas = {
  /** Reads the state of every connection; changes nothing and sends nothing billable. */
  'diagnostics.connection.check': defineRoute({
    input: z.void(),
    output: connectionCheckResultSchema
  }),
  /** One short request to the default model; it costs what the model charges for it. */
  'diagnostics.connection.trial_model': defineRoute({
    input: z.void(),
    output: modelTrialResultSchema
  }),
  'diagnostics.bundle.inspect': defineRoute({
    input: z.object({ range: diagnosticRangeSchema }).strict(),
    output: z.object({
      hasWarnings: z.boolean(),
      sourceLimitBytes: z.number().int().positive(),
      sources: z.object({
        chatRecords: diagnosticChatSourceSummarySchema,
        crashDumps: z.object({ fileCount: z.number().int().nonnegative() }),
        logs: diagnosticSourceSummarySchema,
        traces: diagnosticSourceSummarySchema
      })
    })
  }),
  'diagnostics.bundle.export': defineRoute({
    input: diagnosticExportInputSchema,
    output: z.discriminatedUnion('status', [
      z.object({ status: z.literal('busy') }),
      z.object({ status: z.literal('canceled') }),
      z.object({
        archiveBytes: z.number().int().nonnegative(),
        bundleId: z.string(),
        fileName: z.string(),
        filePath: AbsoluteFilePathSchema,
        hasWarnings: z.boolean(),
        includedFileCount: z.number().int().nonnegative(),
        omittedFileCount: z.number().int().nonnegative(),
        status: z.literal('saved')
      })
    ])
  }),
  'diagnostics.bundle.upload': defineRoute({
    input: diagnosticUploadInputSchema,
    output: diagnosticUploadResultSchema
  }),
  'diagnostics.bundle.retry_upload': defineRoute({
    input: z.object({ bundleId: z.string().uuid() }).strict(),
    output: diagnosticUploadResultSchema
  }),
  'diagnostics.report.refresh': defineRoute({
    input: z.object({ reportId: nonblankStringSchema }).strict(),
    output: z.object({ processingStatus: DiagnosticProcessingStatusSchema })
  }),
  'diagnostics.bundle.save_upload': defineRoute({
    input: z.object({ bundleId: z.string().uuid() }).strict(),
    output: z.discriminatedUnion('status', [
      z.object({ status: z.literal('busy') }),
      z.object({ status: z.literal('canceled') }),
      diagnosticRetainedUploadSchema.extend({
        filePath: AbsoluteFilePathSchema,
        status: z.literal('saved')
      })
    ])
  }),
  'diagnostics.bundle.discard_upload': defineRoute({
    input: z.object({ bundleId: z.string().uuid() }).strict(),
    output: z.object({ status: z.enum(['busy', 'discarded', 'not_found']) })
  })
}
