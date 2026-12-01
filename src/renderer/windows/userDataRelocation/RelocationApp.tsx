import { CircleCheck, Loader2, XCircle } from 'lucide-react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@cherrystudio/ui'
import { getBrandAssets } from '@renderer/components/brand/brandAssets'
import { getActiveBrandId } from '@shared/utils/brand'

import { useRelocationProgress } from './hooks/useRelocationProgress'

const RelocationApp = () => {
  const { t } = useTranslation()
  const { progress, restart } = useRelocationProgress()
  const stage = progress?.stage
  // The brand's own move brings main's texts and wears its theme; a relocation keeps the plain one.
  const texts = progress?.screen
  useEffect(() => {
    if (!texts) return
    const root = document.documentElement
    root.setAttribute('data-brand', getActiveBrandId())
    root.classList.toggle('dark', window.matchMedia('(prefers-color-scheme: dark)').matches)
  }, [texts])

  return (
    <div className="flex h-screen w-screen flex-col bg-background text-foreground">
      <header className="relative flex h-11 shrink-0 items-center justify-center gap-2 border-b border-border [-webkit-app-region:drag]">
        {texts && <img src={getBrandAssets().appIcon} alt="" className="size-5 rounded" />}
        <h1 className="text-sm font-medium text-foreground">{texts?.title ?? t('relocation.title')}</h1>
      </header>

      <main className="flex min-h-0 flex-1 justify-center px-8 py-6 [-webkit-app-region:no-drag]">
        <div className="flex h-full w-full max-w-[420px] flex-col">
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4">
            {!progress && <Spinner label={t('relocation.preparing')} />}
            {stage === 'preparing' && <Spinner label={texts?.preparing ?? t('relocation.preparing')} />}
            {stage === 'copying' && progress && (
              <Copying
                label={texts?.copying ?? t('relocation.copying')}
                copied={progress.bytesCopied}
                total={progress.bytesTotal}
              />
            )}
            {stage === 'committing' && <Spinner label={texts?.committing ?? t('relocation.committing')} />}
            {stage === 'completed' && (
              <Completion
                title={t('relocation.completed.title')}
                description={t('relocation.completed.description')}
                buttonLabel={t('relocation.restart_success')}
                onRestart={restart}
              />
            )}
            {stage === 'failed' && (
              <Failure
                title={texts?.failedTitle ?? t('relocation.failed.title')}
                description={texts?.failedDescription ?? t('relocation.failed.description')}
                buttonLabel={texts?.continueLabel ?? t('relocation.restart_failure')}
                error={progress?.error}
                onRestart={restart}
              />
            )}
          </div>

          {progress && (
            <Paths
              fromLabel={texts?.from ?? t('relocation.from')}
              toLabel={texts?.to ?? t('relocation.to')}
              from={progress.from}
              to={progress.to}
            />
          )}
        </div>
      </main>
    </div>
  )
}

const Spinner = ({ label }: { label: string }) => (
  <div className="flex flex-col items-center gap-3 text-center">
    <Loader2 className="animate-spin text-foreground-tertiary" size={28} />
    <p className="text-sm text-muted-foreground">{label}</p>
  </div>
)

const Copying = ({ label, copied, total }: { label: string; copied: number; total: number }) => {
  const hasTotal = total > 0
  const percent = hasTotal ? Math.min(100, Math.max(0, Math.round((copied / total) * 100))) : 0

  return (
    <div className="flex w-full max-w-[360px] flex-col items-center gap-3">
      <p className="text-center text-sm text-muted-foreground">{label}</p>
      <div className="h-2 w-full overflow-hidden rounded-full bg-border">
        {hasTotal ? (
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-200"
            style={{ width: `${percent}%` }}
          />
        ) : (
          <div className="h-full w-1/3 animate-pulse rounded-full bg-primary" />
        )}
      </div>
      <span className="min-h-4 text-xs text-foreground-tertiary">{hasTotal ? `${percent}%` : ''}</span>
    </div>
  )
}

const Failure = ({
  title,
  description,
  buttonLabel,
  error,
  onRestart
}: {
  title: string
  description: string
  buttonLabel: string
  error?: string
  onRestart: () => void
}) => (
  <div className="flex w-full flex-col items-center gap-3 text-center">
    <XCircle className="text-destructive" size={40} />
    <h2 className="text-base font-semibold text-foreground">{title}</h2>
    <p className="text-sm text-muted-foreground">{description}</p>
    {error && (
      <pre className="max-h-24 w-full overflow-auto rounded border border-border bg-background-subtle px-3 py-2 text-left text-xs break-words whitespace-pre-wrap text-foreground-tertiary">
        {error}
      </pre>
    )}
    <Button onClick={onRestart} className="mt-2 w-full">
      {buttonLabel}
    </Button>
  </div>
)

const Completion = ({
  title,
  description,
  buttonLabel,
  onRestart
}: {
  title: string
  description: string
  buttonLabel: string
  onRestart: () => void
}) => (
  <div className="flex w-full flex-col items-center gap-3 text-center">
    <CircleCheck className="text-success" size={40} />
    <h2 className="text-base font-semibold text-foreground">{title}</h2>
    <p className="text-sm text-muted-foreground">{description}</p>
    <Button onClick={onRestart} className="mt-2 w-full">
      {buttonLabel}
    </Button>
  </div>
)

const Paths = ({ fromLabel, toLabel, from, to }: { fromLabel: string; toLabel: string; from: string; to: string }) => (
  <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4 text-xs">
    <PathRow label={fromLabel} value={from} />
    <PathRow label={toLabel} value={to} />
  </div>
)

const PathRow = ({ label, value }: { label: string; value: string }) => (
  <div className="flex flex-col gap-0.5">
    <span className="font-medium text-muted-foreground">{label}</span>
    <span className="break-all text-foreground-tertiary">{value}</span>
  </div>
)

export default RelocationApp
