'use client'

import { useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { useAiSettings } from '@/components/ai-settings-provider'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

type SettingsDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * Parser/rewrite model choices. The list of available models is fetched
 * live from the Gemini provider; the pick itself is stored in this browser
 * (localStorage) and sent with the requests that need it — nothing about
 * model selection is written to the database.
 */
export function SettingsDialog({ open, onOpenChange }: SettingsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {/* The form mounts with the dialog, so its draft state is seeded from
            the saved settings without an effect. */}
        <SettingsForm onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function SettingsForm({ onDone }: { onDone: () => void }) {
  const { status, catalog, defaults, settings, update } = useAiSettings()
  const [parseModel, setParseModel] = useState(settings?.parseModel ?? '')
  const [rewriteModel, setRewriteModel] = useState(settings?.rewriteModel ?? '')

  const ready = status === 'ready' && settings !== null

  function save() {
    if (!ready || !parseModel || !rewriteModel) return
    update({ parseModel, rewriteModel })
    onDone()
  }

  const modelOptions = catalog.map((model) => (
    <SelectItem key={model.id} value={model.id} label={model.label}>
      <span className="flex flex-col">
        <span>{model.label}</span>
        <span className="text-muted-foreground text-xs tabular-nums">
          {Math.round(model.contextWindow / 1024)}k context ·{' '}
          {Math.round(model.maxOutputTokens / 1024)}k max output
        </span>
      </span>
    </SelectItem>
  ))

  return (
    <>
      <DialogHeader>
        <DialogTitle>AI settings</DialogTitle>
        <DialogDescription>
          Choose which models do the background work. Available models come
          straight from Google&apos;s API.
        </DialogDescription>
      </DialogHeader>

      {status === 'loading' ? (
        <div className="text-muted-foreground flex items-center gap-2 py-6 text-sm">
          <Loader2Icon className="size-4 animate-spin" />
          Loading models…
        </div>
      ) : status === 'error' ? (
        <p className="text-destructive py-4 text-sm">
          Could not load the model list from the provider.
        </p>
      ) : (
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="parse-model">Parser model</Label>
            <Select
              value={parseModel}
              onValueChange={(v) => v && setParseModel(v)}
            >
              <SelectTrigger id="parse-model" className="w-full">
                <SelectValue placeholder="Choose a model" />
              </SelectTrigger>
              <SelectContent>{modelOptions}</SelectContent>
            </Select>
            <p className="text-muted-foreground text-xs">
              Reads uploaded files and splits them into chunks.
            </p>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="rewrite-model">Rewrite model</Label>
            <Select
              value={rewriteModel}
              onValueChange={(v) => v && setRewriteModel(v)}
            >
              <SelectTrigger id="rewrite-model" className="w-full">
                <SelectValue placeholder="Choose a model" />
              </SelectTrigger>
              <SelectContent>{modelOptions}</SelectContent>
            </Select>
            <p className="text-muted-foreground text-xs">
              Refines the retrieved context before the answer is written.
            </p>
          </div>

          <div className="bg-muted/40 text-muted-foreground rounded-lg border p-3 text-xs">
            <p>
              <span className="text-foreground font-medium">
                Embedding model:
              </span>{' '}
              {defaults?.embedModel ?? '—'}
            </p>
            <p className="mt-1 tabular-nums">
              <span className="text-foreground font-medium">
                Retrieval gate:
              </span>{' '}
              {defaults ? defaults.gateMinScore.toFixed(2) : '—'} — answers are
              refused below this score.
            </p>
            <p className="mt-2">Your picks are stored in this browser only.</p>
          </div>
        </div>
      )}

      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button
          onClick={save}
          disabled={!ready || !parseModel || !rewriteModel}
        >
          Save
        </Button>
      </DialogFooter>
    </>
  )
}
