import {
  ArrowUpRight,
  BookOpen,
  Bot,
  ChartColumn,
  CircleAlert,
  CircleUserRound,
  FlaskConical,
  type LucideIcon,
  Phone
} from 'lucide-react'
import { type FC, type ReactNode, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import {
  Badge,
  Button,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@cherrystudio/ui'
import { useMessageDisclosureState } from '@renderer/components/chat/messages/hooks/useMessageDisclosureState'
import ChatMarkdown from '@renderer/components/chat/messages/markdown/ChatMarkdown'
import { useOptionalMessageListActions } from '@renderer/components/chat/messages/MessageListProvider'
import type { Citation } from '@renderer/types/message'
import { cn } from '@renderer/utils/style'
import type {
  DialogistBlock,
  DialogistCard,
  DialogistProduct,
  DialogistRow,
  DialogistSource,
  DialogistView
} from '@shared/ai/dialogist'

import {
  cardTitle,
  type DialogistErrorKind,
  ERROR_KEYS,
  formatFact,
  formatLabel,
  formatNumber,
  formatPeriod,
  formatTitle,
  formatUnit,
  PRODUCT_NAMES,
  type StatusTone,
  statusView,
  VIEW_KEYS
} from './dialogistLabels'

export const PRODUCT_ICONS: Record<DialogistProduct, LucideIcon> = {
  atlas: BookOpen,
  forge: Bot,
  platform: CircleUserRound,
  polygon: FlaskConical,
  prism: ChartColumn,
  secondchain: Phone
}

/** Status badges pair a subtle fill with its own foreground; both themes hold 4.5:1 (see the tests). */
export const TONE_CLASSES: Record<StatusTone, string> = {
  ok: 'bg-success-subtle text-success-subtle-foreground',
  warn: 'bg-warning-subtle text-warning-subtle-foreground',
  error: 'bg-error-subtle text-error-subtle-foreground',
  idle: 'bg-muted text-muted-foreground'
}

const COLLAPSED = { rows: 5, passages: 3, table: 8, sources: 4 }

const SectionClass = 'border-border-subtle border-t first:border-t-0'
const FootnoteClass = 'text-muted-foreground text-xs'

interface Scope {
  /** Stable identity of this card within its message, so "show all" survives list virtualization. */
  id: string
  messageId: string
}

const CardLink: FC<{ href: string; children: ReactNode; className?: string }> = ({ href, children, className }) => {
  const actions = useOptionalMessageListActions()
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={cn('text-link underline-offset-2 hover:underline focus-visible:underline', className)}
      onClick={(event) => {
        if (actions?.openDialogistProductUrl?.(href)) {
          event.preventDefault()
          return
        }
        if (!actions?.openExternalUrl) return
        event.preventDefault()
        void actions.openExternalUrl(href)
      }}>
      {children}
    </a>
  )
}

const Shell: FC<{
  product: DialogistProduct
  view: DialogistView
  title: string
  subtitle?: string
  productUrl?: string
  icon?: LucideIcon
  busy?: boolean
  children?: ReactNode
}> = ({ product, view, title, subtitle, productUrl, icon, busy, children }) => {
  const { t } = useTranslation()
  const Icon = icon ?? PRODUCT_ICONS[product]
  return (
    <section
      data-testid="dialogist-card"
      data-product={product}
      data-view={view}
      aria-label={title}
      aria-busy={busy || undefined}
      className="my-1 w-full min-w-0 max-w-2xl overflow-hidden rounded-xl border border-border bg-card text-card-foreground">
      <header className="flex min-w-0 items-center gap-2.5 px-3.5 py-2.5">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-muted text-foreground">
          <Icon aria-hidden className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-[13.5px] leading-5">{title}</div>
          {subtitle && <div className="break-words text-muted-foreground text-xs">{subtitle}</div>}
        </div>
        {productUrl && (
          <CardLink href={productUrl} className="flex shrink-0 items-center gap-0.5 text-xs">
            <span className="max-[420px]:sr-only">
              {t('message.tools.dialogist.open_in', { product: PRODUCT_NAMES[product] })}
            </span>
            <ArrowUpRight aria-hidden className="size-3.5" />
          </CardLink>
        )}
      </header>
      {children && <div className="border-border-subtle border-t">{children}</div>}
    </section>
  )
}

/** The first few entries, and one button for the rest. */
function useCollapsed<T>(entries: T[], limit: number, scope: Scope) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useMessageDisclosureState(scope.id, false, scope.messageId)
  // Hiding a single entry would cost the same line as showing it.
  const collapsible = entries.length > limit + 1
  const visible = collapsible && !expanded ? entries.slice(0, limit) : entries
  const toggle = collapsible && (
    <Button
      variant="ghost"
      size="sm"
      aria-expanded={expanded}
      className="h-auto min-h-7 px-1.5 text-link hover:text-link"
      onClick={() => setExpanded(!expanded)}>
      {expanded ? t('common.collapse') : t('message.tools.dialogist.show_all', { total: entries.length })}
    </Button>
  )
  return { visible, toggle }
}

