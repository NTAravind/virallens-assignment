'use client'

import { useRef, useState } from 'react'
import { Loader2Icon, UploadIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAiSettings } from '@/components/ai-settings-provider'
import {
  isAcceptedFile,
  MAX_UPLOAD_BYTES,
  uploadDocument,
} from '@/lib/documents'
import type { DocumentSummary } from '@virallens/shared'

type UploadZoneProps = {
  onUploaded: (document: DocumentSummary) => void
}

/**
 * Drag & drop upload. The file is sent as raw bytes to
 * `POST /api/v1/documents`; the parser model is the one picked in the
 * settings dialog (browser storage) and travels with the request.
 */
export function UploadZone({ onUploaded }: UploadZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const { settings } = useAiSettings()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)

  async function send(file: File) {
    if (!isAcceptedFile(file)) {
      setError('Unsupported file type. Upload a PDF, DOCX, TXT or MD file.')
      return
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setError('That file is larger than 25 MB.')
      return
    }

    setBusy(true)
    setError(null)
    const { document, error: uploadError } = await uploadDocument(file, {
      parseModel: settings?.parseModel,
    })
    setBusy(false)

    if (uploadError || !document) {
      setError(uploadError ?? 'The upload failed. Please try again.')
      return
    }
    onUploaded(document)
  }

  return (
    <div className="grid gap-3">
      <div
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          const file = event.dataTransfer.files?.[0]
          if (file) void send(file)
        }}
        className={`flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-8 text-center transition-colors duration-150 ${
          dragging
            ? 'border-primary bg-primary/5'
            : 'bg-muted/20 hover:border-muted-foreground/40'
        }`}
      >
        {busy ? (
          <Loader2Icon className="text-muted-foreground size-5 animate-spin" />
        ) : (
          <UploadIcon className="text-muted-foreground size-5" />
        )}
        <p className="text-sm font-medium">
          {busy ? 'Uploading…' : 'Drop a file here, or browse'}
        </p>
        <p className="text-muted-foreground text-xs">
          PDF, DOCX, TXT or MD · up to 25 MB · parsed with{' '}
          {settings?.parseModel ?? 'the default model'}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          Choose a file
        </Button>
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          accept=".pdf,.docx,.txt,.md,application/pdf,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void send(file)
            // Allow the same file to be picked again.
            event.target.value = ''
          }}
        />
      </div>
      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
