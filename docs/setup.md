# Setup

## Local

Install Node.js 22 or newer, then from the project root:

```bash
npm install
npm test
npm run dev
```

The UI is http://127.0.0.1:5173 and proxies `/api` to http://127.0.0.1:8787 . UI edits reload in the browser. Restart `npm run dev` after a change to the API or the corpus.

`data/delivery.sqlite` is created on first launch. It is gitignored. Delete it to rebuild the seed. Changing `SEED_VERSION` in `src/engine/types.ts` also rebuilds it, which drops notes ingested on the previous version.

Copy `.env.example` to `.env` only if you want a model. The app reads the environment from the process. `npm run dev` does not load `.env` by itself. On PowerShell:

```powershell
$env:LLM_API_KEY = "..."
$env:LLM_MODEL = "gpt-4o-mini"
npm run dev
```

Leave the variables unset to use extractive answers. That mode is what the tests cover, and it is enough for the demo.

## Production on one machine

```bash
npm run build
$env:NODE_ENV = "production"
npm start
```

Open http://127.0.0.1:8787 . The same process serves the built UI and the API.

## Render

Render fits this app better than a static host, because the API and SQLite run in one Node process.

- Environment: Node 22
- Build command: `npm ci && npm run build`
- Start command: `npm start`
- Health check path: `/api/health`

Or deploy the Dockerfile. The container listens on 8787.

Set `DATA_PATH` to a persistent disk if ingested notes should survive a restart. Without a disk, a new container rebuilds the sample seed and previous notes are gone. The seed itself is enough for the hackathon demo.

`PORT` is honoured. Local dev binds to `127.0.0.1`. A production start binds to `0.0.0.0` so a host can reach it. Set `HOST` if you need a different interface.

## Tests

```bash
npm test
```

The suite covers BM25, the research questions, the supersedes walk, refusals, citation stripping, ingest, and a SQLite round-trip. `npm run typecheck` covers the UI and the server.
