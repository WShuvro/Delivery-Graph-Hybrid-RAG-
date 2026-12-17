import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
} from 'd3-force'
import type { Simulation, SimulationLinkDatum, SimulationNodeDatum } from 'd3-force'
import { loadGraph, loadNode, type Dossier, type GraphPayload } from '../api.js'

const COLORS: Record<string, string> = {
  project: '#1a1814',
  product: '#2f5d8c',
  decision: '#0f5c56',
  risk: '#a24b2a',
  lesson: '#8a6a2f',
  person: '#3d4c5c',
  system: '#5c6b73',
}

const KIND_LABEL: Record<string, string> = {
  project: 'Project',
  product: 'Product',
  decision: 'Decision',
  risk: 'Risk',
  lesson: 'Lesson',
  person: 'Person',
  system: 'System',
}

type GNode = SimulationNodeDatum & {
  id: string
  type: string
  title: string
  projectId: string | null
}
type GLink = SimulationLinkDatum<GNode> & { type: string }

export function GraphView({ focusId, onOpenNode }: { focusId: string | null; onOpenNode: (id: string) => void }) {
  const [graph, setGraph] = useState<GraphPayload | null>(null)
  const [type, setType] = useState('all')
  const [project, setProject] = useState('all')
  const [error, setError] = useState<string | null>(null)
  const [dossier, setDossier] = useState<Dossier | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const viewRef = useRef<HTMLDivElement>(null)
  const [camera, setCamera] = useState({ x: 0, y: 0, k: 1 })
  const [panning, setPanning] = useState(false)
  const panRef = useRef<{ pointerId: number; x: number; y: number; cx: number; cy: number } | null>(null)
  const notesDrag = useRef(false)
  const [notesWidth, setNotesWidth] = useState(320)
  const [size, setSize] = useState({ width: 800, height: 640 })
  const [tick, setTick] = useState(0)
  const nodesRef = useRef<GNode[]>([])
  const linksRef = useRef<GLink[]>([])
  const simRef = useRef<Simulation<GNode, GLink> | null>(null)

  useEffect(() => {
    loadGraph().then(setGraph).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load the graph.'))
  }, [])

  useEffect(() => {
    const element = stageRef.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      if (notesDrag.current) return
      setSize({ width: element.clientWidth, height: element.clientHeight })
    })
    observer.observe(element)
    setSize({ width: element.clientWidth, height: element.clientHeight })
    return () => observer.disconnect()
  }, [])

  const filtered = useMemo(() => {
    if (!graph) return { nodes: [], edges: [] }
    let allowed = new Set(graph.nodes.map((node) => node.id))
    if (project !== 'all') {
      const inProject = new Set(graph.nodes.filter((node) => node.id === project || node.projectId === project).map((node) => node.id))
      allowed = new Set(inProject)
      for (const edge of graph.edges) {
        if (inProject.has(edge.source)) allowed.add(edge.target)
        if (inProject.has(edge.target)) allowed.add(edge.source)
      }
    }
    const nodes = graph.nodes.filter((node) => allowed.has(node.id) && (type === 'all' || node.type === type))
    const ids = new Set(nodes.map((node) => node.id))
    const edges = graph.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target))
    return { nodes, edges }
  }, [graph, project, type])

  useEffect(() => {
    if (filtered.nodes.length === 0 || size.width < 20) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const prior = new Map(nodesRef.current.map((node) => [node.id, node]))
    const reuse = prior.size === filtered.nodes.length && filtered.nodes.every((node) => prior.has(node.id))
    const simNodes: GNode[] = filtered.nodes.map((node, index) => {
      const angle = (index / filtered.nodes.length) * Math.PI * 2
      const old = reuse ? prior.get(node.id) : undefined
      return {
        ...node,
        x: old?.x ?? size.width / 2 + Math.cos(angle) * 160,
        y: old?.y ?? size.height / 2 + Math.sin(angle) * 160,
      }
    })
    const byId = new Map(simNodes.map((node) => [node.id, node]))
    const simLinks: GLink[] = filtered.edges.flatMap((edge) => {
      const source = byId.get(edge.source)
      const target = byId.get(edge.target)
      if (!source || !target) return []
      return [{ source, target, type: edge.type }]
    })
    const crowded = simNodes.length > 28
    const simulation = forceSimulation(simNodes)
      .force('link', forceLink<GNode, GLink>(simLinks).distance(crowded ? 70 : 120).strength(0.22))
      .force('charge', forceManyBody().strength(crowded ? -80 : -240))
      .force('center', forceCenter(size.width / 2, size.height / 2))
      .force('x', forceX(size.width / 2).strength(crowded ? 0.05 : 0.03))
      .force('y', forceY(size.height / 2).strength(crowded ? 0.05 : 0.03))
      .force('collide', forceCollide<GNode>().radius((node) => nodeRadius(linkCount(simLinks, node.id), node.type, false) + (labelShown(node, project) ? 14 : 8)))
      .force('labels', labelSeparation(project))
    nodesRef.current = simNodes
    linksRef.current = simLinks
    simRef.current = simulation
    setCamera({ x: 0, y: 0, k: 1 })
    let frame = 0
    const glideIntoPlace = () => {
      const starts = simNodes.map((node) => ({ x: node.x ?? 0, y: node.y ?? 0 }))
      fitNodes(simNodes, size.width, size.height, project)
      const targets = simNodes.map((node) => ({ x: node.x ?? 0, y: node.y ?? 0 }))
      simNodes.forEach((node, index) => {
        node.x = starts[index]?.x ?? node.x
        node.y = starts[index]?.y ?? node.y
      })
      const started = performance.now()
      const step = (now: number) => {
        const t = Math.min(1, (now - started) / 700)
        const eased = 1 - (1 - t) ** 3
        simNodes.forEach((node, index) => {
          const from = starts[index]
          const to = targets[index]
          if (!from || !to) return
          node.x = from.x + (to.x - from.x) * eased
          node.y = from.y + (to.y - from.y) * eased
          node.vx = 0
          node.vy = 0
        })
        setTick((value) => value + 1)
        if (t < 1) frame = requestAnimationFrame(step)
      }
      frame = requestAnimationFrame(step)
    }
    if (reduce) {
      simulation.stop()
      for (let i = 0; i < 320; i += 1) simulation.tick()
      fitNodes(simNodes, size.width, size.height, project)
    } else if (reuse) {
      simulation.stop()
      fitNodes(simNodes, size.width, size.height, project)
    } else {
      simulation.on('tick', () => {
        clampToStage(simNodes, size.width, size.height, project)
        setTick((value) => value + 1)
      })
      simulation.on('end', glideIntoPlace)
    }
    setTick((value) => value + 1)
    return () => {
      simulation.stop()
      cancelAnimationFrame(frame)
    }
  }, [filtered, size.width, size.height, project])

  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = svg.getBoundingClientRect()
      const px = event.clientX - rect.left
      const py = event.clientY - rect.top
      const factor = event.deltaY < 0 ? 1.12 : 0.9
      setCamera((current) => zoomAt(current, px, py, factor))
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(() => {
    if (!focusId) {
      setDossier(null)
      return
    }
    loadNode(focusId).then(setDossier).catch(() => setDossier(null))
  }, [focusId])

  const projects = graph?.nodes.filter((node) => node.type === 'project') ?? []
  const neighborIds = new Set<string>()
  if (focusId) {
    for (const link of linksRef.current) {
      const source = nodeOf(link.source)
      const target = nodeOf(link.target)
      if (source?.id === focusId && target) neighborIds.add(target.id)
      if (target?.id === focusId && source) neighborIds.add(source.id)
    }
  }

  function notesLimit(width: number) {
    const viewWidth = viewRef.current?.clientWidth ?? 1200
    const max = Math.max(360, Math.min(680, viewWidth - 340))
    return Math.round(Math.min(max, Math.max(280, width)))
  }

  function onResizeDown(event: PointerEvent<HTMLButtonElement>) {
    const view = viewRef.current
    if (!view) return
    notesDrag.current = true
    simRef.current?.stop()
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      /* The drag still tracks while the pointer stays on the handle. */
    }
    event.currentTarget.dataset.dragging = 'true'
    event.currentTarget.dataset.startX = String(event.clientX)
    event.currentTarget.dataset.startWidth = String(notesWidth)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  function onResizeMove(event: PointerEvent<HTMLButtonElement>) {
    if (!notesDrag.current) return
    const startX = Number(event.currentTarget.dataset.startX)
    const startWidth = Number(event.currentTarget.dataset.startWidth)
    setNotesWidth(notesLimit(startWidth + (startX - event.clientX)))
    const stage = stageRef.current
    if (!stage) return
    clampToStage(nodesRef.current, stage.clientWidth, stage.clientHeight, project)
    setTick((value) => value + 1)
  }

  function onResizeUp(event: PointerEvent<HTMLButtonElement>) {
    if (!notesDrag.current) return
    notesDrag.current = false
    event.currentTarget.removeAttribute('data-dragging')
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    const stage = stageRef.current
    if (stage) setSize({ width: stage.clientWidth, height: stage.clientHeight })
  }

  function onPanDown(event: PointerEvent<SVGSVGElement>) {
    if ((event.target as Element).closest('[data-node]')) return
    panRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, cx: camera.x, cy: camera.y }
    setPanning(true)
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      /* Drag still tracks while the pointer stays on the map. */
    }
  }

  function onPanMove(event: PointerEvent<SVGSVGElement>) {
    const pan = panRef.current
    if (!pan || pan.pointerId !== event.pointerId) return
    setCamera((current) => ({
      ...current,
      x: pan.cx + (event.clientX - pan.x),
      y: pan.cy + (event.clientY - pan.y),
    }))
  }

  function onPanUp(event: PointerEvent<SVGSVGElement>) {
    if (panRef.current?.pointerId !== event.pointerId) return
    panRef.current = null
    setPanning(false)
  }

  function zoomBy(factor: number) {
    const stage = stageRef.current
    const px = (stage?.clientWidth ?? 400) / 2
    const py = (stage?.clientHeight ?? 400) / 2
    setCamera((current) => zoomAt(current, px, py, factor))
  }

  function onResizeKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home') return
    event.preventDefault()
    if (event.key === 'Home') setNotesWidth(320)
    if (event.key === 'ArrowLeft') setNotesWidth((width) => notesLimit(width + 32))
    if (event.key === 'ArrowRight') setNotesWidth((width) => notesLimit(width - 32))
  }

  return (
    <div className="graph-view" ref={viewRef} style={{ '--notes-width': `${notesWidth}px` } as CSSProperties}>
      <div className="graph-stage" ref={stageRef}>
        <div className="graph-tools">
          <select aria-label="Record type" value={type} onChange={(event) => setType(event.target.value)}>
            <option value="all">All types</option>
            {Object.entries(KIND_LABEL).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
          <select aria-label="Project" value={project} onChange={(event) => setProject(event.target.value)}>
            <option value="all">All projects</option>
            {projects.map((item) => (
              <option key={item.id} value={item.id}>{item.title}</option>
            ))}
          </select>
          {Object.entries(COLORS).map(([key, color]) => (
            <span key={key} className="chip" style={{ borderColor: color }}>
              <i style={{ background: color, width: 8, height: 8, display: 'inline-block', borderRadius: 99, marginRight: 6 }} />
              {KIND_LABEL[key] ?? key}
            </span>
          ))}
        </div>
        {error ? <p className="error" style={{ position: 'absolute', bottom: 12, left: 12 }}>{error}</p> : null}
        <svg
          ref={svgRef}
          role="img"
          aria-label="Knowledge graph"
          data-tick={tick}
          data-panning={panning ? 'true' : 'false'}
          onPointerDown={onPanDown}
          onPointerMove={onPanMove}
          onPointerUp={onPanUp}
          onPointerCancel={onPanUp}
        >
          <g transform={`translate(${camera.x} ${camera.y}) scale(${camera.k})`}>
          {linksRef.current.map((link, index) => {
            const source = nodeOf(link.source)
            const target = nodeOf(link.target)
            if (source?.x == null || target?.x == null || source.y == null || target.y == null) return null
            return (
              <line
                key={`${source.id}-${target.id}-${index}`}
                x1={source.x}
                y1={source.y}
                x2={target.x}
                y2={target.y}
                stroke={link.type === 'SUPERSEDES' ? '#0f5c56' : link.type === 'RAISES' ? '#a24b2a' : '#b7ad9f'}
                strokeWidth={link.type === 'SUPERSEDES' ? 1.6 : 1}
              />
            )
          })}
          {[...nodesRef.current].sort((a, b) => Number(a.id === focusId) - Number(b.id === focusId)).map((node) => {
            const selected = node.id === focusId
            const showLabel = selected || node.id === hover || node.type === 'project' || node.type === 'product' || project !== 'all' || neighborIds.has(node.id)
            const radius = nodeRadius(linkCount(linksRef.current, node.id), node.type, selected)
            return (
              <g
                key={node.id}
                data-node={node.id}
                transform={`translate(${node.x ?? 0} ${node.y ?? 0})`}
                onPointerDown={(event) => {
                  node.fx = node.x
                  node.fy = node.y
                  event.currentTarget.setPointerCapture(event.pointerId)
                }}
                onPointerMove={(event) => {
                  if (node.fx == null) return
                  const point = graphPoint(event, camera)
                  node.x = point.x
                  node.y = point.y
                  node.fx = point.x
                  node.fy = point.y
                  setTick((value) => value + 1)
                }}
                onPointerUp={() => {
                  node.fx = null
                  node.fy = null
                }}
                onClick={() => onOpenNode(node.id)}
                onPointerEnter={() => setHover(node.id)}
                onPointerLeave={() => setHover((current) => (current === node.id ? null : current))}
                style={{ cursor: 'pointer' }}
              >
                {selected ? (
                  <>
                    <circle r={radius + 8} fill="none" stroke="#1a1814" strokeWidth={3} />
                    <circle r={radius + 4.5} fill="#f4efe6" stroke="none" />
                  </>
                ) : null}
                <circle
                  r={radius}
                  fill={COLORS[node.type] ?? '#1a1814'}
                  stroke="#1a1814"
                  strokeWidth={1}
                />
                {showLabel ? (
                  <text
                    x={radius + (selected ? 14 : 6)}
                    y="4"
                    fontSize="12"
                    fontWeight={selected ? 600 : 400}
                    fontFamily="Public Sans, Segoe UI, sans-serif"
                    fill="#1a1814"
                  >
                    {canvasTitle(node.title)}
                  </text>
                ) : null}
              </g>
            )
          })}
          </g>
        </svg>
        <div className="zoom-controls">
          <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => zoomBy(1.25)}>+</button>
          <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => zoomBy(0.8)}>−</button>
          <button type="button" aria-label="Fit the map" title="Fit the map" onClick={() => setCamera({ x: 0, y: 0, k: 1 })}>Fit</button>
        </div>
      </div>
      <button
        type="button"
        className="split-handle"
        aria-label="Resize"
        title="Drag left to widen the notes. Double-click to reset."
        onPointerDown={onResizeDown}
        onPointerMove={onResizeMove}
        onPointerUp={onResizeUp}
        onPointerCancel={onResizeUp}
        onDoubleClick={() => setNotesWidth(320)}
        onKeyDown={onResizeKey}
      >
        <span className="split-grip" aria-hidden="true" />
      </button>
      <aside className="dossier">
        <p className="kicker">How to read this map</p>
        <p className="small">
          {project === 'all'
            ? 'Each circle is one record. A larger circle has more links. Drag the empty grid to move the map, and scroll to zoom in. Hover a circle to see its name, then click it.'
            : 'You are looking at one project. Every circle here belongs to that project: a product task, a decision, a risk, or a person. Click a circle to read the link as a sentence.'}
        </p>
        {dossier ? (
          <>
            <p className="kicker" style={{ marginTop: 16 }}>{KIND_LABEL[dossier.node.type] ?? dossier.node.type}{dossier.node.properties.status ? ` · ${dossier.node.properties.status}` : ''}</p>
            <h2>{dossier.node.title}</h2>
            <p>{kindHelp(dossier.node.type)}</p>
            <p>{dossier.node.summary}</p>
            <RelationList relations={dossier.relations} onOpenNode={onOpenNode} />
            {dossier.sources[0] ? (
              <>
                <p className="kicker" style={{ marginTop: 16 }}>Where this is written</p>
                <p className="small muted">{dossier.sources[0].title}</p>
                <p className="small">{dossier.sources[0].text}</p>
              </>
            ) : null}
          </>
        ) : (
          <>
            <h2>Click a circle.</h2>
            <p className="muted">Nothing is selected yet. Every circle uses the same color as the legend: dark is a project, blue is a product, green is a decision, orange is a risk. Click one to read it here.</p>
          </>
        )}
      </aside>
    </div>
  )
}

