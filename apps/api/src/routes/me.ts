import { Router } from 'express'
import { auth, requireAuth } from '../middleware/auth.js'

/**
 * Minimal identity probe: proves the JWT middleware chain works and lets the
 * web app sanity-check its token. Returns ids only — no document content.
 */
export const meRouter = Router()

meRouter.get('/me', requireAuth, (req, res) => {
  const { userId } = auth(req)
  res.json({ userId })
})
