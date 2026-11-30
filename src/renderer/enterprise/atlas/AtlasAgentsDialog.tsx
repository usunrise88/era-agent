import { Refresh } from 'iconoir-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Skeleton
} from '@cherrystudio/ui'
import { ResourceAvatar } from '@renderer/components/chat/messages/tools/agent'
import { useAgents, useUpdateAgent } from '@renderer/hooks/agent/useAgent'
import { BUILTIN_AGENT_ROLE, isSealedBuiltinAgentRole } from '@shared/ai/builtinAgent'
import type { AgentEntity } from '@shared/data/api/schemas/agents'

export interface AtlasAgentsDialogProps {
  open: boolean
  base: { id: string; name: string }
  onOpenChange: (open: boolean) => void
}

/** Which Agents search a knowledge base. Each checkbox is saved as it changes. */
export function AtlasAgentsDialog({ open, base, onOpenChange }: AtlasAgentsDialogProps) {
  const { t } = useTranslation()
  const { agents, isLoading, error } = useAgents({ enabled: open })
  const { updateAgent } = useUpdateAgent()
  // One save at a time: the update hook shares its state between calls.
  const [saving, setSaving] = useState<string>()
  // Sealed system Agents work only with what they ship with.
  const listed = agents.filter((agent) => !isSealedBuiltinAgentRole(agent.configuration?.builtin_role))

  const setConnected = async (agent: AgentEntity, connected: boolean) => {
    const ids = new Set(agent.knowledgeBaseIds)
    if (connected) ids.add(base.id)
    else ids.delete(base.id)
    setSaving(agent.id)
    // A failure is shown by the update itself and leaves the checkbox as it was.
    await updateAgent({ id: agent.id, knowledgeBaseIds: [...ids] }, { showSuccessToast: false })
    setSaving(undefined)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>{t('atlas.agents.title')}</DialogTitle>
          <DialogDescription>{t('atlas.agents.description', { name: base.name })}</DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div role="status" aria-label={t('common.loading')} className="space-y-2">
            <Skeleton className="h-10 w-full rounded-lg" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        ) : error ? (
          <p role="alert" className="py-4 text-destructive text-sm">
            {t('atlas.agents.load_failed')}
          </p>
        ) : listed.length === 0 ? (
          <p className="py-4 text-muted-foreground text-sm">{t('atlas.agents.empty')}</p>
        ) : (
          <ul className="m-0 max-h-80 list-none overflow-y-auto rounded-xl border border-border bg-card p-0">
            {listed.map((agent) => {
              // The General Agent searches every base without a binding.
              const all = agent.configuration?.builtin_role === BUILTIN_AGENT_ROLE.ASSISTANT
              return (
                <li key={agent.id} className="border-border-subtle border-t first:border-t-0">
                  <label className="flex cursor-pointer items-center gap-2.5 px-3.5 py-2 has-[:disabled]:cursor-default">
                    <Checkbox
                      aria-label={agent.name}
                      checked={all || !!agent.knowledgeBaseIds?.includes(base.id)}
                      disabled={all || !!saving}
                      onCheckedChange={(checked) => void setConnected(agent, checked === true)}
                    />
                    <ResourceAvatar
                      kind="agent"
                      emoji={agent.configuration?.avatar ?? ''}
                      avatarSrc={agent.avatarSrc}
                      size={28}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-sm">{agent.name}</span>
                      {all && (
                        <span className="block text-muted-foreground text-xs">{t('atlas.agents.all_bases')}</span>
                      )}
                    </span>
                    {saving === agent.id && (
                      <Refresh className="size-3.5 animate-spin text-muted-foreground" aria-hidden />
                    )}
                  </label>
                </li>
              )
            })}
          </ul>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
