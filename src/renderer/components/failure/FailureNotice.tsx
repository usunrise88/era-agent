import { ChevronRight, TriangleAlert, X } from 'lucide-react'
import { type MouseEvent, type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@cherrystudio/ui'
import { cn } from '@renderer/utils/style'
import { classifyFailure, type FailureKind, type FailureSource } from '@shared/utils/failure'

import {
  FAILURE_ACTION_LABEL_KEYS,
  type FailureActionId,
  failureActions,
  failureDetails,
  openFailureReport,
  runFailureAction
} from './failureActions'

export interface FailureNoticeProps {
  error?: unknown
  /** Overrides what `error` would be classified as. */
  kind?: FailureKind
  source?: FailureSource
  /** Overrides the kind's own words, e.g. a heading the caller already words better. */
  title?: ReactNode
  hint?: ReactNode
  details?: string
  retry?: () => void | Promise<void>
  providerId?: string
  chatTopicId?: string
  onDismiss?: (event: MouseEvent) => void
  /** Further controls beside the actions. */
  children?: ReactNode
  /** Shown under the original text, e.g. the way to every field of the error. */
  detailsFooter?: ReactNode
  className?: string
}

/** A failure in plain words: what happened, what to do, the original text and the way to a report. */
export function FailureNotice({
  error,
  kind,
  source,
  title,
  hint,
  details = error === undefined ? '' : failureDetails(error),
  retry,
  providerId,
  chatTopicId,
  onDismiss,
  children,
  detailsFooter,
  className
}: FailureNoticeProps) {
  const { t } = useTranslation()
  const [showDetails, setShowDetails] = useState(false)
  const [pending, setPending] = useState<FailureActionId | null>(null)
  const resolvedKind = kind ?? classifyFailure(error, source)
  const heading = title ?? t(`failure.${resolvedKind}.title`)

  const run = async (action: FailureActionId) => {
    setPending(action)
    try {
      await runFailureAction(action, { retry, providerId, signInFirst: resolvedKind === 'dialogist_signed_out' })
    } finally {
      setPending(null)
    }
  }

  return (
    <div
      role="alert"
      data-failure={resolvedKind}
      className={cn(
        'relative rounded-lg border border-border border-l-[3px] border-l-error-border px-3.5 py-3 text-left text-[13px]',
        className
      )}>
      {onDismiss && (
        <button
          type="button"
          aria-label={t('common.close')}
          className="absolute top-2 right-2 flex size-5.5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
          onClick={onDismiss}>
          <X size={14} aria-hidden />
        </button>
      )}
      <div className={cn('flex items-start gap-2', onDismiss && 'pr-6')}>
        <TriangleAlert size={15} className="lucide-custom mt-0.5 shrink-0 text-error" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="font-medium leading-5">{heading}</div>
          {hint !== null && (
            <div className="mt-0.5 text-muted-foreground text-xs leading-5 [overflow-wrap:anywhere] [&_a]:text-link">
              {hint ?? t(`failure.${resolvedKind}.hint`)}
            </div>
          )}
        </div>
      </div>
      <div className="mt-2.5 ml-5.75 flex flex-wrap items-center gap-2">
        {failureActions(resolvedKind, Boolean(retry)).map((action) => (
          <Button
            key={action}
            type="button"
            size="sm"
            variant="outline"
            loading={pending === action}
            disabled={pending !== null}
            onClick={() => void run(action)}>
            {t(FAILURE_ACTION_LABEL_KEYS[action])}
          </Button>
        ))}
        {children}
        <span className="ml-auto flex items-center gap-3 text-xs">
          {details && (
            <button
              type="button"
              aria-expanded={showDetails}
              className="inline-flex cursor-pointer items-center gap-0.5 text-muted-foreground hover:text-foreground"
              onClick={() => setShowDetails((shown) => !shown)}>
              <ChevronRight size={14} className={cn('transition-transform', showDetails && 'rotate-90')} aria-hidden />
              {t('common.detail')}
            </button>
          )}
          <button
            type="button"
            className="cursor-pointer text-link hover:underline"
            onClick={() => void openFailureReport(`${t(`failure.${resolvedKind}.title`)}\n${details}`, chatTopicId)}>
            {t('error_report.action')}
          </button>
        </span>
      </div>
      {showDetails && (
        <div className="mt-2 ml-5.75">
          <pre className="selectable m-0 max-h-48 overflow-auto rounded-md bg-muted px-2.5 py-2 font-mono text-[11px] leading-4 break-words whitespace-pre-wrap">
            {details}
          </pre>
          {detailsFooter}
        </div>
      )}
    </div>
  )
}
