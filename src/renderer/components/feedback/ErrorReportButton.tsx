import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@cherrystudio/ui'
import { getActiveBrand } from '@shared/utils/brand'

// Crash screens load in every window, so the dialog is fetched only when asked for.
const ErrorReportDialog = lazy(async () => ({ default: (await import('./ErrorReportDialog')).ErrorReportDialog }))

/** The way to a report from a crash screen; builds with Cherry's services report from the Help menu. */
export function ErrorReportButton() {
  const { t } = useTranslation(undefined, { useSuspense: false })
  const [open, setOpen] = useState(false)
  if (getActiveBrand().features.cherryServices) return null

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {t('error_report.action')}
      </Button>
      {open && (
        <Suspense fallback={null}>
          <ErrorReportDialog open onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  )
}
