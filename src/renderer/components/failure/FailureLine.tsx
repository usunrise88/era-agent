import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@renderer/utils/style'

import { openFailureReport } from './failureActions'

/** A failure inside a list row: what happened, what to do, the original text and the report. */
export function FailureLine({
  title,
  hint,
  details,
  className
}: {
  title: string
  hint?: string
  details?: string
  className?: string
}) {
  const { t } = useTranslation()
  const [showDetails, setShowDetails] = useState(false)

  return (
    <div role="alert" className={cn('min-w-0 text-left text-xs leading-5 [overflow-wrap:anywhere]', className)}>
      <div className="text-destructive">{title}</div>
      {hint && <div className="text-muted-foreground">{hint}</div>}
      <div className="flex flex-wrap items-center gap-3">
        {details && (
          <button
            type="button"
            aria-expanded={showDetails}
            className="cursor-pointer text-muted-foreground hover:text-foreground"
            onClick={() => setShowDetails((shown) => !shown)}>
            {t('common.detail')}
          </button>
        )}
        <button
          type="button"
          className="cursor-pointer text-link hover:underline"
          onClick={() => void openFailureReport([title, details].filter(Boolean).join('\n'))}>
          {t('error_report.action')}
        </button>
      </div>
      {showDetails && (
        <pre className="selectable m-0 max-h-32 overflow-auto rounded-md bg-muted px-2.5 py-2 font-mono text-[11px] leading-4 break-words whitespace-pre-wrap">
          {details}
        </pre>
      )}
    </div>
  )
}
