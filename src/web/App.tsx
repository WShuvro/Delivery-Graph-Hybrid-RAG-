import { useEffect, useState } from 'react'
import { loadHealth, loadStats, type Health, type Stats } from './api.js'
import { AskView } from './views/Ask.js'
import { EvaluateView } from './views/Evaluate.js'
import { GraphView } from './views/Graph.js'
import { IngestView } from './views/Ingest.js'
import { RegistryView } from './views/Registry.js'

const VIEWS = [
  ['ask', 'Ask'],
  ['graph', 'Graph'],
  ['registry', 'Registry'],
  ['ingest', 'Ingest'],
  ['evaluate', 'Evaluation'],
] as const

type ViewName = (typeof VIEWS)[number][0]

function readRoute(): { view: ViewName; id: string | null } {
  const raw = window.location.hash.replace(/^#/, '') || 'ask'
  const [name, id] = raw.split('/')
  const view = VIEWS.some(([key]) => key === name) ? (name as ViewName) : 'ask'
  return { view, id: id ?? null }
}

export function App() {
  const [route, setRoute] = useState(readRoute)
  const [stats, setStats] = useState<Stats | null>(null)
  const [health, setHealth] = useState<Health | null>(null)
  const [offline, setOffline] = useState<string | null>(null)

  useEffect(() => {
    const onHash = () => setRoute(readRoute())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    let cancelled = false
    Promise.all([loadStats(), loadHealth()])
      .then(([nextStats, nextHealth]) => {
        if (cancelled) return
        setStats(nextStats)
        setHealth(nextHealth)
        setOffline(null)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setOffline(error instanceof Error ? error.message : 'The API is not running.')
      })
    return () => {
      cancelled = true
    }
  }, [route.view])

  function go(view: ViewName, id?: string) {
    window.location.hash = id ? `${view}/${id}` : view
  }

  return (
    <div className="shell">
      <aside className="rail">
        <div className="brand">
          <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="3" fill="#2a261f" />
            <path d="M8 22 L16 10 L24 18" stroke="#d7b08a" strokeWidth="1.5" fill="none" />
            <circle cx="8" cy="22" r="2.2" fill="#efeae1" />
            <circle cx="16" cy="10" r="2.2" fill="#1f8a80" />
            <circle cx="24" cy="18" r="2.2" fill="#c46a45" />
          </svg>
          <div>
            <div className="wordmark">Delivery Graph</div>
            <p className="eyebrow">Hybrid RAG · area 6</p>
          </div>
        </div>
        <nav className="nav" aria-label="Sections">
          {VIEWS.map(([key, label]) => (
            <button key={key} type="button" aria-current={route.view === key ? 'page' : undefined} onClick={() => go(key)}>
              {label}
            </button>
          ))}
        </nav>
        <div className="rail-stats">
          <div><strong>{stats?.nodes ?? '—'}</strong> records</div>
          <div><strong>{stats?.edges ?? '—'}</strong> links</div>
          <div><strong>{stats?.documents ?? '—'}</strong> documents</div>
          <div><strong>{stats?.chunks ?? '—'}</strong> passages</div>
        </div>
        <p className="rail-note">
          Project names follow the ActiveCollab list. Sample owners are not the real team. Search, citations, and refusals are the real system.
        </p>
      </aside>
      <main className="main">
        {offline ? (
          <div className="view">
            <p className="error">Cannot reach the API. Start it with npm run dev, then refresh. {offline}</p>
          </div>
        ) : route.view === 'ask' ? (
          <AskView health={health} projects={stats?.projects ?? []} onOpenNode={(id) => go('graph', id)} />
        ) : route.view === 'graph' ? (
          <GraphView focusId={route.id} onOpenNode={(id) => go('graph', id)} />
        ) : route.view === 'registry' ? (
          <RegistryView onOpenNode={(id) => go('graph', id)} />
        ) : route.view === 'ingest' ? (
          <IngestView projects={stats?.projects ?? []} onOpenNode={(id) => go('graph', id)} />
        ) : (
          <EvaluateView />
        )}
      </main>
    </div>
  )
}
