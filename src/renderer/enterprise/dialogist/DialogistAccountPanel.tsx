import { Building2, ExternalLink, LogIn, Settings } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Avatar, AvatarFallback, AvatarImage, Button, ColFlex, EmojiAvatar } from '@cherrystudio/ui'
import { usePreference } from '@data/hooks/usePreference'
import { NeutralAvatarGlyph } from '@renderer/components/Avatar/AvatarGlyph'
import { CommandShortcut } from '@renderer/components/command'
import { AppearanceMenu } from '@renderer/components/layout/AppearanceMenu'
import { NotificationCenterButton } from '@renderer/components/NotificationCenter'
import useAvatar from '@renderer/hooks/useAvatar'
import { openSettingsTab } from '@renderer/services/mainWindowNavigation'
import { openExternalWebsite } from '@renderer/services/website'
import { isEmoji } from '@renderer/utils/naming'

import { getInitials, useDialogistAuth } from './useDialogistAuth'

export function DialogistAccountPanel({
  onRequestClose,
  onNotificationsOpen,
  children
}: {
  onRequestClose?: () => void
  onNotificationsOpen?: () => void
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const [userName] = usePreference('app.user.name')
  const avatar = useAvatar()
  const { state, pendingAction, isAuthorizing, login, cancelLogin } = useDialogistAuth(true)

  const isSignedIn = state?.phase === 'signed-in'
  const profile = state?.provisioning?.profile
  const activeOrg = profile?.active_org
  const displayName = (isSignedIn ? profile?.name || profile?.email : null) || userName || t('settings.profile.title')
  const subtitle = isSignedIn
    ? activeOrg
      ? `${activeOrg.name} · ${activeOrg.role}`
      : profile?.email || state?.issuerUrl
    : isAuthorizing
      ? t('dialogist.auth.signing_in')
      : t('dialogist.auth.not_signed_in')
  const portalUrl = state?.provisioning?.installation.portal_url || state?.issuerUrl || 'https://id.dialogist.cc'

  const handleOpenProfile = () => {
    onRequestClose?.()
    openSettingsTab('/settings/profile')
  }

  const handleOpenSettings = () => {
    onRequestClose?.()
    openSettingsTab()
  }

  return (
    <ColFlex className="w-56 p-1.5">
      <ColFlex className="pb-1">
        <Button
          type="button"
          variant="ghost"
          aria-label={t('settings.profile.title')}
          className="h-auto min-h-9 w-full items-center justify-start gap-2 px-2 py-1 text-left"
          onClick={handleOpenProfile}
          size="sm">
          <span className="flex w-4 shrink-0 items-center justify-center">
            {isSignedIn ? (
              <Avatar className="size-5 shrink-0 rounded-full border border-border bg-muted">
                <AvatarFallback className="bg-muted font-medium text-[10px] text-foreground">
                  {getInitials(profile?.name, profile?.email)}
                </AvatarFallback>
              </Avatar>
            ) : isEmoji(avatar) ? (
              <EmojiAvatar size={20} fontSize={12} className="shrink-0">
                <NeutralAvatarGlyph value={avatar} size={13} />
              </EmojiAvatar>
            ) : (
              <Avatar className="size-5 shrink-0 rounded-full">
                <AvatarImage src={avatar} className="object-cover" />
              </Avatar>
            )}
          </span>
          <ColFlex className="min-w-0 flex-1 gap-0">
            <span className="truncate font-medium text-[13px] text-foreground leading-[18px]">{displayName}</span>
            {subtitle && subtitle !== displayName ? (
              <span className="truncate text-muted-foreground text-xs leading-4">{subtitle}</span>
            ) : null}
          </ColFlex>
        </Button>
      </ColFlex>
      <ColFlex className="border-border-subtle gap-0.5 border-t py-1">
        {isSignedIn && activeOrg ? (
          <Button
            type="button"
            className="h-8 min-h-8 w-full justify-start gap-2 rounded-md bg-transparent px-2 py-0 text-[13px] text-foreground leading-5"
            onClick={handleOpenProfile}
            size="sm"
            variant="ghost">
            <Building2 className="!text-muted-foreground size-4 shrink-0" aria-hidden />
            <span className="truncate">{activeOrg.name}</span>
          </Button>
        ) : null}
        <NotificationCenterButton
          onRequestClose={() => {
            onNotificationsOpen?.()
            onRequestClose?.()
          }}
        />
        <AppearanceMenu onRequestClose={onRequestClose} />
        {children}
        {isSignedIn ? (
          <Button
            type="button"
            className="h-8 min-h-8 w-full justify-start gap-2 rounded-md bg-transparent px-2 py-0 text-[13px] text-foreground leading-5"
            onClick={() => {
              onRequestClose?.()
              void openExternalWebsite(portalUrl)
            }}
            size="sm"
            variant="ghost">
            <ExternalLink className="!text-muted-foreground size-4 shrink-0" aria-hidden />
            <span className="truncate">{t('dialogist.profile.open_portal')}</span>
          </Button>
        ) : isAuthorizing ? (
          <Button
            type="button"
            className="h-8 min-h-8 w-full justify-start gap-2 rounded-md bg-transparent px-2 py-0 text-[13px] text-foreground leading-5"
            disabled={pendingAction === 'cancel'}
            onClick={() => void cancelLogin()}
            size="sm"
            variant="ghost">
            {t('common.cancel')}
          </Button>
        ) : (
          <Button
            type="button"
            className="h-8 min-h-8 w-full justify-start gap-2 rounded-md bg-transparent px-2 py-0 text-[13px] text-foreground leading-5"
            loading={isAuthorizing}
            onClick={() => void login()}
            size="sm"
            variant="ghost">
            <LogIn className="!text-muted-foreground size-4 shrink-0" aria-hidden />
            {t('dialogist.auth.sign_in_button')}
          </Button>
        )}
      </ColFlex>
      <ColFlex className="border-border-subtle border-t pt-1">
        <Button
          className="h-8 min-h-8 w-full justify-start gap-2 rounded-md bg-transparent px-2 py-0 text-[13px] text-foreground leading-5"
          onClick={handleOpenSettings}
          size="sm"
          variant="ghost">
          <Settings className="!text-muted-foreground size-4" aria-hidden />
          <span className="min-w-0 flex-1 text-left">{t('common.settings')}</span>
          <CommandShortcut
            command="app.settings.open"
            className="ml-auto h-auto min-w-0 rounded-none bg-transparent p-0 text-[13px] shadow-none"
          />
        </Button>
      </ColFlex>
    </ColFlex>
  )
}
