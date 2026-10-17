// A test backend for the SaaS starter's "Your backend" option. The gateway serves it at
// /api/*. It shows the three things a backend brought to the template relies on:
//
//   GET  /api/health   no sign-in needed
//   GET  /api/whoami   who's calling: the visitor's cookie, checked by the template's API
//   GET  /api/db       which database login this service uses, and proof it can't open
//                      the template's own database (demo only: shows internal details)
//   GET  /api/items    the signed-in user's organization's items (its own table)
//   POST /api/items    add one; refused unless the request comes from this site (CSRF)
//
// Tables come from migrations/*.sql, applied by `npm run migrate` before each deploy.

import { createServer } from 'node:http'

import pg from 'pg'

import { connectionConfig, pool as makePool } from './db.js'

const port = Number(process.env.PORT ?? 3100)
const publicUrl = (process.env.PUBLIC_URL ?? '').replace(/\/$/, '')
// The template's own database (sign-in data), which this login must NOT be able to open.
const templateDb = process.env.TEMPLATE_DB_NAME ?? 'app'
const db = makePool()

// The template API's private address, from the backend → api connection.
function apiPrivateUrl() {
  const key = process.env.API_PRIVATE_URL ? 'API_PRIVATE_URL' : Object.keys(process.env).find((k) => k.endsWith('_PRIVATE_URL'))
  return key ? process.env[key].replace(/\/$/, '') : ''
}

// Who is calling: forward the visitor's cookie to the template API. null = signed out.
async function whoami(req) {
  const base = apiPrivateUrl()
  if (!base) throw Object.assign(new Error('API_PRIVATE_URL is not set: connect this service to the template API'), { status: 500 })
  const res = await fetch(base + '/account/api/me', {
    headers: { cookie: req.headers.cookie ?? '' },
    signal: AbortSignal.timeout(5000),
  })
  if (res.status === 401) return null
  if (!res.ok) throw Object.assign(new Error(`template API answered ${res.status}`), { status: 502 })
  return res.json()
}

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

async function readJson(req) {
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > 16_384) throw Object.assign(new Error('body too large'), { status: 413 })
  }
  try {
    return raw ? JSON.parse(raw) : {}
  } catch {
    throw Object.assign(new Error('invalid JSON'), { status: 400 })
  }
}

// The cookie rides along with every same-origin request, so writes must prove they come
// from this site: the Origin header has to match the public URL.
function sameOrigin(req) {
  const origin = req.headers.origin
  return !publicUrl || (typeof origin === 'string' && origin === publicUrl)
}

async function signedIn(req, res) {
  const me = await whoami(req)
  if (!me) return json(res, 401, { error: 'unauthenticated' }), null
  // Same rules as the template's own data routes.
  if (me.mfaRequired && !me.mfaEnabled) return json(res, 403, { error: 'mfa_required' }), null
  if (!me.activeOrganizationId) return json(res, 403, { error: 'no_active_organization' }), null
  return me
}

const routes = {
  'GET /api/health': async (req, res) => json(res, 200, { ok: true, service: 'backend-demo' }),

  'GET /api/whoami': async (req, res) => {
    const me = await whoami(req)
    if (!me) return json(res, 401, { error: 'unauthenticated' })
    json(res, 200, { user: me.user, organization: me.activeOrganizationId, role: me.role, mfaEnabled: me.mfaEnabled })
  },

  'GET /api/db': async (req, res) => {
    const { rows } = await db.query(
      `SELECT current_user AS login, current_database() AS database, (SELECT count(*)::int FROM items) AS items,
              (SELECT array_agg(version ORDER BY version) FROM schema_migrations) AS migrations`,
    )
    // Try the template's own database with this same login: it must be refused.
    let templateDbAccess = 'refused'
    const probe = new pg.Client(connectionConfig(process.env.DATABASE_URL, templateDb))
    try {
      await probe.connect()
      templateDbAccess = 'OPEN (this login can read the template database!)'
    } catch (err) {
      templateDbAccess = err.code === '42501' ? 'refused' : `refused (${err.code ?? err.message})`
    } finally {
      await probe.end().catch(() => {})
    }
    json(res, 200, { ...rows[0], templateDb, templateDbAccess })
  },

  'GET /api/items': async (req, res) => {
    const me = await signedIn(req, res)
    if (!me) return
    const { rows } = await db.query(
      'SELECT id, title, created_by, created_at FROM items WHERE org_id = $1 ORDER BY created_at DESC LIMIT 100',
      [me.activeOrganizationId],
    )
    json(res, 200, { organization: me.activeOrganizationId, items: rows })
  },

  'POST /api/items': async (req, res) => {
    if (!sameOrigin(req)) return json(res, 403, { error: 'bad_origin' })
    const me = await signedIn(req, res)
    if (!me) return
    const { title } = await readJson(req)
    if (typeof title !== 'string' || title.trim().length < 1 || title.trim().length > 200) {
      return json(res, 400, { error: 'title must be 1-200 characters' })
    }
    const { rows } = await db.query(
      'INSERT INTO items (org_id, title, created_by) VALUES ($1, $2, $3) RETURNING id, title, created_by, created_at',
      [me.activeOrganizationId, title.trim(), me.user.email],
    )
    json(res, 201, { item: rows[0] })
  },
}

const server = createServer(async (req, res) => {
  const path = new URL(req.url ?? '/', 'http://x').pathname.replace(/\/$/, '') || '/'
  const route = routes[`${req.method} ${path}`]
  if (!route) return json(res, 404, { error: 'not_found', service: 'backend-demo' })
  try {
    await route(req, res)
  } catch (err) {
    console.error(`${req.method} ${path}:`, err.message)
    if (!res.headersSent) json(res, err.status ?? 500, { error: err.status ? err.message : 'internal_error' })
  }
})

server.listen(port, () => console.log(`backend-demo listening on :${port}`))
process.on('SIGTERM', () => server.close(() => db.end().finally(() => process.exit(0))))
