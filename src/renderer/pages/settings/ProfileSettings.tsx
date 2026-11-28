import { AccountSignOutButton } from '@renderer/components/AccountSignOutButton'
import { SettingsContentColumn } from '@renderer/components/SettingsPrimitives'
import { UserProfileEditor } from '@renderer/components/UserProfileEditor'
import { DialogistProfilePanel } from '@renderer/enterprise/dialogist/DialogistProfilePanel'
import { getActiveBrand } from '@shared/utils/brand'

import { SubscriptionSettings } from './SubscriptionSettings'

export function ProfileSettings() {
  if (getActiveBrand().features.dialogistAuth) {
    return (
      <SettingsContentColumn>
        <div id="setting-profile-profile">
          <DialogistProfilePanel />
        </div>
      </SettingsContentColumn>
    )
  }

  return (
    <SettingsContentColumn>
      <div className="space-y-6">
        <div id="setting-profile-profile">
          <UserProfileEditor />
        </div>
        <SubscriptionSettings />
        <AccountSignOutButton />
      </div>
    </SettingsContentColumn>
  )
}
