// `npm run migrate`: applies migrations/*.sql in order, each once, each in a transaction,
// recording what ran in schema_migrations. Monolayer runs it as this service's
// "Before deploy, run" command, from the new version, before that version goes live.

import { readdirSync, readFileSync } from 'node:fs'

import pg from 'pg'

import { connectionConfig } from './db.js'

const dir = new URL('./migrations/', import.meta.url)
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.sql'))
  .sort()

const client = new pg.Client(connectionConfig())
await client.connect()
try {
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`)
  const { rows } = await client.query('SELECT version FROM schema_migrations')
  const done = new Set(rows.map((r) => r.version))
  let applied = 0
  for (const file of files) {
    if (done.has(file)) continue
    await client.query('BEGIN')
    try {
      await client.query(readFileSync(new URL(file, dir), 'utf8'))
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file])
      await client.query('COMMIT')
      console.log(`applied ${file}`)
      applied++
    } catch (err) {
      await client.query('ROLLBACK')
      throw new Error(`migration ${file} failed: ${err.message}`)
    }
  }
  const { rows: who } = await client.query('SELECT current_user AS u, current_database() AS d')
  console.log(`migrations done (${applied} applied) as ${who[0].u} on ${who[0].d}`)
} finally {
  await client.end()
}
