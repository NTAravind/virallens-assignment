'use client'

import { useRouter } from 'next/navigation'
import {
  AlertTriangleIcon,
  FileTextIcon,
  Loader2Icon,
  ShieldAlertIcon,
} from 'lucide-react'
import type { DocumentStatus, DocumentSummary } from '@virallens/shared'
import { Suggestion, Suggestions } from '@/components/ai-elements/suggestion'
import { DocumentActions } from '@/components/documents/document-actions'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'

const STATUS_LABEL: Record<DocumentStatus, string> = {
  queued: 'Queued',
  parsing: 'Parsing',
  embedding: 'Embedding',
  ready: 'Ready',
  failed: 'Failed',
}

const STATUS_VARIANT: Record<
  DocumentStatus,
  'default' | 'secondary' | 'outline' | 'destructive'
> = {
  queued: 'secondary',
  parsing: 'outline',
  embedding: 'outline',
  ready: 'default',
  failed: 'destructive',
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * One document in the list: its ingestion state, the parser's overview and
 * the questions the document can answer.
 */
export function DocumentCard({
  document,
  onReplace,
  onDelete,
  onRetry,
  busy = false,
}: {
  document: DocumentSummary
  onReplace: (documentId: string, file: File) => void
  onDelete: (documentId: string) => void
  onRetry: (documentId: string) => void
  busy?: boolean
}) {
  const router = useRouter()
  const pending = document.status !== 'ready' && document.status !== 'failed'

  return (
    <Card className="gap-3 transition-colors duration-150 hover:border-foreground/15">
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2">
            <FileTextIcon className="text-muted-foreground mt-0.5 size-4 shrink-0" />
            <div className="min-w-0">
              <CardTitle className="truncate text-sm font-medium">
                {document.title}
              </CardTitle>
              <p className="text-muted-foreground truncate text-xs tabular-nums">
                {document.fileName} · {formatSize(document.sizeBytes)}
                {document.versionNumber ? ` · v${document.versionNumber}` : ''}
                {document.pageCount ? ` · ${document.pageCount} pages` : ''}
              </p>
            </div>
          </div>
          <Badge variant={STATUS_VARIANT[document.status]}>
            {pending ? (
              <Loader2Icon className="animate-spin" data-icon="inline-start" />
            ) : null}
            {STATUS_LABEL[document.status]}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="grid gap-3">
        {pending ? (
          <div className="grid gap-1.5">
            <Progress value={document.progress} />
            <p className="text-muted-foreground text-xs">
              {document.status === 'queued'
                ? 'Waiting for the ingestion worker…'
                : document.status === 'parsing'
                  ? 'Reading the document…'
                  : 'Embedding chunks for retrieval…'}
            </p>
          </div>
        ) : null}

        {document.error ? (
          <p className="text-destructive flex items-start gap-1.5 text-xs">
            <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" />
            {document.error}
          </p>
        ) : null}

        {document.promptInjectionSuspected ? (
          <p className="flex items-start gap-1.5 text-xs text-amber-600 dark:text-amber-400">
            <ShieldAlertIcon className="mt-0.5 size-3.5 shrink-0" />
            This document contains instructions aimed at the assistant. They
            were ignored — only its content was indexed.
          </p>
        ) : null}

        {document.overview ? (
          <p className="text-muted-foreground line-clamp-4 text-sm">
            {document.overview}
          </p>
        ) : null}

        {document.suggestedQuestions.length > 0 ? (
          <Suggestions>
            {document.suggestedQuestions.map((question) => (
              <Suggestion
                key={question}
                suggestion={question}
                onClick={(value) =>
                  router.push(`/chat?q=${encodeURIComponent(value)}`)
                }
              />
            ))}
          </Suggestions>
        ) : null}

        <DocumentActions
          document={document}
          busy={busy}
          onReplace={(file) => onReplace(document.id, file)}
          onDelete={() => onDelete(document.id)}
          onRetry={() => onRetry(document.id)}
        />
      </CardContent>
    </Card>
  )
}
