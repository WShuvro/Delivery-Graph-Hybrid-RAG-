# Architecture

Delivery Graph answers a question in two calls. `POST /api/retrieve` searches. `POST /api/answer` may only read the passages stored for that search id. There is no path that sends a question straight to a model.

```mermaid
flowchart LR
  Q[Question] --> L[Entity linking]
  Q --> B[BM25]
  B --> S[Seed nodes evidenced by the top passages]
  L --> G[Weighted walk, 2 hops]
  S --> G
  G --> F[Reciprocal rank fusion]
  B --> F
  E[Embeddings, only if configured] --> F
  F --> P[Context pack]
  P --> A[Answer]
  A --> V[Citation check]
```

## Search

**Entity linking.** Record titles and aliases are matched as phrases, longest first, so “DXP shared pipeline” is not swallowed by a shorter name. A match on the title scores higher than a match on an alias.

**Lexical seeds.** The top BM25 passages pull in the records they evidence. A question that names an incident can reach the risk that the runbook is about, even when the risk’s name is not in the question.

**Graph walk.** From those seeds the walk goes two hops. Edges are undirected for neighbourhood, and the path keeps its direction for the trace. Weights prefer a change of decision over a shared project:

| Relationship | Weight |
| --- | --- |
| supersedes | 1.00 |
| mitigates | 0.95 |
| raises | 0.92 |
| learned from | 0.90 |
| depends on | 0.88 |
| owned by | 0.85 |
| rejects | 0.84 |
| uses | 0.72 |
| part of | 0.38 |

Each hop multiplies by 0.78. “Same project” is deliberately weak, so asking about Aveeno does not make every Aveeno note look equally relevant.

**Rank fusion.** BM25 (Okapi, k1 1.2, b 0.75) and the graph list are fused with reciprocal rank fusion, k = 60. Embeddings are a third list only when `EMBEDDING_MODEL` and an API key are set. The trace shows each passage’s rank on each list.

**When to refuse.** Question words are removed, then any phrase that linked to a record. What remains has to appear in the top passages. “What is Mira Chen’s favorite tea?” links Mira Chen and then refuses, because tea is not in the record. “What is the budget code for the Dubai office relocation?” links nothing and refuses. A question that is only a project name returns a short briefing of that project’s records, still cited.

## Answer

The extractive composer picks sentences from the context pack that add query terms the previous sentence did not already cover. It does not paraphrase.

If a model key is set, the record agent writes the second step. It is connected to this knowledge map: every question is searched first, and the model may use only the passages from that search. `verifyGrounding` deletes unknown ids and drops any sentence left without a citation. If the search itself is a refusal, the agent stops and the refusal is kept. If the model writes nothing citable, the extractive answer is kept and the response says why. Without a model key, the agent still searches, then copies sentences from those notes.

## Storage

SQLite (`node:sqlite`) is the system of record: nodes, edges, documents, chunks, recent searches, and cached embedding vectors. BM25 and the adjacency lists are derived in memory when the process loads, because the corpus is small and a derived index cannot drift from the rows.

Ingest writes the new document and chunks, adds `MENTIONED_IN` edges where an existing record’s name appears, optionally creates a decision or risk node, and saves the snapshot in one transaction.

## Corpus

The corpus uses ActiveCollab project names and an assumed delivery story, so the graph has to do work:

- ADR-021 supersedes the payload-hash publish check after the December Aveeno duplicate publish. The question names the old rule. The current rule is a hop away.
- Propelhealth Forward is built in Next.js. The WordPress spike is still in the corpus, marked superseded.
- The DXP shared pipeline boundary raises the shared-fate risk. Aveeno drops and Propelhealth previews depend on that boundary.
- Two questions have no source at all. They must not be answered from a nearby record.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | process, model, record agent, embeddings |
| POST | `/api/agent` | record agent: search the knowledge map, then a grounded answer |
| GET | `/api/stats` | counts and projects |
| GET | `/api/graph` | records and relationships, without document edges |
| GET | `/api/nodes/:id` | dossier |
| GET | `/api/records` | registry rows |
| POST | `/api/retrieve` | step 1 |
| POST | `/api/answer` | step 2, bound to a retrieval id |
| POST | `/api/documents` | ingest |
| POST | `/api/evaluate` | research-question suite |
