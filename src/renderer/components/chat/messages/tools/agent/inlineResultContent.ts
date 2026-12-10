import type { McpToolResponse, NormalToolResponse } from '@renderer/types/mcpTool'

import { getAgentConfigToolKind } from './agentConfigTool'
import { getAgentNavigateResult, isAgentNavigateResponse } from './navigateResult'
import {
  getPrepareDiagnosticReportResult,
  isPrepareDiagnosticReportToolResponse
} from './prepareDiagnosticReportResult'
import { getResourceIdentityResult } from './resourceIdentityResult'
import { getScheduledTaskResult, isTaskWriteToolResponse } from './scheduledTaskResult'

/** Decided from the call alone, before a deferred output loads. */
export function mayHaveInlineResult(toolResponse: McpToolResponse | NormalToolResponse): boolean {
  return (
    isAgentNavigateResponse(toolResponse) ||
    isPrepareDiagnosticReportToolResponse(toolResponse) ||
    !!getAgentConfigToolKind(toolResponse) ||
    isTaskWriteToolResponse(toolResponse)
  )
}

/** What the card of `agentInlineResultPresentationRegistry` for this response shows and opens. */
export function getInlineResultContent(toolResponse: McpToolResponse | NormalToolResponse): unknown {
  const navigate = getAgentNavigateResult(toolResponse)
  if (navigate) return { navigate: navigate.input }
  // The text is fixed, but the review button opens this very description.
  const report = getPrepareDiagnosticReportResult(toolResponse)
  if (report) return { report }
  const identity = getResourceIdentityResult(toolResponse)
  if (identity) return { identity }
  // The card draws the task as it is now, so only the task matters.
  const task = getScheduledTaskResult(toolResponse)
  return task && { task: task.taskId }
}
