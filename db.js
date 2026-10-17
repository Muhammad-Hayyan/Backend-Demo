// The backend's database connection. The platform injects DATABASE_URL for this app's OWN
// login and database (not the template's master user) with sslmode=require.
//
// TLS: node-postgres treats sslmode=require in a URL as "verify the certificate against
// Node's default CAs", which AWS's database certificates aren't in. So the mode is read
// here and the URL is passed without it: anything but "disable" connects over TLS and
// verifies the server against AWS's RDS CA bundle (rds-ca.pem, from
// https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem).

import { readFileSync } from 'node:fs'

import pg from 'pg'

const rdsCA = readFileSync(new URL('./rds-ca.pem', import.meta.url), 'utf8')

export function connectionConfig(urlString = process.env.DATABASE_URL, database) {
  if (!urlString) throw new Error('DATABASE_URL is not set: connect this service to a database')
  const url = new URL(urlString)
  const mode = url.searchParams.get('sslmode') ?? process.env.PGSSLMODE ?? 'disable'
  url.searchParams.delete('sslmode')
  if (database) url.pathname = '/' + database
  return {
    connectionString: url.toString(),
    ssl: mode === 'disable' ? false : { ca: rdsCA, rejectUnauthorized: true },
  }
}

export const pool = () => new pg.Pool({ ...connectionConfig(), max: 5 })
