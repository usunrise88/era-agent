import { EmojiIcon } from '@cherrystudio/ui'
import { AssistantAvatarImage } from '@renderer/components/Avatar/AssistantAvatarImage'
import { BrandEmptyChatBackdrop } from '@renderer/components/brand/BrandEmptyChatBackdrop'
import { BrandWordmark } from '@renderer/components/brand/BrandLogo'
import { useChatBottomOverlayInset } from '@renderer/components/chat/layout/ChatViewportInsetContext'
import { useTheme } from '@renderer/hooks/useTheme'
import { isEmoji } from '@renderer/utils/naming'
import { cn } from '@renderer/utils/style'
import { ThemeMode } from '@shared/data/preference/preferenceTypes'
import { getActiveBrand } from '@shared/utils/brand'

export interface ConversationGreetingProps {
  /** Assistant / agent avatar — an emoji glyph or an image URL. */
  avatar?: string
  /** Saved emoji shown when an image `avatar` fails to load. */
  fallbackEmoji?: string
  title: string
}

/**
 * Welcome state for an empty conversation (chat or agent session).
 *
 * Deliberately distinct from `EmptyState` (no-data): this is an invitation to
 * begin, so it leads with the active brand identity / assistant avatar and a
 * warm greeting rather than a muted "no results" glyph. Centered within the
 * space above the docked composer via the bottom-overlay inset, so it reads as
 * connected to the input.
 */
export function ConversationGreeting({ avatar, fallbackEmoji, title }: ConversationGreetingProps) {
  const inset = useChatBottomOverlayInset()
  const { theme } = useTheme()
  const brand = getActiveBrand()
  const hasVideoBackdrop = brand.hasVideoBackdrop
  const isDark = theme === ThemeMode.dark

  return (
    <div
      data-testid="conversation-greeting"
      className={cn(
        'relative flex h-full w-full flex-col items-center overflow-hidden px-6 text-center',
        hasVideoBackdrop ? 'justify-end pb-6' : 'justify-center'
      )}
      style={{
        paddingBottom: hasVideoBackdrop ? (inset?.contentBottomPadding ?? 120) + 18 : (inset?.contentBottomPadding ?? 0)
      }}>
      {hasVideoBackdrop && <BrandEmptyChatBackdrop />}

      <div
        className={cn(
          'relative z-10 flex max-w-lg flex-col items-center gap-2.5',
          hasVideoBackdrop &&
            (isDark
              ? 'rounded-2xl border border-white/12 bg-[#0D1124]/72 px-7 py-4 shadow-2xl backdrop-blur-md'
              : 'rounded-2xl border border-[#E6E9F0] bg-white/86 px-7 py-4 shadow-md backdrop-blur-md')
        )}>
        {brand.id === 'era' ? (
          <>
            <div className="flex items-center gap-2.5">
              {avatar &&
                (isEmoji(avatar) ? (
                  <EmojiIcon emoji={avatar} size={22} />
                ) : (
                  <AssistantAvatarImage
                    src={avatar}
                    alt=""
                    size={26}
                    className="rounded-full object-cover"
                    fallback={<EmojiIcon emoji={fallbackEmoji || '🤖'} size={22} />}
                  />
                ))}
              <BrandWordmark markHeight={22} className="order-first" />
            </div>
            <h2 className={cn('m-0 text-sm font-medium', isDark ? 'text-[#E2E6F5]' : 'text-[#0E212C]')}>{title}</h2>
          </>
        ) : (
          <>
            {avatar &&
              (isEmoji(avatar) ? (
                <EmojiIcon emoji={avatar} size={48} />
              ) : (
                <AssistantAvatarImage
                  src={avatar}
                  alt=""
                  size={48}
                  className="rounded-full object-cover"
                  fallback={<EmojiIcon emoji={fallbackEmoji || '🤖'} size={48} />}
                />
              ))}
            <h2 className="m-0 text-lg font-medium text-foreground">{title}</h2>
          </>
        )}
      </div>
    </div>
  )
}

export default ConversationGreeting
