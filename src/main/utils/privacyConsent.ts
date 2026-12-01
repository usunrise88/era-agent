import { getActiveBrand } from '@shared/utils/brand'
import { LATEST_PRIVACY_POLICY_VERSION } from '@shared/utils/constants'

/**
 * Whether the user consented to data collection **under the current policy**.
 * Every uploader (analytics, crash reporting) must gate on this one predicate so
 * a policy bump revokes them all together. A brand without Cherry's services never consents,
 * whatever an earlier version saved.
 */
export function isDataCollectionConsented(enabled: boolean, policyVersion: string): boolean {
  return getActiveBrand().features.cherryServices && enabled && policyVersion === LATEST_PRIVACY_POLICY_VERSION
}
