import { Outlet, useLocation, useNavigate } from '@tanstack/react-router'
import { Search, Wrench } from 'iconoir-react'
import type { CSSProperties, FC, MouseEvent } from 'react'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { MenuDivider, MenuItem, MenuList, PageHeader, ScrollArea } from '@cherrystudio/ui'
import { BUILTIN_TOOLS_GROUP_KEY, settingsMenu } from '@renderer/components/settingsMenu'
import { useOptionalTabsContext } from '@renderer/hooks/tab'
import useMacTransparentWindow from '@renderer/hooks/useMacTransparentWindow'
import SettingsFocusScroll from '@renderer/pages/settings/settingsSearch/SettingsFocusScroll'
import SettingsFocusUrl from '@renderer/pages/settings/settingsSearch/SettingsFocusUrl'
import SettingsSearchBox from '@renderer/pages/settings/settingsSearch/SettingsSearchBox'
import { SettingsSearchDomIdsProvider } from '@renderer/pages/settings/settingsSearch/SettingsSearchDomIds'
import {
  settingsSubmenuDividerClassName,
  settingsSubmenuItemClassName,
  settingsSubmenuItemLabelClassName,
  settingsSubmenuListClassName,
  settingsSubmenuScrollClassName,
  settingsSubmenuSectionTitleClassName
} from '@renderer/pages/settings/settingsStyles'
import { openExternalWebsite } from '@renderer/services/website'
import { cn } from '@renderer/utils/style'
import { isSettingsPath } from '@shared/data/types/settingsPath'

const builtinTools = settingsMenu.filter((item) => item.groupKey === BUILTIN_TOOLS_GROUP_KEY)

const BLOCKING_OVERLAY_SELECTOR = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[role="combobox"][aria-expanded="true"]',
  '[data-slot="dialog-content"][data-state="open"]',
  '[data-slot="alert-dialog-content"][data-state="open"]',
  '[data-slot="drawer-content"][data-state="open"]',
  '[data-slot="sheet-content"][data-state="open"]',
  '[data-slot="popover-content"][data-state="open"]',
  '[data-slot="dropdown-menu-content"][data-state="open"]',
  '[data-slot="dropdown-menu-sub-content"][data-state="open"]',
  '[data-slot="select-content"][data-state="open"]',
  '[data-shortcut-recording="true"]',
  '[data-shortcut-recorder="true"]',
  '.ant-modal-wrap:not([style*="display: none"])',
  '.ant-drawer-open'
].join(', ')

function isVisibleOverlayElement(element: Element): boolean {
  return !element.closest('[hidden]') && element.getAttribute('aria-hidden') !== 'true'
}

function hasBlockingOverlayOpen(): boolean {
  for (const element of document.querySelectorAll(BLOCKING_OVERLAY_SELECTOR)) {
    if (isVisibleOverlayElement(element)) return true
  }
  for (const wrapper of document.querySelectorAll('[data-radix-popper-content-wrapper]')) {
    if (!isVisibleOverlayElement(wrapper)) continue
    const isTooltipOnly =
      wrapper.children.length > 0 &&
      Array.from(wrapper.children).every((child) => child.getAttribute('data-slot') === 'tooltip-content')
    if (!isTooltipOnly) return true
  }
  return false
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true
  if (target.isContentEditable) return true
  return target.closest('[contenteditable="true"], [contenteditable=""]') !== null
}

