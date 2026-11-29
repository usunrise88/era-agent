import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea
} from '@cherrystudio/ui'
import type {
  AtlasChunkingStrategy,
  AtlasCrawlScope,
  AtlasKnowledgeBaseSummary,
  AtlasOcrMode
} from '@shared/ipc/schemas/atlas'

export interface AtlasKbDialogProps {
  open: boolean
  editingBase: AtlasKnowledgeBaseSummary | null
  defaultOcrMode?: string | null
  submitting: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (values: {
    name: string
    description: string | null
    ocr_mode: AtlasOcrMode
    chunking_strategy: AtlasChunkingStrategy
    active?: boolean
  }) => Promise<void>
}

export function AtlasKbDialog({
  open,
  editingBase,
  defaultOcrMode,
  submitting,
  onOpenChange,
  onSubmit
}: AtlasKbDialogProps) {
  const { t } = useTranslation()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [ocrMode, setOcrMode] = useState<AtlasOcrMode>('digital')
  const [chunkingStrategy, setChunkingStrategy] = useState<AtlasChunkingStrategy>('flat')
  const [active, setActive] = useState(true)

  useEffect(() => {
    if (!open) return
    if (editingBase) {
      setName(editingBase.name)
      setDescription(editingBase.description ?? '')
      const mode = editingBase.ocr_mode
      setOcrMode(mode === 'ocr_standard' || mode === 'ocr_vlm' ? mode : 'digital')
      setChunkingStrategy(editingBase.chunking_strategy === 'parent_child' ? 'parent_child' : 'flat')
      setActive(editingBase.active)
    } else {
      setName('')
      setDescription('')
      setOcrMode(defaultOcrMode === 'ocr_standard' || defaultOcrMode === 'ocr_vlm' ? defaultOcrMode : 'digital')
      setChunkingStrategy('flat')
      setActive(true)
    }
  }, [defaultOcrMode, editingBase, open])

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return
    await onSubmit({
      name: name.trim(),
      description: description.trim() || null,
      ocr_mode: ocrMode,
      chunking_strategy: chunkingStrategy,
      ...(editingBase ? { active } : {})
    })
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[460px]">
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <DialogHeader>
            <DialogTitle>
              {editingBase ? t('atlas.dialog.edit_kb_title') : t('atlas.dialog.create_kb_title')}
            </DialogTitle>
            <DialogDescription>{t('atlas.dialog.kb_subtitle')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="atlas-kb-name">{t('atlas.dialog.name_label')}</Label>
              <Input
                id="atlas-kb-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('atlas.dialog.name_placeholder')}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="atlas-kb-description">{t('atlas.dialog.description_label')}</Label>
              <Textarea.Input
                id="atlas-kb-description"
                value={description}
                onValueChange={setDescription}
                placeholder={t('atlas.dialog.description_placeholder')}
                rows={2}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t('atlas.dialog.ocr_mode_label')}</Label>
                <Select value={ocrMode} onValueChange={(val) => setOcrMode(val as AtlasOcrMode)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="digital">{t('atlas.ocr.digital')}</SelectItem>
                    <SelectItem value="ocr_standard">{t('atlas.ocr.ocr_standard')}</SelectItem>
                    <SelectItem value="ocr_vlm">{t('atlas.ocr.ocr_vlm')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>{t('atlas.dialog.chunking_label')}</Label>
                <Select
                  value={chunkingStrategy}
                  onValueChange={(val) => setChunkingStrategy(val as AtlasChunkingStrategy)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="flat">{t('atlas.chunking.flat')}</SelectItem>
                    <SelectItem value="parent_child">{t('atlas.chunking.parent_child')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {editingBase ? (
              <div className="flex items-center justify-between rounded-lg border border-border-subtle px-3 py-2">
                <Label htmlFor="atlas-kb-active" className="cursor-pointer text-sm">
                  {t('atlas.dialog.active_label')}
                </Label>
                <Switch id="atlas-kb-active" checked={active} onCheckedChange={setActive} />
              </div>
            ) : null}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={submitting} disabled={!name.trim()}>
              {editingBase ? t('common.save') : t('atlas.actions.create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export interface AtlasUrlDialogProps {
  open: boolean
  submitting: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (values: {
    url: string
    type: 'url' | 'sitemap' | 'crawl'
    max_depth?: number
    max_pages?: number
    crawl_scope?: AtlasCrawlScope
  }) => Promise<void>
}

export function AtlasUrlDialog({ open, submitting, onOpenChange, onSubmit }: AtlasUrlDialogProps) {
  const { t } = useTranslation()
  const [url, setUrl] = useState('')
  const [type, setType] = useState<'url' | 'sitemap' | 'crawl'>('url')
  const [maxDepth, setMaxDepth] = useState('2')
  const [maxPages, setMaxPages] = useState('50')
  const [crawlScope, setCrawlScope] = useState<AtlasCrawlScope>('same_domain')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setUrl('')
    setType('url')
    setMaxDepth('2')
    setMaxPages('50')
    setCrawlScope('same_domain')
    setError(null)
  }, [open])

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    const cleaned = url.trim()
    try {
      const parsed = new URL(cleaned)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        setError(t('atlas.dialog.invalid_url'))
        return
      }
    } catch {
      setError(t('atlas.dialog.invalid_url'))
      return
    }
    setError(null)
    await onSubmit({
      url: cleaned,
      type,
      ...(type === 'crawl'
        ? {
            max_depth: Math.max(1, Math.min(20, Number.parseInt(maxDepth, 10) || 2)),
            max_pages: Math.max(1, Math.min(100_000, Number.parseInt(maxPages, 10) || 50)),
            crawl_scope: crawlScope
          }
        : type === 'sitemap'
          ? {
              max_pages: Math.max(1, Math.min(100_000, Number.parseInt(maxPages, 10) || 50))
            }
          : {})
    })
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[460px]">
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('atlas.dialog.add_url_title')}</DialogTitle>
            <DialogDescription>{t('atlas.dialog.add_url_subtitle')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="atlas-url-input">{t('atlas.dialog.url_label')}</Label>
              <Input
                id="atlas-url-input"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value)
                  if (error) setError(null)
                }}
                placeholder="https://docs.example.com/guide"
                required
              />
              {error ? <p className="text-destructive text-xs">{error}</p> : null}
            </div>

            <div className="space-y-1.5">
              <Label>{t('atlas.dialog.url_mode_label')}</Label>
              <Select value={type} onValueChange={(v) => setType(v as 'url' | 'sitemap' | 'crawl')}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="url">{t('atlas.url_mode.url')}</SelectItem>
                  <SelectItem value="sitemap">{t('atlas.url_mode.sitemap')}</SelectItem>
                  <SelectItem value="crawl">{t('atlas.url_mode.crawl')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {type !== 'url' ? (
              <div className="grid grid-cols-2 gap-3">
                {type === 'crawl' ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="atlas-crawl-depth">{t('atlas.dialog.crawl_depth_label')}</Label>
                    <Input
                      id="atlas-crawl-depth"
                      type="number"
                      min={1}
                      max={20}
                      value={maxDepth}
                      onChange={(e) => setMaxDepth(e.target.value)}
                    />
                  </div>
                ) : null}
                <div className="space-y-1.5">
                  <Label htmlFor="atlas-max-pages">{t('atlas.dialog.max_pages_label')}</Label>
                  <Input
                    id="atlas-max-pages"
                    type="number"
                    min={1}
                    max={100000}
                    value={maxPages}
                    onChange={(e) => setMaxPages(e.target.value)}
                  />
                </div>
                {type === 'crawl' ? (
                  <div className="col-span-2 space-y-1.5">
                    <Label>{t('atlas.dialog.crawl_scope_label')}</Label>
                    <Select value={crawlScope} onValueChange={(v) => setCrawlScope(v as AtlasCrawlScope)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="same_domain">{t('atlas.crawl_scope.same_domain')}</SelectItem>
                        <SelectItem value="subdomains">{t('atlas.crawl_scope.subdomains')}</SelectItem>
                        <SelectItem value="all_domains">{t('atlas.crawl_scope.all_domains')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={submitting} disabled={!url.trim()}>
              {t('common.add')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export interface AtlasNoteDialogProps {
  open: boolean
  editingNote: { sourceId: string; title: string; text: string } | null
  submitting: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (values: { title: string; text: string }) => Promise<void>
}

export function AtlasNoteDialog({ open, editingNote, submitting, onOpenChange, onSubmit }: AtlasNoteDialogProps) {
  const { t } = useTranslation()
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')

  useEffect(() => {
    if (!open) return
    setTitle(editingNote?.title ?? '')
    setText(editingNote?.text ?? '')
  }, [editingNote, open])

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!title.trim() || !text.trim()) return
    await onSubmit({ title: title.trim(), text: text.trim() })
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <DialogHeader>
            <DialogTitle>
              {editingNote ? t('atlas.dialog.edit_note_title') : t('atlas.dialog.add_note_title')}
            </DialogTitle>
            <DialogDescription>{t('atlas.dialog.add_note_subtitle')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="atlas-note-title">{t('atlas.dialog.note_title_label')}</Label>
              <Input
                id="atlas-note-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('atlas.dialog.note_title_placeholder')}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="atlas-note-text">{t('atlas.dialog.note_content_label')}</Label>
              <Textarea.Input
                id="atlas-note-text"
                value={text}
                onValueChange={setText}
                placeholder={t('atlas.dialog.note_content_placeholder')}
                rows={8}
                required
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={submitting} disabled={!title.trim() || !text.trim()}>
              {editingNote ? t('common.save') : t('common.add')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
