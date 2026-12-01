import type { RefObject } from 'react'
import { useEffectEvent, useLayoutEffect } from 'react'

import type { ComposerSurfaceActions } from '@renderer/components/composer/ComposerSurface'
import { useCurrentTabId } from '@renderer/hooks/tab'
import { type ComposerRequest, composerRequestService } from '@renderer/services/ComposerRequestService'

import { useComposerLayerActive } from '../../ComposerContext'

type RequestActions = Pick<ComposerSurfaceActions, 'appendText' | 'focus' | 'getDraft' | 'replaceDraft'>

/**
 * Offers this composer to whatever prepares requests for the conversation `topicId`. A request goes
 * after what is already typed and is never sent.
 */
export function useComposerRequestDestination(
  actionsRef: RefObject<RequestActions>,
  topicId: string,
  enabled: boolean
): void {
  const layerActive = useComposerLayerActive()
  const tabId = useCurrentTabId()

  const accept = useEffectEvent(({ text, chip }: ComposerRequest) => {
    const actions = actionsRef.current
    let added = actions.appendText(text, chip)
    // Until the editor has loaded only an empty composer is shown, which takes a whole draft.
    if (!added && !actions.getDraft().text) {
      added = actions.replaceDraft({ text, tokens: chip ? [chip] : [] }, { emitUpdate: true })
    }
    if (added) actions.focus('end')
    return added
  })

  useLayoutEffect(() => {
    if (!enabled || !layerActive) return
    return composerRequestService.register(tabId, topicId, (request) => accept(request))
  }, [enabled, layerActive, tabId, topicId])
}
