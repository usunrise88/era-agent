import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { InputGroup, InputGroupInput } from '@cherrystudio/ui'
import { useProvider } from '@renderer/hooks/useProvider'
import { toast } from '@renderer/services/toast'
import { getProjectScopedPreset, type ProjectScopedPreset } from '@shared/data/presets/russianProviders'

import ProviderField from '../primitives/ProviderField'
import { fieldClasses } from '../primitives/ProviderSettingsPrimitives'

const PROJECT_FIELD_KEYS: Record<ProjectScopedPreset, { label: string; help: string }> = {
  yandex: { label: 'settings.provider.project.yandex.label', help: 'settings.provider.project.yandex.help' },
  mws: { label: 'settings.provider.project.mws.label', help: 'settings.provider.project.mws.help' }
}

interface ProjectInputProps {
  preset: ProjectScopedPreset
  value: string
  disabled?: boolean
  onChange: (value: string) => void
  onBlur?: () => void
}

/** The Yandex folder or MWS project, asked for apart from the key and the address. */
export function ProjectInput({ preset, value, disabled, onChange, onBlur }: ProjectInputProps) {
  const { t } = useTranslation()
  const helpId = useId()
  const label = t(PROJECT_FIELD_KEYS[preset].label)

  return (
    <ProviderField
      title={label}
      titleClassName="text-foreground"
      help={
        <div id={helpId} className="text-[12px] leading-[1.35] text-muted-foreground">
          {t(PROJECT_FIELD_KEYS[preset].help)}
        </div>
      }>
      <InputGroup className={fieldClasses.inputGroupBlock}>
        <InputGroupInput
          className={fieldClasses.input}
          value={value}
          disabled={disabled}
          aria-label={label}
          aria-describedby={helpId}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
        />
      </InputGroup>
    </ProviderField>
  )
}

export default function ProviderProjectField({ providerId }: { providerId: string }) {
  const { t } = useTranslation()
  const { provider, updateProvider } = useProvider(providerId)
  const [draft, setDraft] = useState<string | null>(null)
  const preset = provider && getProjectScopedPreset(provider)
  if (!preset) return null

  const saved = provider.settings.projectId ?? ''

  const commit = async () => {
    if (draft === null) return
    const projectId = draft.trim()
    try {
      if (projectId !== saved) await updateProvider({ providerSettings: { projectId: projectId || null } })
      setDraft(null)
    } catch {
      toast.error(t('settings.provider.save_failed'))
    }
  }

  return <ProjectInput preset={preset} value={draft ?? saved} onChange={setDraft} onBlur={() => void commit()} />
}