const SettingsPage: FC<{ onExit?: () => void }> = ({ onExit }) => {
  const location = useLocation()
  const navigate = useNavigate()
  const { pathname } = location
  const { t } = useTranslation()
  const tabsContext = useOptionalTabsContext()
  const isMacTransparentWindow = useMacTransparentWindow()
  const viewRef = useRef<HTMLDivElement>(null)
  // Anchor-lookup scope for SettingsFocusScroll (this tab's content column)
  const contentRef = useRef<HTMLDivElement>(null)
  // The full-width search field mounts only while a search session is active;
  // the quiet header icon opens it, leaving the search page collapses it back
  const [searchOpen, setSearchOpen] = useState(pathname === '/settings/search')
  useEffect(() => {
    setSearchOpen(pathname === '/settings/search')
  }, [pathname])

  const isSettingsTabActive = !tabsContext || (!!tabsContext.activeTab && isSettingsPath(tabsContext.activeTab.url))

  const exitSettings = useCallback(() => {
    if (onExit) {
      onExit()
      return
    }
    if (!tabsContext?.activeTab || !isSettingsPath(tabsContext.activeTab.url)) {
      return
    }
    const previousWorkspaceTab = tabsContext.tabs.reduce<(typeof tabsContext.tabs)[number] | undefined>(
      (latest, tab) => {
        if (isSettingsPath(tab.url)) return latest
        return !latest || (tab.lastAccessTime ?? 0) > (latest.lastAccessTime ?? 0) ? tab : latest
      },
      undefined
    )
    tabsContext.closeTabs([tabsContext.activeTab.id], previousWorkspaceTab?.id)
  }, [onExit, tabsContext])

  useEffect(() => {
    if (!isSettingsTabActive) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (viewRef.current?.closest('[hidden]') || document.fullscreenElement) return
      if (isEditableTarget(document.activeElement) || isEditableTarget(event.target)) return
      if (hasBlockingOverlayOpen()) return

      event.preventDefault()
      exitSettings()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [exitSettings, isSettingsTabActive])

  const isActive = (path: string) => pathname === path || pathname.startsWith(`${path}/`)
  const activeBuiltinTool = builtinTools.some((item) => isActive(item.route))
  const go = (path: string) => navigate({ to: path })

  const openExternalLink = (event: MouseEvent<HTMLDivElement>) => {
    if (event.type === 'auxclick' && event.button !== 1) return
    const anchor = (event.target as Element).closest<HTMLAnchorElement>('a[href]')
    if (!anchor || !/^https?:\/\//i.test(anchor.getAttribute('href') ?? '')) return
    event.preventDefault()
    event.stopPropagation()
    void openExternalWebsite(anchor.href)
  }

  return (
    <SettingsSearchDomIdsProvider>
      <div
        ref={viewRef}
        style={isMacTransparentWindow ? ({ '--settings-group-background': 'transparent' } as CSSProperties) : undefined}
        data-ui="settings.view"
        onClickCapture={openExternalLink}
        onAuxClickCapture={openExternalLink}
        className={cn(
          'flex min-h-0 flex-1 flex-col dark:[--settings-group-background:var(--background-subtle)]',
          isMacTransparentWindow ? 'bg-transparent' : 'bg-background'
        )}>
        <div className="flex min-h-0 flex-1 flex-row">
          <div
            data-ui="settings.navigation"
            className="flex min-h-0 w-(--settings-width) min-w-(--settings-width) flex-col border-r-[0.5px] border-border">
            {searchOpen ? (
              // Expanded: the field covers the whole header row at the standing
              // box's width; mt-2.5 top-aligns it with the provider column's
              // own search field (its searchRow rhythm)
              <div className="mt-2.5 mb-1 flex h-8 shrink-0 items-center px-2.5">
                <SettingsSearchBox onCollapse={() => setSearchOpen(false)} />
              </div>
            ) : (
              <PageHeader
                title={t('title.settings')}
                className="mt-2.5 mb-1"
                action={
                  <button
                    type="button"
                    aria-label={t('settings.search.placeholder')}
                    onClick={() => setSearchOpen(true)}
                    className="text-muted-foreground flex size-6 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-accent/40 hover:text-foreground">
                    <Search className="size-4" strokeWidth={1.65} />
                  </button>
                }
              />
            )}
            <ScrollArea className="min-h-0 flex-1 select-none">
              <MenuList className={settingsSubmenuListClassName}>
                {settingsMenu.map((item, index) => {
                  if (item.groupKey === BUILTIN_TOOLS_GROUP_KEY) {
                    if (item !== builtinTools[0]) return null
                    return (
                      <MenuItem
                        key={item.route}
                        className={settingsSubmenuItemClassName}
                        labelClassName={settingsSubmenuItemLabelClassName}
                        icon={<Wrench width={16} height={16} strokeWidth={1.65} />}
                        label={t(BUILTIN_TOOLS_GROUP_KEY)}
                        active={activeBuiltinTool}
                        onClick={() => go(item.route)}
                      />
                    )
                  }
                  const startsNewGroup = index > 0 && item.groupKey !== settingsMenu[index - 1].groupKey
                  return (
                    <Fragment key={item.route}>
                      {startsNewGroup && (
                        <>
                          <MenuDivider className={settingsSubmenuDividerClassName} />
                          {item.groupKey && (
                            <div className={settingsSubmenuSectionTitleClassName}>{t(item.groupKey)}</div>
                          )}
                        </>
                      )}
                      <MenuItem
                        className={settingsSubmenuItemClassName}
                        labelClassName={settingsSubmenuItemLabelClassName}
                        icon={item.icon}
                        label={t(item.titleKey)}
                        active={isActive(item.route)}
                        onClick={() => go(item.route)}
                      />
                    </Fragment>
                  )
                })}
              </MenuList>
            </ScrollArea>
          </div>
          <div className="flex h-full min-h-0 min-w-0 flex-1">
            {activeBuiltinTool && (
              <nav
                aria-label={t(BUILTIN_TOOLS_GROUP_KEY)}
                className={cn('flex flex-col', settingsSubmenuScrollClassName)}>
                <PageHeader title={t(BUILTIN_TOOLS_GROUP_KEY)} />
                <ScrollArea className="min-h-0 flex-1">
                  <MenuList className={settingsSubmenuListClassName}>
                    {builtinTools.map((tool) => (
                      <MenuItem
                        key={tool.route}
                        className={settingsSubmenuItemClassName}
                        labelClassName={settingsSubmenuItemLabelClassName}
                        icon={tool.icon}
                        label={t(tool.titleKey)}
                        active={isActive(tool.route)}
                        onClick={() => go(tool.route)}
                      />
                    ))}
                  </MenuList>
                </ScrollArea>
              </nav>
            )}
            <div
              ref={contentRef}
              data-ui="settings.content"
              className="flex min-h-0 min-w-0 flex-1 overflow-hidden text-foreground">
              <Outlet />
              <SettingsFocusUrl />
              <SettingsFocusScroll scopeRef={contentRef} />
            </div>
          </div>
        </div>
      </div>
    </SettingsSearchDomIdsProvider>
  )
}

export default SettingsPage