function linkCount(links: GLink[], id: string): number {
  let count = 0
  for (const link of links) {
    if (nodeOf(link.source)?.id === id || nodeOf(link.target)?.id === id) count += 1
  }
  return count
}

function nodeRadius(connections: number, type: string, selected: boolean): number {
  const span = Math.min(7, Math.sqrt(Math.max(connections, 1)) * 1.25)
  const base = (type === 'project' ? 7 : 5) + (selected ? 2 : 0)
  return base + span
}

function labelShown(node: { type: string }, projectFilter: string): boolean {
  return projectFilter !== 'all' || node.type === 'project' || node.type === 'product'
}

function labelSeparation(projectFilter: string) {
  let nodes: GNode[] = []
  const force = () => {
    const labeled = nodes.filter((node) => labelShown(node, projectFilter))
    for (let i = 0; i < labeled.length; i += 1) {
      for (let j = i + 1; j < labeled.length; j += 1) {
        const left = labeled[i]
        const right = labeled[j]
        const overlapX = Math.min(labelRight(left), labelRight(right)) - Math.max((left.x ?? 0) + 8, (right.x ?? 0) + 8)
        const overlapY = 18 - Math.abs((left.y ?? 0) - (right.y ?? 0))
        if (overlapX <= 4 || overlapY <= 2) continue
        if (overlapX < overlapY * 8) {
          const push = overlapX * 0.05
          const sign = (left.x ?? 0) <= (right.x ?? 0) ? -1 : 1
          left.vx = (left.vx ?? 0) + sign * push
          right.vx = (right.vx ?? 0) - sign * push
        } else {
          const push = overlapY * 0.08
          const sign = (left.y ?? 0) <= (right.y ?? 0) ? -1 : 1
          left.vy = (left.vy ?? 0) + sign * push
          right.vy = (right.vy ?? 0) - sign * push
        }
      }
    }
  }
  force.initialize = (next: GNode[]) => {
    nodes = next
  }
  return force
}

