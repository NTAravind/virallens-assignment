import type { SupabaseClient } from '@supabase/supabase-js'
import type { DeleteDocumentResult } from '@virallens/shared'

/**
 * Hard delete with redaction (R6).
 *
 * Deleting a document has to remove **everything** that came from it:
 *
 * * the file in Storage,
 * * the versions, the chunks and the embeddings (cascade),
 * * the citations that pointed at it (cascade),
 * * and the answers that quoted it — those rows stay in the thread (the
 *   conversation belongs to the user, not to the document), but their text
 *   and their citation excerpts are replaced by a notice and the row is
 *   marked `redacted`.
 *
 * The redaction has to happen **before** the delete: the citation rows are
 * the only link between an answer and the document, and they disappear with
 * the document.
 */

/** The notice that replaces a redacted answer. */
export const REDACTION_NOTICE =
  'This answer was removed because the document it cited was deleted.'

type CitationRow = { message_id: string }

/**
 * Redact every answer that cited the document. Returns the number of
 * messages that were touched.
 */
export async function redactAnswers(
  supabase: SupabaseClient,
  documentId: string,
): Promise<number> {
  const { data: citations, error } = await supabase
    .from('message_citations')
    .select('message_id')
    .eq('document_id', documentId)

  if (error || !citations || citations.length === 0) return 0

  const messageIds = [
    ...new Set((citations as CitationRow[]).map((row) => row.message_id)),
  ]

  const { error: updateError } = await supabase
    .from('messages')
    .update({
      redacted: true,
      parts: [{ type: 'text', text: REDACTION_NOTICE }],
    })
    .in('id', messageIds)

  if (updateError) {
    throw new Error(`could not redact the answers: ${updateError.message}`)
  }

  return messageIds.length
}

/** Remove every file of a document from Storage. */
export async function removeFiles(
  supabase: SupabaseClient,
  userId: string,
  documentId: string,
): Promise<number> {
  const folder = `${userId}/${documentId}`
  const { data: files, error: listError } = await supabase.storage
    .from('documents')
    .list(folder, { limit: 100 })

  if (listError || !files || files.length === 0) return 0

  const paths = files
    .filter((file) => file.name)
    .map((file) => `${folder}/${file.name}`)

  if (paths.length === 0) return 0

  const { error } = await supabase.storage.from('documents').remove(paths)
  if (error) {
    throw new Error(`could not remove the files: ${error.message}`)
  }
  return paths.length
}

/**
 * Delete a document and everything that belongs to it. The caller must have
 * verified that the document belongs to the user (RLS does that: a document
 * of another user is simply not found).
 */
export async function deleteDocument(
  supabase: SupabaseClient,
  userId: string,
  documentId: string,
): Promise<DeleteDocumentResult> {
  const redactedMessages = await redactAnswers(supabase, documentId)
  const removedFiles = await removeFiles(supabase, userId, documentId)

  const { error } = await supabase
    .from('documents')
    .delete()
    .eq('id', documentId)
  if (error) {
    throw new Error(`could not delete the document: ${error.message}`)
  }

  return { documentId, redactedMessages, removedFiles }
}
