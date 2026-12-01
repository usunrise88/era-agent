import { createPopup, type PopupInjectedProps } from '@renderer/services/popup'

import { AtlasAgentsDialog } from './AtlasAgentsDialog'

type Base = { id: string; name: string }

const AgentsPopup = createPopup<{ base: Base }, void>(
  ({ base, open, resolve }: { base: Base } & PopupInjectedProps<void>) => (
    <AtlasAgentsDialog open={open} base={base} onOpenChange={(next) => !next && resolve()} />
  )
)

/** "Connect to Agent" of a base, opened from outside the knowledge page. */
export const showAtlasAgentsDialog = (base: Base) => AgentsPopup.show({ base })
