import { createPopup, type PopupInjectedProps } from '@renderer/services/popup'

import { ConnectionCheckDialog } from './ConnectionCheckDialog'

type ConnectionCheckPopupProps = PopupInjectedProps<Record<string, never>>

function ConnectionCheckPopupContainer({ open, resolve }: ConnectionCheckPopupProps) {
  return <ConnectionCheckDialog open={open} onClose={() => resolve({})} />
}

const handle = createPopup<Record<string, never>, Record<string, never>>(ConnectionCheckPopupContainer, {
  dismissResult: {}
})
const ConnectionCheckPopup = { show: handle.show } as const

export default ConnectionCheckPopup