function canvasTitle(title: string): string {
  const parts = title.split('|').map((part) => part.trim()).filter(Boolean)
  if (parts.length > 1) {
    const last = parts[parts.length - 1] ?? ''
    if (last.length >= 4 && last.length <= 28 && !/^phase\b/i.test(last)) return last
    const named = parts.find((part) => part.length >= 8 && part.length <= 28 && !/^phase\b/i.test(part))
    if (named) return named
  }
  if (title.length <= 28) return title
  const cut = title.slice(0, 27)
  const space = cut.lastIndexOf(' ')
  return `${(space > 12 ? cut.slice(0, space) : cut).trim()}…`
}

function labelRight(node: GNode): number {
  return (node.x ?? 0) + 12 + Math.min(canvasTitle(node.title).length, 28) * 6.6
}

function clampToStage(nodes: GNode[], width: number, height: number, projectFilter: string) {
  for (const node of nodes) {
    const rightPad = labelShown(node, projectFilter) ? Math.min(canvasTitle(node.title).length, 28) * 6.6 + 18 : 22
    const minX = 24
    const maxX = Math.max(minX + 12, width - rightPad)
    const minY = 108
    const maxY = Math.max(minY + 12, height - 28)
    if ((node.x ?? 0) < minX) {
      node.x = minX
      node.vx = 0
    }
    if ((node.x ?? 0) > maxX) {
      node.x = maxX
      node.vx = 0
    }
    if ((node.y ?? 0) < minY) {
      node.y = minY
      node.vy = 0
    }
    if ((node.y ?? 0) > maxY) {
      node.y = maxY
      node.vy = 0
    }
  }
}

