# AI log — where generated code or assumptions were wrong, and how it was caught

A running record for this build. Entries are added as mistakes surface; the
point is to show the detection path, not just the fix.

## Phase 2 — database

### Supabase CLI cannot reach the project
**Assumption:** `supabase link` + `supabase db push` would be the way to apply
`supabase/migrations/*.sql`.
**Reality:** the CLI account has no privileges on project
`mzzkxkecbdarbikgmiic` ("Your account does not have the necessary privileges"),
even though the project's API keys work fine.
**Workaround:** apply the migration files over direct psql
(`db.<ref>.supabase.co:5432`, role `postgres`) and insert the versions into
`supabase_migrations.schema_migrations` so a later `db push` stays idempotent.
`supabase/migrations/*.sql` remain the source of truth. Flagged for the README
trade-offs section.

### `anon` could TRUNCATE every table (real hole, found by testing, not by reading)
**Assumption:** with RLS enabled and no grants beyond SELECT/INSERT/UPDATE/DELETE,
the `anon` role could not damage anything.
**Reality:** Supabase's default privileges
(`postgres -> public r: ... anon=Dxtm/postgres`) hand `anon` and `authenticated`
`TRUNCATE, REFERENCES, TRIGGER` on **every new table**. RLS does not filter
TRUNCATE at all — a session could run `truncate public.documents cascade` and
wipe all users' rows.
**How caught:** an adversarial check (`set role anon; truncate ... cascade`)
succeeded against the live database (tables were empty, nothing lost).
**Fix:** `revoke truncate, references, trigger ... from anon, authenticated` for
the eight tables plus `alter default privileges in schema public revoke ...`
for tables created by future migrations; re-ran the attack and got
`permission denied for table`. The `match_chunks` function was additionally
revoked from `anon`/`public` so it cannot be executed without a session.

### Migration history insert cast
`'[]'::jsonb[]` is malformed in PostgreSQL (`"[" must introduce
explicitly-specified array dimensions`); fixed to `array[]::jsonb[]`. Caught
immediately by `psql -v ON_ERROR_STOP=1`.

### `match_chunks` test fixtures failed silently
The fixture `join public.document_versions v on v.id = c.vid` compared `uuid`
to `text`, so no chunks were inserted and the first three assertions passed
vacuously ("A sees: NOTHING"). **How caught:** the outputs looked *too* clean —
an empty result for the owner is never the expected answer. Added an explicit
`::uuid` cast and re-ran; all four assertions then produced real values.

## Phase 3 — auth and app shell

### shadcn base-ui components have no `asChild`
**Assumption:** shadcn buttons/triggers take `asChild` (Radix convention).
**Reality:** this project was initialised with the `base-nova` style built on
`@base-ui/react`, where composition uses the `render` prop
(`<Button render={<Link href="/chat" />} />`), and `SidebarMenuButton` follows
the same API. `TooltipProvider` also takes `delay`, not `delayDuration`.
**How caught:** `tsc --noEmit` (six TS2322/TS2551 errors). Fixed every
call site; verified by a clean typecheck.

### `NextResponse.cookies` has no `setAll`
Redirect responses in `proxy.ts` were copying refreshed session cookies with
`response.cookies.setAll(...)`, which does not exist on `ResponseCookies`.
**How caught:** `tsc --noEmit` (`TS2339`). Fixed by iterating
`session.cookies.getAll()` and calling `set(cookie)` per cookie, which also
keeps the cache-control headers that prevent a shared cache from serving one
user's session to another.

### Forgot to wire the Express entry point
`createApp()` was written but `src/index.ts` was still the phase-1 skeleton, so
`GET /api/v1/me` returned 404 instead of 401.
**How caught:** the boot check (`curl` against the running dev server) — unit
tests passed because they called `createApp()` directly. Split the app factory
from the listener and re-ran the boot check: 401 without a token, 200 with a
verified one.

### Test destructuring bug (`data: user`)
`const { data: user } = await admin.auth.admin.createUser(...)` then
`user.id` — `user` was the whole `data` object, so the id was `undefined` and
the assertion `expect(body.userId).toBe(userId)` compared a real uuid to
`undefined`.
**How caught:** the failing assertion itself; a debug `console.log` of the
object showed the nested `{ user: { ... } }` shape. Fixed the destructuring.

### `react-hooks/set-state-in-effect` on the theme toggle
`useEffect(() => setMounted(true), [])` (the usual hydration guard) is rejected
by the project's ESLint config.
**How caught:** `pnpm lint`. Replaced with `useSyncExternalStore` in
`hooks/use-mounted.ts` (same pattern already used by `hooks/use-mobile.ts`):
no effect, no cascade, still no hydration mismatch.

### supabase-js `.update()` returns `data: null` without `.select()`
The isolation test asserted `expect(updated.data).toEqual([])` and received
`null` — RLS had worked, the assertion shape was wrong.
**How caught:** the test failure. Added `.select('id')` so PostgREST returns
the (RLS-filtered) affected rows.
