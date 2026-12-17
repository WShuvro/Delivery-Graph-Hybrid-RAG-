# Delivery Graph

A GraphRAG assistant for project delivery knowledge. It answers questions about decisions, risks, and lessons by searching a knowledge graph and a document store first, then writing only from what that search returned. Every factual sentence keeps a citation. If the record does not contain the answer, the system says so.

This is the Hybrid RAG / GraphRAG entry (innovation area 6) for the SJ Innovation AI Hackathon Q4-26.

The sample corpus uses ActiveCollab project names you already work on: Aveeno, Propelhealth Forward, Phoneblasterpro Phase 3, and the shared DXP brand pipeline. The decisions, risks, and lessons are an assumed story so the graph has something to search. They are not a copy of the real task history. Sample owners are not the real team.

## What you can do

- **Ask.** Search runs, the graph walk and the ranked passages appear, then the answer is written. A second request cannot answer without that search id.
- **Graph.** Decisions, risks, people, and systems, with the relationships that matter: supersedes, raises, mitigates, depends on.
- **Registry.** The same records as a table.
- **Ingest.** Paste a note. It is chunked into SQLite and linked to every record it names.
- **Evaluation.** Fourteen research questions. Twelve must hit a known source. Two must refuse.

## Run

Node 22 or newer.

```bash
npm install
npm run dev
```

Open http://127.0.0.1:5173 . The API listens on http://127.0.0.1:8787 . The first launch builds `data/delivery.sqlite` from the seed.

```bash
npm test
npm run build
npm start
```

`npm start` serves the built UI and the API on port 8787.

## Model, optional

Without a key, the record agent still searches the knowledge map and copies sentences from the notes it found. With a Gemini key, Gemini writes that second step. A sentence with no real citation is dropped either way.

```bash
LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
LLM_API_KEY=...
LLM_MODEL=gemini-2.5-flash
```

Set `EMBEDDING_MODEL` (for example `text-embedding-3-small`) to add a dense rank list. It is fused with BM25 and the graph. If it is unset, dense retrieval stays off and the trace says so.

## Submission map

| Requirement | Where |
| --- | --- |
| Source repository | this project |
| Live URL | deploy the container or `npm start` on Render |
| Architecture | [docs/architecture.md](docs/architecture.md) |
| Setup | [docs/setup.md](docs/setup.md) |
| Demonstration | [docs/demo-script.md](docs/demo-script.md) |

## Layout

```
src/engine     retrieval, BM25, fusion, grounding, evaluation
src/seed       ActiveCollab-named sample corpus
src/db         SQLite store
src/server     HTTP API
src/web        the product UI
tests          retrieval, refusal, ingest, and the database round-trip
```
