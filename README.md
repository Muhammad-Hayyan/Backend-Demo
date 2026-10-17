# Backend demo

A test app for the SaaS starter's **"Your backend"** option. Deploy it as your backend (with
[frontend-demo](https://github.com/Muhammad-Hayyan/Frontend-Demo) as your frontend) and the
frontend's page checks, live, that the backend:

- is served at `/api` through the template's gateway,
- knows who is signed in (it asks the template's API with the visitor's cookie),
- connects to **its own database with its own login**, and can't open the template's database,
- has its tables, created by its migrations before the deploy went live,
- keeps each organization's data apart.

Node 22, one dependency (`pg`).

## Deploy it as the backend

1. In Monolayer, open a project's canvas → **Add → Template → SaaS starter**.
2. Switch **Your backend** on and fill in:

   | Field | Value |
   | --- | --- |
   | Repository | this repo |
   | Branch | `main` |
   | Folder | leave empty |
   | Port | `3000` (the app listens on `$PORT`, whatever it is) |
   | Before deploy, run | `npm run migrate` (Monolayer suggests it from `package.json`) |

3. Optionally switch **Your frontend** on with `frontend-demo` too: it has the page that runs
   the checks. Without it, call the endpoints below yourself.
4. Click **Add to project** and wait for the group to show **Live**.

## What the platform gives it

| Variable | What |
| --- | --- |
| `DATABASE_URL`, `PG*` | Its own login (`backend_app`) and database (`backend`), with `sslmode=require`. Never the master user. |
| `API_URL`, `API_PRIVATE_URL` | The template's API (the backend → api connection). |
| `PUBLIC_URL` | The gateway's URL. Writes must come from it (CSRF check). |
| `PORT` | The port to listen on. |

## Endpoints

| Route | Sign-in | What it shows |
| --- | --- | --- |
| `GET /api/health` | no | `{"ok":true,"service":"backend-demo"}` |
| `GET /api/whoami` | yes | the signed-in user, their organization and role, as the template's API reports them |
| `GET /api/db` | no | its database login, database, applied migrations, and whether the template's database (`app`) refuses it. Demo only: it reveals internal names. |
| `GET /api/items` | yes, with MFA and an organization | that organization's items |
| `POST /api/items` | same, plus `Origin` must equal `PUBLIC_URL` | adds `{ "title": "…" }` |

## How each part works

- **Who's calling:** [server.js](server.js) forwards the request's `cookie` header to
  `$API_PRIVATE_URL/account/api/me`. 200 gives the user and `activeOrganizationId`; 401 means
  signed out. It never sees a password or a session table.
- **Tables:** [migrate.js](migrate.js) applies [migrations/](migrations) in order, once each,
  recording them in `schema_migrations`. Monolayer runs it from the new version, with the same env,
  before that version goes live; if it fails, the old version keeps running.
- **TLS to the database:** node-postgres reads `sslmode=require` in a URL as "verify against
  Node's default CAs", which AWS's database certificates aren't in. [db.js](db.js) reads the mode
  itself and verifies the server against AWS's RDS CA bundle ([rds-ca.pem](rds-ca.pem), from
  https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem).

## Run it locally

Against any Postgres you can log in to as an app user:

```bash
npm install
DATABASE_URL=postgres://backend_app:…@localhost:5432/backend?sslmode=disable \
API_PRIVATE_URL=http://localhost:8080 PUBLIC_URL=http://localhost:4000 PORT=3100 npm run migrate
DATABASE_URL=… API_PRIVATE_URL=http://localhost:8080 PUBLIC_URL=http://localhost:4000 PORT=3100 npm start
```

With the SaaS starter running locally and `frontend-demo` in its `npm run local` mode, open
http://localhost:4000: `/api` goes to this app on :3100.
