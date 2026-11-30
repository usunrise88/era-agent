import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'

import { Button } from '@cherrystudio/ui'
import { PRODUCT_NAMES } from '@renderer/components/chat/messages/tools/mcp/dialogist/dialogistLabels'
import { PRODUCT_ICONS } from '@renderer/components/chat/messages/tools/mcp/dialogist/DialogistResultCard'
import { requestComposerPrefill } from '@renderer/components/composer/variants/shared/useComposerPrefill'
import { useMcpRuntimeStatus } from '@renderer/hooks/useMcpRuntimeStatus'
import { ipcApi } from '@renderer/ipc'
import { DIALOGIST_STARTERS, type DialogistStarterId } from '@shared/ai/dialogist'
import { getActiveBrand } from '@shared/utils/brand'

import { useDialogistAuthState } from './useDialogistAuth'

const QUESTION_KEYS: Record<DialogistStarterId, string> = {
  atlas_bases: 'agent.dialogist_starters.atlas_bases',
  atlas_contents: 'agent.dialogist_starters.atlas_contents',
  atlas_errors: 'agent.dialogist_starters.atlas_errors',
  atlas_topics: 'agent.dialogist_starters.atlas_topics',
  forge_agents: 'agent.dialogist_starters.forge_agents',
  forge_lint: 'agent.dialogist_starters.forge_lint',
  forge_robots: 'agent.dialogist_starters.forge_robots',
  forge_tools: 'agent.dialogist_starters.forge_tools',
  polygon_failures: 'agent.dialogist_starters.polygon_failures',
  polygon_runs: 'agent.dialogist_starters.polygon_runs',
  polygon_scenarios: 'agent.dialogist_starters.polygon_scenarios',
  polygon_suites: 'agent.dialogist_starters.polygon_suites',
  prism_busiest_robots: 'agent.dialogist_starters.prism_busiest_robots',
  prism_live: 'agent.dialogist_starters.prism_live',
  prism_outcomes: 'agent.dialogist_starters.prism_outcomes',
  prism_week: 'agent.dialogist_starters.prism_week',
  secondchain_calls_now: 'agent.dialogist_starters.secondchain_calls_now',
  secondchain_failed: 'agent.dialogist_starters.secondchain_failed',
  secondchain_health: 'agent.dialogist_starters.secondchain_health',
  secondchain_limits: 'agent.dialogist_starters.secondchain_limits'
}

/**
 * Questions offered in an empty chat of the provisioned Dialogist Agent, about the products its
 * connection may read. Main answers with none for any other Agent. Picking one fills the composer.
 */
export function DialogistStarters({ agentId, topicId }: { agentId: string; topicId: string }) {
  const { t } = useTranslation()
  const { data: auth } = useDialogistAuthState(getActiveBrand().features.dialogistAuth)
  // Keyed by person and organization: another one may have rights to other products.
  const { data, mutate } = useSWR(
    auth?.phase === 'signed-in'
      ? ['dialogist/starters', agentId, auth.provisioning?.profile.sub, auth.activeOrgId]
      : null,
    () => ipcApi.request('dialogist.starters.list', { agentId }),
    { revalidateOnFocus: false, shouldRetryOnError: false }
  )
  // Asked again when the server connects: right after a sign-in the first answer may precede that.
  // A server that keeps failing never gets here, so it is not asked in a loop.
  const connected = useMcpRuntimeStatus(data?.serverId ?? undefined, false).state === 'connected'
  useEffect(() => {
    if (connected) void mutate()
  }, [connected, mutate])
  const starters = DIALOGIST_STARTERS.filter((starter) => data?.starters.includes(starter.id))
  if (!starters.length) return null

  return (
    <ul
      data-testid="dialogist-starters"
      aria-label={t('agent.dialogist_starters.label')}
      // Scrolls in a short window rather than pushing the greeting out of view.
      className="pointer-events-auto relative z-10 m-0 mt-3 grid min-h-0 w-full max-w-2xl list-none grid-cols-[repeat(auto-fit,minmax(14rem,1fr))] content-start gap-2 overflow-y-auto p-0.5 text-left">
      {starters.map((starter) => {
        const Icon = PRODUCT_ICONS[starter.product]
        const question = t(QUESTION_KEYS[starter.id])
        return (
          <li key={starter.id} className="flex">
            <Button
              variant="outline"
              className="h-auto w-full min-w-0 justify-start gap-2.5 whitespace-normal rounded-xl border-border bg-card px-3 py-2 text-left font-normal text-card-foreground"
              onClick={() => requestComposerPrefill(topicId, question)}>
              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-muted text-foreground">
                <Icon aria-hidden className="size-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-[13px] leading-[1.125rem]">{question}</span>
                <span className="block text-muted-foreground text-xs">{PRODUCT_NAMES[starter.product]}</span>
              </span>
            </Button>
          </li>
        )
      })}
    </ul>
  )
}
