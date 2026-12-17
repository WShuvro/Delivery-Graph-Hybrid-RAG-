import { useEffect, useState } from 'react'
import type { AnswerResponse, RetrievalResult } from '../../engine/types.js'
import { answer, loadQuestions, retrieve, type Health, type QuestionItem } from '../api.js'

interface Turn {
  question: string
  retrieval: RetrievalResult | null
  answer: AnswerResponse | null
  error: string | null
}

export function AskView({
  health,
  projects,
  onOpenNode,
}: {
  health: Health | null
  projects: Array<{ id: string; title: string }>
  onOpenNode: (id: string) => void
}) {
  const [question, setQuestion] = useState('')
  const [projectId, setProjectId] = useState<string>('')
  const [prefer, setPrefer] = useState<'model' | 'extractive'>('extractive')
  const [questions, setQuestions] = useState<QuestionItem[]>([])
  const [turn, setTurn] = useState<Turn | null>(null)
  const [history, setHistory] = useState<Turn[]>([])
  const [activeCite, setActiveCite] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    loadQuestions().then((payload) => setQuestions(payload.questions)).catch(() => setQuestions([]))
  }, [])

  useEffect(() => {
    if (health?.model) setPrefer('model')
  }, [health?.model])

  async function submit(nextQuestion = question) {
    const trimmed = nextQuestion.trim()
    if (trimmed.length < 3 || busy) return
    setQuestion(trimmed)
    setBusy(true)
    setActiveCite(null)
    setTurn({ question: trimmed, retrieval: null, answer: null, error: null })
    try {
      const retrieval = await retrieve(trimmed, projectId || null)
      setTurn({ question: trimmed, retrieval, answer: null, error: null })
      const written = await answer(retrieval.id, prefer)
      const done = { question: trimmed, retrieval, answer: written, error: null }
      setTurn(done)
      setHistory((items) => [done, ...items.filter((item) => item.question !== trimmed)].slice(0, 8))
    } catch (error) {
      setTurn({
        question: trimmed,
        retrieval: null,
        answer: null,
        error: error instanceof Error ? error.message : 'The search failed.',
      })
    } finally {
      setBusy(false)
    }
  }

  const retrieval = turn?.retrieval
  const titles = new Map<string, string>()
  retrieval?.entities.forEach((entity) => titles.set(entity.nodeId, entity.title))
  retrieval?.expanded.forEach((node) => titles.set(node.nodeId, node.title))

  return (
    <div className="view">
      <div className="ask-copy">
        <p className="kicker">Step 1 search · Step 2 answer</p>
        <h1>Ask the delivery record.</h1>
        <p className="lede">
          The graph and the document store are searched first. The answer is written only from those passages, then every citation is checked.
        </p>
      </div>
      <div className="ask-layout" style={{ marginTop: 18 }}>
        <section>
          <form
            className="composer"
            onSubmit={(event) => {
              event.preventDefault()
              void submit()
            }}
          >
            <label className="sr-only" htmlFor="question">Question</label>
            <textarea
              id="question"
              value={question}
              placeholder="Why was the payload-hash publish check abandoned for Aveeno?"
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  void submit()
                }
              }}
            />
            <div className="composer-bar">
              <div className="controls">
                <select aria-label="Prefer a project" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
                  <option value="">All projects</option>
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>{project.title}</option>
                  ))}
                </select>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={prefer === 'model'}
                    disabled={!health?.model}
                    onChange={(event) => setPrefer(event.target.checked ? 'model' : 'extractive')}
                  />
                  {health?.model ? 'Synthesize with model' : 'Model off — extractive answers'}
                </label>
              </div>
              <button className="primary" type="submit" disabled={busy || question.trim().length < 3}>
                {busy ? 'Searching…' : 'Search, then answer'}
              </button>
            </div>
          </form>
          <div className="chips">
            {[...questions.filter((item) => !item.expectRefusal).slice(0, 6), ...questions.filter((item) => item.expectRefusal)].map((item) => (
              <button
                key={item.id}
                type="button"
                className={item.expectRefusal ? 'chip quiet' : 'chip'}
                onClick={() => void submit(item.question)}
              >
                {item.expectRefusal ? `No record: ${item.question}` : item.question}
              </button>
            ))}
          </div>

          {turn?.error ? <p className="error" style={{ marginTop: 16 }}>{turn.error}</p> : null}

          {turn && !turn.error ? (
            <article className="answer-block">
              <div className="meta-row">
                <span className="badge">Step 2</span>
                {turn.answer ? (
                  <span className={turn.answer.mode === 'refusal' ? 'badge warn' : 'badge good'}>
                    {turn.answer.mode === 'model' ? 'Model, citations checked' : turn.answer.mode}
                  </span>
                ) : (
                  <span className="badge">{turn.retrieval ? 'Writing from the retrieved passages' : 'Searching'}</span>
                )}
              </div>
              {!turn.retrieval ? <p className="muted">Searching the graph and the document store.</p> : null}
              {turn.retrieval && !turn.answer ? <p className="muted">Search finished. Writing from those passages.</p> : null}
              {turn.answer ? (
                <>
                  <p className={turn.answer.mode === 'refusal' ? 'answer-prose refusal' : 'answer-prose'}>
                    <AnswerText text={turn.answer.text} active={activeCite} onCite={setActiveCite} />
                  </p>
                  {turn.answer.warning ? <p className="warning">{turn.answer.warning}</p> : null}
                  {turn.answer.droppedSentences > 0 ? (
                    <p className="warning">{turn.answer.droppedSentences} uncited sentence{turn.answer.droppedSentences === 1 ? '' : 's'} removed.</p>
                  ) : null}
                </>
              ) : null}
              {retrieval && retrieval.passages.length > 0 ? (
                <div className="passages">
                  {retrieval.passages.map((passage) => (
                    <article
                      key={passage.chunkId}
                      id={`passage-${passage.chunkId}`}
                      className="passage"
                      data-active={activeCite === passage.chunkId}
                    >
                      <header>
                        <h3>{passage.documentTitle}</h3>
                        <span className="muted small">{passage.kind}</span>
                      </header>
                      <p>{passage.text}</p>
                      <div className="scores">
                        <span>
                          BM25 {passage.ranks.bm25 ? `#${passage.ranks.bm25}` : '—'} · Graph {passage.ranks.graph ? `#${passage.ranks.graph}` : '—'}
                          {retrieval.channels.includes('dense') ? ` · Dense ${passage.ranks.dense ? `#${passage.ranks.dense}` : '—'}` : ''}
                        </span>
                        <span>fused {passage.fused.toFixed(3)}</span>
                      </div>
                      <div className="bar"><span style={{ width: `${Math.min(100, passage.fused * 1400)}%` }} /></div>
                    </article>
                  ))}
                </div>
              ) : null}
            </article>
          ) : null}

          {history.length > 1 ? (
            <div className="history">
              <p className="kicker">This session</p>
              {history.slice(1).map((item) => (
                <button key={item.question} type="button" onClick={() => setTurn(item)}>
                  {item.question}
                </button>
              ))}
            </div>
          ) : null}
        </section>

        <aside className="panel" aria-live="polite">
          <h2>Retrieval</h2>
          {!retrieval ? (
            <ol className="small">
              <li>Link names in the question to records.</li>
              <li>Walk two hops. Supersedes, mitigates, and depends-on count more than “same project”.</li>
              <li>Rank passages with BM25, fuse them with graph proximity, and add embeddings only when a model is configured.</li>
              <li>Refuse when the residual question is not in those passages.</li>
            </ol>
          ) : (
            <>
              <div className="step">
                <div className="meta-row"><span className="badge">Step 1</span><span>{retrieval.channels.join(' + ')}</span></div>
                <p className="small">{retrieval.mode === 'refusal' ? 'Search completed. The answer will not guess.' : 'Search completed. These records are the only material the answer may use.'}</p>
              </div>
              <div className="step">
                <strong className="small">Linked</strong>
                {retrieval.entities.length === 0 ? <p className="muted small">No record name matched the question.</p> : (
                  <div className="chips">
                    {retrieval.entities.map((entity) => (
                      <button key={entity.nodeId} type="button" className="chip" onClick={() => onOpenNode(entity.nodeId)}>
                        {entity.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="step">
                <strong className="small">Graph walk</strong>
                <ol>
                  {orderedWalk(retrieval.expanded).map((node) => (
                    <li key={node.nodeId} className="small">
                      <button type="button" className="text-button" onClick={() => onOpenNode(node.nodeId)}>
                        {formatPath(node.path, titles)}
                      </button>
                    </li>
                  ))}
                </ol>
                {retrieval.expanded.every((node) => node.distance === 0) ? <p className="muted small">The match stayed on the linked record.</p> : null}
              </div>
              {retrieval.refusal ? <p className="warning">{retrieval.refusal}</p> : null}
            </>
          )}
        </aside>
      </div>
    </div>
  )
}

function AnswerText({ text, active, onCite }: { text: string; active: string | null; onCite: (id: string) => void }) {
  const parts = text.split(/(\[[a-zA-Z0-9_-]+\])/g)
    const ids = [...new Set(parts.filter((part) => part.startsWith('[')))]
  const numbers = new Map(ids.map((token, index) => [token.slice(1, -1), index + 1]))
  return (
    <>
      {parts.map((part, index) => {
        const match = part.match(/^\[([a-zA-Z0-9_-]+)\]$/)
        if (!match?.[1]) return <span key={index}>{part}</span>
        const id = match[1]
        return (
          <button
            key={index}
            type="button"
            className="cite"
            aria-current={active === id ? 'true' : undefined}
            aria-label={`Source ${numbers.get(id)}`}
            onClick={() => {
              onCite(id)
              document.getElementById(`passage-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
            }}
          >
            {numbers.get(id)}
          </button>
        )
      })}
    </>
  )
}

function orderedWalk<T extends { distance: number; score: number; path: Array<{ type: string }> }>(nodes: T[]): T[] {
  const interesting = new Set(['SUPERSEDES', 'MITIGATES', 'RAISES', 'LEARNED_FROM', 'DEPENDS_ON', 'REJECTS'])
  return nodes
    .filter((node) => node.distance > 0)
    .sort((left, right) => {
      const rank = (node: T) => (node.path.some((step) => interesting.has(step.type)) ? 0 : 1)
      return rank(left) - rank(right) || right.score - left.score
    })
    .slice(0, 6)
}

function formatPath(path: Array<{ fromId: string; type: string; toId: string }>, titles: Map<string, string>) {
  const last = path[path.length - 1]
  if (!last) return ''
  const from = titles.get(last.fromId) ?? last.fromId
  const to = titles.get(last.toId) ?? last.toId
  return `${from} ${last.type.toLowerCase().replaceAll('_', ' ')} ${to}`
}