function kindHelp(type: string): string {
  switch (type) {
    case 'project':
      return 'This is an ActiveCollab project. The circles joined to it are the product tasks, decisions, and risks inside that list.'
    case 'product':
      return 'This is a product task inside DXP | JnJ - USA | Avengers. It is not its own project.'
    case 'decision':
      return 'This is a rule the team accepted. If it replaced an older rule, the older rule stays on the map so you can see what changed.'
    case 'risk':
      return 'This is something that can still go wrong. The line to a decision is the rule that raised it or reduced it.'
    case 'lesson':
      return 'This is what the team learned after something went wrong.'
    case 'person':
      return 'This is a sample owner used in the demo. It is not a person on the real team.'
    case 'system':
      return 'This is a tool the work uses, such as the release queue or Next.js.'
    default:
      return ''
  }
}

function linkSentence(relation: { type: string; direction: string; otherTitle: string }): string {
  const name = relation.otherTitle
  const inbound = relation.direction === 'in'
  switch (relation.type) {
    case 'PART_OF':
      return inbound ? `${name} belongs to this` : `Belongs to ${name}`
    case 'SUPERSEDES':
      return inbound ? `Replaced by ${name}` : `Replaced ${name}`
    case 'USES':
      return inbound ? `Used by ${name}` : `Uses ${name}`
    case 'DEPENDS_ON':
      return inbound ? `${name} depends on this` : `Depends on ${name}`
    case 'RAISES':
      return inbound ? `Raised by ${name}` : `Raises the risk ${name}`
    case 'MITIGATES':
      return inbound ? `Reduced by ${name}` : `Reduces the risk ${name}`
    case 'OWNED_BY':
      return inbound ? `Looks after ${name}` : `Owned by ${name}`
    case 'LEARNED_FROM':
      return inbound ? `${name} came from this` : `Came from ${name}`
    case 'REJECTS':
      return inbound ? `Turned down by ${name}` : `Turned down ${name}`
    default:
      return name
  }
}

