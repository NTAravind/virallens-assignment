import { modelsResponseSchema } from '@virallens/shared'
import { Router } from 'express'
import {
  annotateAvailability,
  defaultSettings,
  fetchChatModels,
  ModelCatalogError,
  resolveDefaultModel,
} from '../lib/model-catalog.js'
import { auth, requireAuth } from '../middleware/auth.js'

/**
 * `GET /api/v1/models` — the chat model catalog, fetched live from the
 * Gemini provider by the server (the API key never reaches the browser),
 * plus the server defaults for the parser/rewrite/embed models and the
 * retrieval gate. The browser keeps the user's own parser/rewrite picks in
 * localStorage and sends them with the requests that need them.
 */
export const modelsRouter = Router()

modelsRouter.get('/models', requireAuth, async (req, res, next) => {
  try {
    auth(req) // verified identity; the catalog itself is not user-specific
    const models = await fetchChatModels()
    // The provider lists models this key cannot call, so the default is the
    // first one that answers a cheap availability probe.
    const defaultModel = await resolveDefaultModel(models)
    const payload = modelsResponseSchema.parse({
      models: annotateAvailability(models),
      defaults: defaultSettings(models, defaultModel.id),
    })
    res.json(payload)
  } catch (err) {
    if (err instanceof ModelCatalogError) {
      res.status(err.status).json({ error: 'model_list_unavailable' })
      return
    }
    next(err)
  }
})