const Footer: FC<{ toggle?: ReactNode; more?: number }> = ({ toggle, more }) => {
  const { t } = useTranslation()
  if (!toggle && more === undefined) return null
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-border-subtle border-t px-3.5 py-1.5">
      <div className="-ml-1.5">{toggle}</div>
      {more !== undefined && (
        <span className={FootnoteClass}>
          {more > 0 ? t('message.tools.dialogist.more_in_raw', { total: more }) : t('message.tools.dialogist.partial')}
        </span>
      )}
    </div>
  )
}

const StatusBadge: FC<{ status: string }> = ({ status }) => {
  const { t } = useTranslation()
  const { tone, text } = statusView(status, t)
  return (
    <Badge data-tone={tone} className={cn('max-w-[45%] border-transparent', TONE_CLASSES[tone])}>
      <span className="truncate">{text}</span>
    </Badge>
  )
}

const RowItem: FC<{ row: DialogistRow }> = ({ row }) => {
  const { t, i18n } = useTranslation()
  const title = formatTitle(row.title, t, i18n.language)
  const facts = row.facts?.map((fact) => formatFact(fact, t, i18n.language)).join(' · ')
  return (
    <li className={cn('flex min-w-0 items-center gap-3 px-3.5 py-2', SectionClass)}>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium text-sm" title={title}>
          {row.href ? <CardLink href={row.href}>{title}</CardLink> : title}
        </div>
        {facts && (
          <div className="line-clamp-2 break-words text-muted-foreground text-xs" title={facts}>
            {facts}
          </div>
        )}
        {row.note && <div className="line-clamp-3 break-words text-foreground text-xs">{row.note}</div>}
      </div>
      {row.status && <StatusBadge status={row.status} />}
    </li>
  )
}

const RowsBlock: FC<{ block: Extract<DialogistBlock, { type: 'rows' }>; scope: Scope }> = ({ block, scope }) => {
  const { visible, toggle } = useCollapsed(block.rows, COLLAPSED.rows, scope)
  return (
    <>
      <ul className="m-0 list-none p-0">
        {visible.map((row, index) => (
          <RowItem key={index} row={row} />
        ))}
      </ul>
      <Footer toggle={toggle} more={block.more} />
    </>
  )
}

const PassagesBlock: FC<{ block: Extract<DialogistBlock, { type: 'passages' }>; scope: Scope }> = ({
  block,
  scope
}) => {
  const { visible, toggle } = useCollapsed(block.items, COLLAPSED.passages, scope)
  return (
    <>
      <ol className="m-0 list-none p-0">
        {visible.map((passage, index) => (
          <li key={index} className={cn('min-w-0 px-3.5 py-2.5', SectionClass)}>
            <blockquote className="m-0 line-clamp-4 whitespace-pre-line break-words border-primary border-l-2 pl-3 text-[13px] leading-relaxed">
              {passage.text}
            </blockquote>
            {(passage.title || passage.context) && (
              <div className="mt-1 flex min-w-0 flex-wrap justify-between gap-x-3 pl-3.5 text-xs">
                {passage.title &&
                  (passage.href ? (
                    <CardLink href={passage.href} className="min-w-0 break-all">
                      {passage.title}
                    </CardLink>
                  ) : (
                    <span className="min-w-0 break-all">{passage.title}</span>
                  ))}
                {passage.context && <span className="text-muted-foreground">{passage.context}</span>}
              </div>
            )}
          </li>
        ))}
      </ol>
      <Footer toggle={toggle} more={block.more} />
    </>
  )
}

const encodeLinkTarget = (url: string) => url.replace(/\(/g, '%28').replace(/\)/g, '%29')

