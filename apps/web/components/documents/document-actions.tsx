'use client'

import { useRef } from 'react'
import type { DocumentSummary } from '@virallens/shared'
import {
  FileUpIcon,
  Loader2Icon,
  RotateCcwIcon,
  Trash2Icon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'

type DocumentActionsProps = {
  document: DocumentSummary
  /** Called with the file the user picked for the new version. */
  onReplace: (file: File) => void
  /** Called when the user confirms the deletion. */
  onDelete: () => void
  /** Called when the user asks for the failed ingestion to be retried. */
  onRetry: () => void
  busy?: boolean
}

/**
 * The actions of a document: retry a failed ingestion, upload a new version
 * (R3) and delete it (R6).
 *
 * The delete asks for confirmation and explains what happens to the answers
 * that quoted the document.
 */
export function DocumentActions({
  document,
  onReplace,
  onDelete,
  onRetry,
  busy = false,
}: DocumentActionsProps) {
  const fileInput = useRef<HTMLInputElement | null>(null)
  const failed = document.status === 'failed'

  return (
    <div className="flex items-center gap-1">
      <input
        ref={fileInput}
        type="file"
        className="hidden"
        accept=".pdf,.txt,.md,.docx,application/pdf,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) onReplace(file)
        }}
      />

      {failed ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={onRetry}
        >
          {busy ? (
            <Loader2Icon className="size-4 animate-spin" />
          ) : (
            <RotateCcwIcon className="size-4" />
          )}
          Retry
        </Button>
      ) : null}

      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={busy}
        onClick={() => fileInput.current?.click()}
      >
        {busy ? (
          <Loader2Icon className="size-4 animate-spin" />
        ) : (
          <FileUpIcon className="size-4" />
        )}
        New version
      </Button>

      <AlertDialog>
        <AlertDialogTrigger
          render={
            <Button type="button" variant="ghost" size="sm" disabled={busy}>
              <Trash2Icon className="size-4" />
              Delete
            </Button>
          }
        />
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{document.title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              The file, its versions and everything indexed from it are deleted
              for good. Answers that quoted this document are redacted — they
              keep their place in the thread, but their text is removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={onDelete}>
              Delete the document
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
