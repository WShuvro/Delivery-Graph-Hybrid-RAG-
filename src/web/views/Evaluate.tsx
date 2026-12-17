import { useState } from 'react'
import type { EvalRow } from '../../engine/types.js'
import { runEvaluation } from '../api.js'

export function EvaluateView() {
  const [rows, setRows] = useState<EvalRow[] | null>(null)
  const [passed, setPassed] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run() {
    setBusy(true)
    setError(null)
    try {
      const result = await runEvaluation()
      setRows(result.rows)
      setPassed(result.passed)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Evaluation failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="view">
      <div className="view-head">
        <p className="kicker">Research questions</p>
        <h1>Check that the answers come from the notes.</h1>
        <p className="lede">
          Press Run the set. These research questions test the search the record agent must run before it answers. A pass means that search found the note that contains the answer. Two questions have no note at all, such as a favorite tea. Those must refuse. A refusal on those two is a pass.
        </p>
      </div>
      <button className="primary" type="button" onClick={() => void run()} disabled={busy}>
        {busy ? 'Running…' : 'Run the set'}
      </button>
      {error ? <p className="error" style={{ marginTop: 12 }}>{error}</p> : null}
      {rows ? (
        <>
          <div className="scoreline" style={{ margin: '18px 0' }}>
            <strong>{passed}/{rows.length}</strong>
            <span className="muted">questions passed on this index</span>
          </div>
          <div className="table-wrap">
            <table className="eval-table">
              <thead>
                <tr>
                  <th>Question</th>
                  <th>Result</th>
                  <th>Top passages</th>
                  <th>ms</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.question}</td>
                    <td className={row.pass ? 'pass' : 'fail'}>{row.pass ? 'Pass' : 'Fail'}<div className="small muted">{row.detail}</div></td>
                    <td className="small">{row.topTitles.join(' · ') || '—'}</td>
                    <td>{row.ms}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  )
}