function RelationList({
  relations,
  onOpenNode,
}: {
  relations: Dossier['relations']
  onOpenNode: (id: string) => void
}) {
  const visible = relations.filter((relation) => relation.otherType !== 'document')
  const inside = visible.filter((relation) => relation.type === 'PART_OF' && relation.direction === 'in')
  const rest = visible.filter((relation) => !(relation.type === 'PART_OF' && relation.direction === 'in'))
  return (
    <div>
      {inside.length > 0 ? (
        <>
          <p className="kicker" style={{ marginTop: 16 }}>Inside this project</p>
          <p className="small muted">These records belong to this project.</p>
          {inside.map((relation) => (
            <div key={relation.edgeId} className="rel">
              <button type="button" onClick={() => onOpenNode(relation.otherId)}>
                {KIND_LABEL[relation.otherType] ?? relation.otherType}: {relation.otherTitle}
              </button>
            </div>
          ))}
        </>
      ) : null}
      {rest.length > 0 ? <p className="kicker" style={{ marginTop: 16 }}>How it connects</p> : null}
      {rest.slice(0, 10).map((relation) => (
        <div key={relation.edgeId + relation.direction} className="rel">
          <button type="button" onClick={() => onOpenNode(relation.otherId)}>{linkSentence(relation)}</button>
        </div>
      ))}
    </div>
  )
}

