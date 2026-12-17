import { useEffect, useState, type FormEvent } from 'react'
import { ingestDocument, type IngestResponse } from '../api.js'

export function IngestView({
  projects,
  onOpenNode,
}: {
  projects: Array<{ id: string; title: string }>
  onOpenNode: (id: string) => void
}) {
  const [title, setTitle] = useState('')
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '')

  useEffect(() => {
    if (!projectId && projects[0]) setProjectId(projects[0].id)
  }, [projectId, projects])
  const [kind, setKind] = useState('note')
  const [authoredAt, setAuthoredAt] = useState(() => new Date().toISOString().slice(0, 10))
  const [body, setBody] = useState('')
  const [createRecord, setCreateRecord] = useState<'' | 'decision' | 'risk'>('')
  const [result, setResult] = useState<IngestResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const response = await ingestDocument({
        title,
        projectId: projectId || null,
        kind,
        body,
        authoredAt,
        createRecord: createRecord || null,
      })
      setResult(response)
    } catch (reason) {
      setResult(null)
      setError(reason instanceof Error ? reason.message : 'Could not store the note.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="view">
      <div className="view-head">
        <p className="kicker">Ingest</p>
        <h1>Add a task note.</h1>
        <p className="lede">
          Paste a note from a task. It is saved, and if it names a project, a product, or a decision, that circle is linked. Then ask about it on the Ask page. The answer can only use words that are in the note.
        </p>
      </div>
      <form className="form" onSubmit={(event) => void submit(event)}>
        <label>
          Title
          <input value={title} onChange={(event) => setTitle(event.target.value)} required minLength={3} />
        </label>
        <div className="form-row">
          <label>
            Project
            <select value={projectId} onChange={(event) => setProjectId(event.target.value)}>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>{project.title}</option>
              ))}
            </select>
          </label>
          <label>
            Kind
            <select value={kind} onChange={(event) => setKind(event.target.value)}>
              {['note', 'meeting', 'adr', 'incident', 'lesson', 'runbook'].map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </label>
          <label>
            Date
            <input type="date" value={authoredAt} onChange={(event) => setAuthoredAt(event.target.value)} required />
          </label>
        </div>
        <label>
          Also create a graph record
          <select value={createRecord} onChange={(event) => setCreateRecord(event.target.value as '' | 'decision' | 'risk')}>
            <option value="">Document only</option>
            <option value="decision">Decision</option>
            <option value="risk">Risk</option>
          </select>
        </label>
        <label>
          Body
          <textarea value={body} onChange={(event) => setBody(event.target.value)} required minLength={40} placeholder="Write the note in plain sentences. Name the decision, system, or person it refers to." />
        </label>
        <button className="primary" type="submit" disabled={busy} style={{ justifySelf: 'start' }}>
          {busy ? 'Indexing…' : 'Index this note'}
        </button>
      </form>
      {error ? <p className="error" style={{ marginTop: 12 }}>{error}</p> : null}
      {result ? (
        <div className="ingest-result">
          <p className="kicker">Indexed</p>
          <p>{result.chunkCount} passage{result.chunkCount === 1 ? '' : 's'} stored. Linked records:</p>
          <div className="linked">
            {result.linked.length === 0 ? <span className="muted">No existing record was named.</span> : null}
            {result.linked.map((node) => (
              <button key={node.id} type="button" className="chip" onClick={() => onOpenNode(node.id)}>
                {node.type}: {node.title}
              </button>
            ))}
          </div>
          {result.nodeId ? (
            <p><button type="button" className="ghost" onClick={() => onOpenNode(result.nodeId ?? '')}>Open the new record</button></p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