/** `[2]` in the answer cites the second source: drawn as the app's own citation mark. */
function withCitations(answer: string, sources: DialogistSource[]): string {
  return answer.replace(/\[(\d{1,2})\](?![([])/g, (marker, number: string) => {
    const source = sources[Number(number) - 1]
    if (!source) return marker
    return source.href ? `[<sup>${number}</sup>](${encodeLinkTarget(source.href)})` : `<sup>${number}</sup>`
  })
}

const AnswerBlock: FC<{ block: Extract<DialogistBlock, { type: 'answer' }>; scope: Scope }> = ({ block, scope }) => {
  const { t } = useTranslation()
  const { visible, toggle } = useCollapsed(block.sources, COLLAPSED.sources, scope)
  const markdown = useMemo(
    () => ({ id: scope.id, content: withCitations(block.text, block.sources), status: 'success' as const }),
    [block.sources, block.text, scope.id]
  )
  const citations = useMemo(
    () =>
      block.sources.flatMap((source, index): Citation[] =>
        source.href
          ? [
              {
                number: index + 1,
                url: encodeLinkTarget(source.href),
                title: source.title,
                content: source.snippet,
                type: 'websearch'
              }
            ]
          : []
      ),
    [block.sources]
  )
  return (
    <>
      <div className="min-w-0 px-3.5 py-2.5 text-sm [&_.markdown>:last-child]:mb-0">
        <ChatMarkdown block={markdown} trustedCitations={citations} />
      </div>
      {block.sources.length > 0 && (
        <div className="px-3.5 pb-2.5">
          <div className={cn('mb-1', FootnoteClass)}>{t('message.tools.dialogist.sources')}</div>
          <ol className="m-0 grid list-none gap-1 p-0">
            {visible.map((source, index) => (
              <li
                key={index}
                className="flex min-w-0 items-center gap-2 rounded-lg border border-border-subtle px-2.5 py-1.5 text-[13px]">
                <span className="grid size-[18px] shrink-0 place-items-center rounded bg-muted font-bold text-[11px]">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1 truncate" title={source.snippet ?? source.title}>
                  {source.href ? <CardLink href={source.href}>{source.title}</CardLink> : source.title}
                </span>
              </li>
            ))}
          </ol>
          {toggle && <div className="-ml-1.5 mt-1">{toggle}</div>}
        </div>
      )}
    </>
  )
}

const TableBlock: FC<{ block: Extract<DialogistBlock, { type: 'table' }>; scope: Scope }> = ({ block, scope }) => {
  const { t, i18n } = useTranslation()
  const { visible, toggle } = useCollapsed(block.rows, COLLAPSED.table, scope)
  return (
    <>
      <Table className="text-[13px] tabular-nums">
        <TableHeader>
          <TableRow>
            {block.columns.map((column, index) => (
              <TableHead
                key={index}
                className={cn('h-8 px-3.5 text-muted-foreground text-xs', index > 0 && 'text-right')}>
                {formatLabel(column, t, i18n.language)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {visible.map((row, rowIndex) => (
            <TableRow key={rowIndex}>
              {row.map((cell, index) => (
                <TableCell key={index} className={cn('px-3.5 py-1.5', index > 0 && 'text-right')}>
                  {formatFact(cell, t, i18n.language)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Footer toggle={toggle} more={block.more} />
    </>
  )
}

const StatsBlock: FC<{ block: Extract<DialogistBlock, { type: 'stats' }> }> = ({ block }) => {
  const { t, i18n } = useTranslation()
  return (
    <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-2 px-3.5 py-3">
      {block.items.map((item, index) => (
        <div key={index} className="flex min-w-0 flex-col-reverse justify-end rounded-lg bg-muted px-3 py-2">
          <dt className="m-0 break-words text-muted-foreground text-xs">{formatLabel(item.label, t, i18n.language)}</dt>
          <dd className="m-0 truncate font-semibold text-xl tabular-nums leading-7">
            {formatFact(item.value, t, i18n.language)}
          </dd>
        </div>
      ))}
    </dl>
  )
}

const FieldsBlock: FC<{ block: Extract<DialogistBlock, { type: 'fields' }> }> = ({ block }) => {
  const { t, i18n } = useTranslation()
  if (!block.items.length) return null
  return (
    <dl className="m-0 grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)] gap-x-4 gap-y-1 px-3.5 py-2.5 text-[13px]">
      {block.items.map((item, index) => (
        <div key={index} className="col-span-2 grid grid-cols-subgrid">
          <dt className="m-0 break-words text-muted-foreground">{formatLabel(item.label, t, i18n.language)}</dt>
          <dd className="m-0 break-words">{formatFact(item.value, t, i18n.language)}</dd>
        </div>
      ))}
    </dl>
  )
}

const OutcomesBlock: FC<{ block: Extract<DialogistBlock, { type: 'outcomes' }> }> = ({ block }) => {
  const { t, i18n } = useTranslation()
  const total = block.passed + block.warned + block.failed
  const share = (value: number) => ({ width: `${(value / total) * 100}%` })
  return (
    <div className="px-3.5 py-2.5">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-semibold text-xl tabular-nums">
          {t('message.tools.dialogist.passed_of', {
            passed: formatNumber(block.passed, i18n.language),
            total: formatNumber(total, i18n.language)
          })}
        </span>
        <span className="text-muted-foreground text-xs">
          {[
            block.failed > 0 && `${t('message.tools.dialogist.field.failed')}: ${block.failed}`,
            block.warned > 0 && `${t('message.tools.dialogist.field.warnings')}: ${block.warned}`
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
      <div aria-hidden className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-muted">
        <span className="bg-success" style={share(block.passed)} />
        <span className="bg-warning" style={share(block.warned)} />
        <span className="bg-error" style={share(block.failed)} />
      </div>
    </div>
  )
}

const MESSAGE_KEYS: Record<Extract<DialogistBlock, { type: 'message' }>['message'], string> = {
  done: 'message.tools.dialogist.done',
  empty: 'message.tools.dialogist.empty',
  not_connected: 'message.tools.dialogist.not_connected',
  raw_only: 'message.tools.dialogist.raw_only'
}

const Block: FC<{ block: DialogistBlock; scope: Scope }> = ({ block, scope }) => {
  const { t } = useTranslation()
  switch (block.type) {
    case 'answer':
      return <AnswerBlock block={block} scope={scope} />
    case 'rows':
      return <RowsBlock block={block} scope={scope} />
    case 'passages':
      return <PassagesBlock block={block} scope={scope} />
    case 'table':
      return <TableBlock block={block} scope={scope} />
    case 'stats':
      return <StatsBlock block={block} />
    case 'fields':
      return <FieldsBlock block={block} />
    case 'outcomes':
      return <OutcomesBlock block={block} />
    case 'quote':
      return (
        <blockquote className="m-0 mx-3.5 my-3 whitespace-pre-wrap break-words border-primary border-l-2 pl-3 text-sm leading-relaxed">
          {block.text}
        </blockquote>
      )
    case 'message':
      return <p className="m-0 px-3.5 py-2.5 text-muted-foreground text-sm">{t(MESSAGE_KEYS[block.message])}</p>
  }
}

export const DialogistResultCard: FC<{ card: DialogistCard; productUrl?: string } & Scope> = ({
  card,
  productUrl,
  id,
  messageId
}) => {
  const { t, i18n } = useTranslation()
  const subtitle = [
    PRODUCT_NAMES[card.product],
    card.subject,
    card.period && formatPeriod(card.period, i18n.language),
    card.total && formatUnit(card.total.unit, card.total.value, t, i18n.language)
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <Shell
      product={card.product}
      view={card.view}
      title={cardTitle(card, t, i18n.language)}
      subtitle={subtitle}
      productUrl={productUrl}>
      {card.blocks.map((block, index) => (
        <div key={index} className={SectionClass}>
          <Block block={block} scope={{ id: `${id}:${index}`, messageId }} />
        </div>
      ))}
    </Shell>
  )
}

export const DialogistLoadingCard: FC<{ product: DialogistProduct; view: DialogistView }> = ({ product, view }) => {
  const { t } = useTranslation()
  return (
    <Shell
      product={product}
      view={view}
      busy
      title={t(VIEW_KEYS[view])}
      subtitle={`${PRODUCT_NAMES[product]} · ${t('common.loading')}`}>
      <div className="grid gap-2 px-3.5 py-3">
        <Skeleton className="h-2.5 w-11/12 motion-reduce:animate-none" />
        <Skeleton className="h-2.5 w-3/4 motion-reduce:animate-none" />
        <Skeleton className="h-2.5 w-1/2 motion-reduce:animate-none" />
      </div>
    </Shell>
  )
}

export const DialogistErrorCard: FC<{ product: DialogistProduct; view: DialogistView; error: DialogistErrorKind }> = ({
  product,
  view,
  error
}) => {
  const { t } = useTranslation()
  const name = PRODUCT_NAMES[product]
  return (
    <Shell
      product={product}
      view={view}
      icon={CircleAlert}
      title={t(ERROR_KEYS[error].title, { product: name })}
      subtitle={`${name} · ${t(ERROR_KEYS[error].hint)}`}
    />
  )
}