function zoomAt(camera: { x: number; y: number; k: number }, px: number, py: number, factor: number) {
  const nextK = Math.min(4, Math.max(0.45, camera.k * factor))
  return {
    k: nextK,
    x: px - ((px - camera.x) / camera.k) * nextK,
    y: py - ((py - camera.y) / camera.k) * nextK,
  }
}

function fitNodes(nodes: GNode[], width: number, height: number, projectFilter: string) {
  if (nodes.length === 0 || width < 20 || height < 20) return
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const node of nodes) {
    const x = node.x ?? 0
    const y = node.y ?? 0
    const right = labelShown(node, projectFilter) ? Math.min(canvasTitle(node.title).length, 22) * 6.2 + 18 : 14
    minX = Math.min(minX, x - 16)
    maxX = Math.max(maxX, x + right)
    minY = Math.min(minY, y - 16)
    maxY = Math.max(maxY, y + 16)
  }
  const boxW = Math.max(48, maxX - minX)
  const boxH = Math.max(48, maxY - minY)
  const padLeft = 28
  const padRight = 24
  const padTop = 108
  const padBottom = 64
  const availW = Math.max(80, width - padLeft - padRight)
  const availH = Math.max(80, height - padTop - padBottom)
  const scale = Math.min(availW / boxW, availH / boxH)
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  const targetX = padLeft + availW / 2
  const targetY = padTop + availH / 2
  for (const node of nodes) {
    node.x = targetX + ((node.x ?? cx) - cx) * scale
    node.y = targetY + ((node.y ?? cy) - cy) * scale
    node.vx = 0
    node.vy = 0
  }
}

function graphPoint(event: PointerEvent<SVGGElement>, camera: { x: number; y: number; k: number }) {
  const point = svgPoint(event)
  return { x: (point.x - camera.x) / camera.k, y: (point.y - camera.y) / camera.k }
}

function nodeOf(value: GNode | string | number): GNode | null {
  return typeof value === 'object' ? value : null
}

function svgPoint(event: PointerEvent<SVGGElement>) {
  const svg = event.currentTarget.ownerSVGElement
  if (!svg) return { x: event.clientX, y: event.clientY }
  const point = svg.createSVGPoint()
  point.x = event.clientX
  point.y = event.clientY
  const matrix = svg.getScreenCTM()
  if (!matrix) return { x: event.clientX, y: event.clientY }
  const transformed = point.matrixTransform(matrix.inverse())
  return { x: transformed.x, y: transformed.y }
}
