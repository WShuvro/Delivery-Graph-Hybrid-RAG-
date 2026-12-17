import { useEffect, useState } from 'react'
import { loadRecords, type RecordRow } from '../api.js'

const FILTERS = [
  ['decision', 'Decisions'],
  ['risk', 'Risks'],
  ['lesson', 'Lessons'],
  ['product', 'Products'],
  ['person', 'People'],
  ['system', 'Systems'],
  ['project', 'Projects'],
] as const

const HELP: Record<(typeof FILTERS)[number][0] | 'all', string> = {
  all: 'Every record in the delivery list. Click a row to open that circle on the map.',
  decision: 'A decision is a rule the team accepted. Click a row to see whether it replaced an older rule.',
  risk: 'A risk is something that can still go wrong. Click a row to see which decision raised it.',
  lesson: 'A lesson is what the team changed after something went wrong.',
  product: 'A product is a brand task inside DXP | JnJ - USA | Avengers, such as Aveeno or OGX. It is not its own project.',
  person: 'Sample owners used in the demo. They are not the real team.',
  system: 'Tools the work uses, such as Next.js or the release queue.',
  project: 'The ActiveCollab projects. Avengers holds the brand tasks.',
}

export function RegistryView({ onOpenNode }: { onOpenNode: (id: string) => void }) {
  const [type, setType] = useState<(typeof FILTERS)[number][0] | 'all'>('decision')
  const [rows, setRows] = useState<RecordRow[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    loadRecords(type === 'all' ? undefined : type)
      .then((payload) => {
        setRows(payload.records)
        setError(null)
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load records.'))
  }, [type])

  return (
    <div className="view">
      <div className="view-head">
        <p className="kicker">Registry</p>
        <h1>The list behind the map.</h1>
        <p className="lede">{HELP[type]}</p>
      </div>
      <div className="filters">
        <button type="button" className="chip" aria-pressed={type === 'all'} onClick={() => setType('all')}>All</button>
        {FILTERS.map(([key, label]) => (
          <button key={key} type="button" className="chip" aria-pressed={type === key} onClick={() => setType(key)}>
            {label}
          </button>
        ))}
      </div>
      {error ? <p className="error">{error}</p> : null}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Record</th>
              <th>Project</th>
              <th>Status</th>
              <th>Owner</th>
              <th>Date</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} onClick={() => onOpenNode(row.id)}>
                <td>
                  <strong>{row.title}</strong>
                  <div className="summary-clamp small">{row.summary}</div>
                </td>
                <td>{row.project ?? row.role ?? '—'}</td>
                <td>{row.status ?? row.severity ?? '—'}</td>
                <td>{row.owner ?? '—'}</td>
                <td>{row.date ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
