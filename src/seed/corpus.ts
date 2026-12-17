import { chunkText } from '../engine/chunk.js'
import { EDGE_WEIGHT, makeEdge } from '../engine/knowledge-base.js'
import { normalizePhrase } from '../engine/tokenize.js'
import { SEED_VERSION, type ChunkRecord, type Corpus, type EdgeType, type GraphNode, type NodeType } from '../engine/types.js'
import { SEED_DOCUMENTS } from './documents.js'

interface NodeInput {
  id: string
  type: NodeType
  title: string
  summary: string
  aliases?: string[]
  projectId?: string | null
  properties?: Record<string, string>
}

function node(input: NodeInput): GraphNode {
  return {
    id: input.id,
    type: input.type,
    title: input.title,
    summary: input.summary,
    aliases: input.aliases ?? [],
    projectId: input.projectId ?? null,
    properties: input.properties ?? {},
  }
}

const NODES: GraphNode[] = [
  node({
    id: 'p-harbor',
    type: 'project',
    title: 'DXP | JnJ - USA | Avengers',
    summary:
      'DXP | JnJ - USA | Avengers is the brand-site list. Aveeno, OGX, Rogaine, Tylenol, Motrin, Zyrtec, Pepcid, Listerine, and Neutrogena are product tasks inside it. They share one content release log. The payload-hash publish check was abandoned after a duplicate publish on the Aveeno task.',
    aliases: ['Avengers', 'DXP Avengers', 'DXP JnJ'],
    properties: { client: 'JnJ', phase: 'brand sites' },
  }),
  ...['Aveeno', 'OGX', 'Rogaine', 'Tylenol', 'Motrin', 'Zyrtec', 'Pepcid', 'Listerine', 'Neutrogena'].map((brand) =>
    node({
      id: `prod-${brand.toLowerCase()}`,
      type: 'product',
      title: brand,
      summary:
        brand === 'Aveeno'
          ? 'Aveeno is a product task inside DXP | JnJ - USA | Avengers. The December content drop and the duplicate publish happened on this task. It uses the same release log as the other brands.'
          : `${brand} is a product task inside DXP | JnJ - USA | Avengers. It is not a separate project. It publishes through the same content release log as Aveeno.`,
      aliases: [brand],
      projectId: 'p-harbor',
    }),
  ),
  node({
    id: 'p-fieldnote',
    type: 'project',
    title: 'Albino Matesic | Next JS | Propelhealth Forward | Propelhealth',
    summary:
      'Propelhealth Forward is the Next.js site. Previews go through the DXP shared pipeline, and creatives stay out of git.',
    aliases: ['Propelhealth Forward', 'Propelhealth'],
    properties: { client: 'Propelhealth', phase: 'Next.js' },
  }),
  node({
    id: 'p-lumen',
    type: 'project',
    title: 'Phoneblasterpro | Zane Graser | Laravel PHP | Phase 3',
    summary:
      'Phoneblasterpro Phase 3 is the Laravel app for Zane Graser. Messaging changes need coordinator approval before deploy. The public page uses the DXP shared pipeline. The Laravel admin does not.',
    aliases: ['Phoneblasterpro', 'Phase 3'],
    properties: { client: 'Zane Graser', phase: 'Phase 3' },
  }),
  node({
    id: 'p-atlas',
    type: 'project',
    title: 'DXP | JnJ | Shared Brand Pipeline',
    summary:
      'The DXP shared pipeline is the only publish path for the JnJ brand sites, including Aveeno, Zyrtec, Benadryl, Tylenol, Neutrogena, and OGX. Records live in Postgres and creatives live in asset storage.',
    aliases: ['DXP shared pipeline', 'Shared Brand Pipeline'],
    properties: { client: 'JnJ DXP brands', phase: 'shared' },
  }),
  node({
    id: 'person-mira',
    type: 'person',
    title: 'Mira Chen',
    summary: 'Mira Chen is the sample tech lead for Aveeno and owns the open content-release risks. She is not a real assignee from ActiveCollab.',
    aliases: ['Chen'],
    properties: { role: 'Principal engineer' },
  }),
  node({
    id: 'person-jonah',
    type: 'person',
    title: 'Jonah Adeyemi',
    summary: 'Jonah Adeyemi is the sample tech lead for Propelhealth Forward and owns the preview decisions.',
    aliases: ['Adeyemi'],
    properties: { role: 'Tech lead' },
  }),
  node({
    id: 'person-priya',
    type: 'person',
    title: 'Priya Natarajan',
    summary: 'Priya Natarajan is the sample architect for the DXP shared pipeline.',
    aliases: ['Natarajan'],
    properties: { role: 'Platform architect' },
  }),
  node({
    id: 'person-helen',
    type: 'person',
    title: 'Helen Cho',
    summary: 'Helen Cho is the sample coordinator for Phoneblasterpro Phase 3 and set the messaging approval rule.',
    aliases: ['Cho'],
    properties: { role: 'Product manager' },
  }),
  node({
    id: 'person-samir',
    type: 'person',
    title: 'Samir Rahman',
    summary: 'Samir Rahman is the sample SRE who handled the December Aveeno duplicate publish and required OpenTelemetry on new services.',
    aliases: ['Rahman'],
    properties: { role: 'Site reliability' },
  }),
  node({
    id: 'person-lena',
    type: 'person',
    title: 'Lena Ortiz',
    summary: 'Lena Ortiz is the sample reviewer for Propelhealth Forward. She rejected the WordPress spike and owns creative retention.',
    aliases: ['Ortiz'],
    properties: { role: 'Security' },
  }),
  node({
    id: 'person-owen',
    type: 'person',
    title: 'Owen Blake',
    summary: 'Owen Blake is the sample engineering manager who reviews the DXP pipeline shared-fate risk.',
    aliases: ['Blake'],
    properties: { role: 'Engineering manager' },
  }),
  node({
    id: 's-eventstore',
    type: 'system',
    title: 'Aveeno content release log',
    summary: 'The Aveeno content release log is an append-only record and the source of truth for published pages.',
    aliases: ['content release log', 'release log'],
    projectId: 'p-harbor',
  }),
  node({
    id: 's-kafka',
    type: 'system',
    title: 'Aveeno release queue',
    summary: 'The Aveeno release queue publishes content releases after the task is saved. Preview sites never read the log directly.',
    aliases: ['release queue'],
    projectId: 'p-harbor',
  }),
  node({
    id: 's-postgres',
    type: 'system',
    title: 'Postgres',
    summary: 'Postgres holds content releases, task ids, and page records. Creative files do not live here.',
  }),
  node({
    id: 's-keycloak',
    type: 'system',
    title: 'Next.js',
    summary: 'Next.js is the stack Propelhealth Forward is built in.',
    aliases: ['Next.js', 'Next JS'],
  }),
  node({
    id: 's-cognito',
    type: 'system',
    title: 'WordPress',
    summary: 'WordPress was the rejected Propelhealth Forward spike, and it is the stack used by the Cogent microsite.',
    aliases: ['WordPress', 'WP'],
  }),
  node({
    id: 's-bff',
    type: 'system',
    title: 'DXP shared pipeline',
    summary: 'The DXP shared pipeline is the only publish path. Aveeno drops and Propelhealth Forward previews both go through it.',
    aliases: ['DXP shared pipeline', 'shared pipeline'],
    projectId: 'p-atlas',
  }),
  node({
    id: 's-object',
    type: 'system',
    title: 'Asset storage',
    summary: 'Asset storage holds creative files. Postgres stores only the key and the approval state.',
    aliases: ['asset storage'],
  }),
  node({
    id: 's-otel',
    type: 'system',
    title: 'OpenTelemetry',
    summary: 'OpenTelemetry is the required trace format for every new service in the portfolio.',
    aliases: ['OTel', 'OpenTelemetry'],
  }),
  node({
    id: 's-dynamo',
    type: 'system',
    title: 'Aveeno-only CMS',
    summary: 'An Aveeno-only CMS was rejected. Aveeno stays on the DXP shared pipeline with the other JnJ brand sites.',
    aliases: ['Aveeno-only CMS'],
  }),
  node({
    id: 'd-harbor-crud',
    type: 'decision',
    title: 'ADR-009 In-place Aveeno page edits',
    summary: 'ADR-009 edited the live Aveeno page in place. ADR-014 superseded those in-place Aveeno page edits.',
    aliases: ['ADR-009', 'in-place Aveeno page edits', 'in-place page edits'],
    projectId: 'p-harbor',
    properties: { status: 'superseded', date: '2025-01-20', adr: 'ADR-009', ownerId: 'person-mira' },
  }),
  node({
    id: 'd-harbor-events',
    type: 'decision',
    title: 'ADR-014 Aveeno content release log',
    summary: 'ADR-014 superseded the in-place Aveeno page edits. Aveeno pages come from an append-only content release log that can be rebuilt.',
    aliases: ['ADR-014', 'content release log'],
    projectId: 'p-harbor',
    properties: { status: 'accepted', date: '2025-03-12', adr: 'ADR-014', ownerId: 'person-mira' },
  }),
  node({
    id: 'd-harbor-dynamo',
    type: 'decision',
    title: 'ADR-030 Aveeno-only CMS rejected',
    summary: 'ADR-030 rejected an Aveeno-only CMS. Aveeno stays on the shared pipeline with Zyrtec, Benadryl, Tylenol, Neutrogena, and OGX.',
    aliases: ['ADR-030', 'Aveeno-only CMS'],
    projectId: 'p-harbor',
    properties: { status: 'accepted', date: '2025-04-02', adr: 'ADR-030', ownerId: 'person-mira' },
  }),
  node({
    id: 'd-harbor-hash',
    type: 'decision',
    title: 'ADR-018 Payload-hash publish check',
    summary: 'The payload-hash publish check was abandoned for Aveeno. ADR-018 hashed the payload, including updatedAt, and ADR-021 superseded it after the December duplicate publish.',
    aliases: ['ADR-018', 'payload hash', 'payload-hash', 'payload-hash publish check'],
    projectId: 'p-harbor',
    properties: { status: 'superseded', date: '2025-05-18', adr: 'ADR-018', ownerId: 'person-mira' },
  }),
  node({
    id: 'd-harbor-idem',
    type: 'decision',
    title: 'ADR-021 Stable content task id',
    summary: 'ADR-021 superseded the payload-hash publish check. Aveeno uses the ActiveCollab content task id, kept for 72 hours, because the December duplicate publish showed that a changing timestamp defeated the hash.',
    aliases: ['ADR-021', 'content task id'],
    projectId: 'p-harbor',
    properties: { status: 'accepted', date: '2025-06-09', adr: 'ADR-021', ownerId: 'person-mira' },
  }),
  node({
    id: 'd-harbor-outbox',
    type: 'decision',
    title: 'ADR-022 Aveeno release queue',
    summary: 'ADR-022 publishes Aveeno content through a release queue in Postgres and depends on the content release log.',
    aliases: ['ADR-022', 'release queue'],
    projectId: 'p-harbor',
    properties: { status: 'accepted', date: '2025-06-11', adr: 'ADR-022', ownerId: 'person-mira' },
  }),
  node({
    id: 'd-field-cognito',
    type: 'decision',
    title: 'Propelhealth WordPress spike',
    summary: 'The February Propelhealth spike assumed WordPress, the same pattern as the Cogent microsite. ADR-108 superseded that WordPress spike.',
    aliases: ['WordPress spike', 'Cogent microsite'],
    projectId: 'p-fieldnote',
    properties: { status: 'superseded', date: '2025-02-11', adr: 'Spike', ownerId: 'person-jonah' },
  }),
  node({
    id: 'd-field-keycloak',
    type: 'decision',
    title: 'ADR-108 Propelhealth Forward on Next.js',
    summary: 'ADR-108 superseded the WordPress spike. Propelhealth Forward is built in Next.js instead of WordPress. An 8 hour preview cache covers a review meeting.',
    aliases: ['ADR-108'],
    projectId: 'p-fieldnote',
    properties: { status: 'accepted', date: '2025-02-28', adr: 'ADR-108', ownerId: 'person-lena' },
  }),
  node({
    id: 'd-field-offline',
    type: 'decision',
    title: 'ADR-101 Propelhealth preview deploys',
    summary: 'Propelhealth Forward previews go through the DXP shared pipeline and depend on that boundary. A stale preview remains an open risk.',
    aliases: ['ADR-101', 'preview deploys', '30 March'],
    projectId: 'p-fieldnote',
    properties: { status: 'accepted', date: '2025-03-04', adr: 'ADR-101', ownerId: 'person-jonah' },
  }),
  node({
    id: 'd-field-photos',
    type: 'decision',
    title: 'ADR-104 Propelhealth creative retention',
    summary: 'ADR-104 came from unapproved creatives in the repository. Propelhealth keeps a working copy for 7 days, stores files in asset storage, and must refuse unapproved files.',
    aliases: ['ADR-104', 'creative retention'],
    projectId: 'p-fieldnote',
    properties: { status: 'accepted', date: '2025-07-22', adr: 'ADR-104', ownerId: 'person-lena' },
  }),
  node({
    id: 'd-lumen-hitl',
    type: 'decision',
    title: 'ADR-210 Phase 3 messaging approval',
    summary: 'Phoneblasterpro Phase 3 messaging changes are approved by the coordinator. Tasks on the same flow inside 24 hours are grouped so splitting cannot dodge the gate.',
    aliases: ['ADR-210', 'messaging approval'],
    projectId: 'p-lumen',
    properties: { status: 'accepted', date: '2025-05-06', adr: 'ADR-210', ownerId: 'person-helen' },
  }),
  node({
    id: 'd-lumen-bff',
    type: 'decision',
    title: 'ADR-214 Phoneblasterpro and the DXP pipeline',
    summary: 'Phoneblasterpro client pages go through the DXP shared pipeline and depend on that boundary. The Laravel admin stays private.',
    aliases: ['ADR-214'],
    projectId: 'p-lumen',
    properties: { status: 'accepted', date: '2025-05-20', adr: 'ADR-214', ownerId: 'person-priya' },
  }),
  node({
    id: 'd-atlas-boundary',
    type: 'decision',
    title: 'ADR-301 DXP shared pipeline boundary',
    summary: 'The risk that follows from making the DXP shared pipeline the only publish path is shared fate. A pipeline outage stops Aveeno drops and Propelhealth previews together. The Phoneblasterpro Laravel admin does not share that fate.',
    aliases: ['ADR-301', 'only publish path'],
    projectId: 'p-atlas',
    properties: { status: 'accepted', date: '2025-01-30', adr: 'ADR-301', ownerId: 'person-priya' },
  }),
  node({
    id: 'd-atlas-stores',
    type: 'decision',
    title: 'ADR-308 Database and asset storage',
    summary: 'The DXP shared pipeline stores records in Postgres and creative files in asset storage. Propelhealth creatives and Aveeno campaign files follow that split.',
    aliases: ['ADR-308'],
    projectId: 'p-atlas',
    properties: { status: 'accepted', date: '2025-02-04', adr: 'ADR-308', ownerId: 'person-priya' },
  }),
  node({
    id: 'd-otel',
    type: 'decision',
    title: 'ADR-012 OpenTelemetry baseline',
    summary: 'Samir Rahman required OpenTelemetry on every new service. Propelhealth Forward does not trace in the browser. The preview host starts the trace.',
    aliases: ['ADR-012'],
    projectId: 'p-atlas',
    properties: { status: 'accepted', date: '2025-03-18', adr: 'ADR-012', ownerId: 'person-samir' },
  }),
  node({
    id: 'r-harbor-upcaster',
    type: 'risk',
    title: 'Module migrator drift',
    summary: 'Module migrator drift is an open Aveeno risk owned by Mira Chen. Content releases must not be replayed until the module tests are green.',
    aliases: ['module migrator drift', 'migrator drift'],
    projectId: 'p-harbor',
    properties: { status: 'open', severity: 'high', date: '2025-03-12', ownerId: 'person-mira' },
  }),
  node({
    id: 'r-harbor-idem-ttl',
    type: 'risk',
    title: 'Content task id TTL',
    summary: 'The content task id TTL is an open Aveeno risk owned by Mira Chen. A task id deleted after 72 hours can reintroduce a duplicate publish if the release queue has not acknowledged it.',
    aliases: ['content task id TTL', 'task id TTL'],
    projectId: 'p-harbor',
    properties: { status: 'open', severity: 'medium', date: '2025-06-09', ownerId: 'person-mira' },
  }),
  node({
    id: 'r-field-stale',
    type: 'risk',
    title: 'Stale preview content',
    summary: 'Stale preview content is an open Propelhealth Forward risk owned by Jonah Adeyemi. A reviewer can approve a page against an old preview.',
    aliases: ['stale preview'],
    projectId: 'p-fieldnote',
    properties: { status: 'open', severity: 'medium', date: '2025-03-04', ownerId: 'person-jonah' },
  }),
  node({
    id: 'r-field-keycloak',
    type: 'risk',
    title: 'Preview outage',
    summary: 'A preview outage is a mitigated Propelhealth Forward risk. The 8 hour preview cache covers one review meeting.',
    aliases: ['preview outage'],
    projectId: 'p-fieldnote',
    properties: { status: 'mitigated', severity: 'medium', date: '2025-02-28', ownerId: 'person-lena' },
  }),
  node({
    id: 'r-lumen-split',
    type: 'risk',
    title: 'Task splitting',
    summary: 'Task splitting is a mitigated Phoneblasterpro risk. Messaging tasks on one flow within 24 hours are grouped before the Phase 3 approval gate.',
    aliases: ['task splitting'],
    projectId: 'p-lumen',
    properties: { status: 'mitigated', severity: 'high', date: '2025-05-06', ownerId: 'person-helen' },
  }),
  node({
    id: 'r-atlas-fate',
    type: 'risk',
    title: 'Pipeline shared fate',
    summary: 'Pipeline shared fate is an open risk of the only publish path. If the DXP shared pipeline is down, Aveeno drops and Propelhealth previews stop together.',
    aliases: ['shared fate', 'shared-fate', 'pipeline shared fate'],
    projectId: 'p-atlas',
    properties: { status: 'open', severity: 'high', date: '2025-01-30', ownerId: 'person-priya' },
  }),
  node({
    id: 'l-inc441',
    type: 'lesson',
    title: 'December Aveeno duplicate publish',
    summary: 'The December Aveeno duplicate publish showed that a payload hash is not a publish key when a retry changes the timestamp. Aveeno abandoned that hash and moved to a stable content task id.',
    aliases: ['INC-441', 'December Aveeno duplicate publish', 'duplicate publish'],
    projectId: 'p-harbor',
    properties: { date: '2025-12-02', ownerId: 'person-samir' },
  }),
  node({
    id: 'l-field-privacy',
    type: 'lesson',
    title: 'Unapproved Propelhealth creatives',
    summary: 'Unapproved Propelhealth creatives were committed into the repository. The upload has to refuse files that are not approved, and ADR-104 is the durable rule.',
    aliases: ['unapproved Propelhealth creatives', 'unapproved creatives'],
    projectId: 'p-fieldnote',
    properties: { date: '2025-07-18', ownerId: 'person-lena' },
  }),
  node({
    id: 'l-lumen-uncited',
    type: 'lesson',
    title: 'Uncited Phase 2 answer',
    summary: 'A Phoneblasterpro pilot quoted the Phase 2 flow with no citation. A fluent answer without a source is a defect. The Phase 3 rule lives only in ADR-210.',
    aliases: ['uncited Phase 2'],
    projectId: 'p-lumen',
    properties: { date: '2025-05-09', ownerId: 'person-helen' },
  }),
  node({
    id: 'l-atlas-bypass',
    type: 'lesson',
    title: 'Laptop publish bypass',
    summary: 'A prototype published a brand page from a laptop and skipped the review rule. Brand sites have to use the DXP shared pipeline.',
    aliases: ['laptop publish'],
    projectId: 'p-atlas',
    properties: { date: '2025-01-30', ownerId: 'person-priya' },
  }),
]

const RELATIONS: Array<[EdgeType, string, string]> = [
  ['SUPERSEDES', 'd-harbor-events', 'd-harbor-crud'],
  ['SUPERSEDES', 'd-harbor-idem', 'd-harbor-hash'],
  ['SUPERSEDES', 'd-field-keycloak', 'd-field-cognito'],
  ['MITIGATES', 'd-lumen-hitl', 'r-lumen-split'],
  ['MITIGATES', 'd-field-keycloak', 'r-field-keycloak'],
  ['RAISES', 'd-harbor-events', 'r-harbor-upcaster'],
  ['RAISES', 'd-harbor-idem', 'r-harbor-idem-ttl'],
  ['RAISES', 'd-field-offline', 'r-field-stale'],
  ['RAISES', 'd-atlas-boundary', 'r-atlas-fate'],
  ['LEARNED_FROM', 'd-harbor-idem', 'l-inc441'],
  ['LEARNED_FROM', 'd-field-photos', 'l-field-privacy'],
  ['LEARNED_FROM', 'd-atlas-boundary', 'l-atlas-bypass'],
  ['DEPENDS_ON', 'd-harbor-outbox', 'd-harbor-events'],
  ['DEPENDS_ON', 'd-field-offline', 'd-atlas-boundary'],
  ['DEPENDS_ON', 'd-lumen-bff', 'd-atlas-boundary'],
  ['REJECTS', 'd-harbor-dynamo', 's-dynamo'],
  ['REJECTS', 'd-field-keycloak', 's-cognito'],
  ['USES', 'd-harbor-events', 's-eventstore'],
  ['USES', 'd-harbor-events', 's-postgres'],
  ['USES', 'd-harbor-outbox', 's-kafka'],
  ['USES', 'd-harbor-idem', 's-postgres'],
  ['USES', 'p-harbor', 's-eventstore'],
  ['USES', 'p-harbor', 's-kafka'],
  ['USES', 'p-harbor', 's-postgres'],
  ['USES', 'd-field-keycloak', 's-keycloak'],
  ['USES', 'd-field-offline', 's-bff'],
  ['USES', 'd-field-photos', 's-object'],
  ['USES', 'p-fieldnote', 's-keycloak'],
  ['USES', 'p-fieldnote', 's-bff'],
  ['USES', 'd-lumen-bff', 's-bff'],
  ['USES', 'd-lumen-hitl', 's-bff'],
  ['USES', 'p-lumen', 's-bff'],
  ['USES', 'd-atlas-boundary', 's-bff'],
  ['USES', 'd-atlas-stores', 's-postgres'],
  ['USES', 'd-atlas-stores', 's-object'],
  ['USES', 'd-otel', 's-otel'],
  ['USES', 'p-atlas', 's-bff'],
  ['USES', 'p-atlas', 's-postgres'],
]

export function buildCorpus(): Corpus {
  const nodes = NODES.map((item) => ({ ...item, aliases: [...item.aliases], properties: { ...item.properties } }))
  const edges = RELATIONS.map(([type, source, target]) => makeEdge(type, source, target))

  for (const item of nodes) {
    const ownerId = item.properties.ownerId
    if (ownerId) edges.push(makeEdge('OWNED_BY', item.id, ownerId))
    if (item.projectId && item.type !== 'project') edges.push(makeEdge('PART_OF', item.id, item.projectId))
  }

  const documents = SEED_DOCUMENTS.map((doc) => ({
    id: doc.id,
    projectId: doc.projectId,
    title: doc.title,
    kind: doc.kind,
    body: doc.body,
    authoredAt: doc.authoredAt,
    origin: 'seed' as const,
  }))

  const chunks: ChunkRecord[] = nodes.map((item) => ({
    id: `sum_${item.id}`,
    documentId: null,
    nodeId: item.id,
    ordinal: 0,
    text: item.summary,
  }))

  for (const doc of documents) {
    chunkText(doc.body).forEach((text, ordinal) => {
      chunks.push({
        id: `${doc.id}__${ordinal}`,
        documentId: doc.id,
        nodeId: null,
        ordinal,
        text,
      })
    })
  }

  for (const doc of SEED_DOCUMENTS) {
    for (const nodeId of doc.evidences) {
      edges.push(makeEdge('EVIDENCED_BY', nodeId, doc.id))
    }
    edges.push(makeEdge('AUTHORED', doc.id, doc.authorId))
    const haystack = ` ${normalizePhrase(`${doc.title}\n${doc.body}`)} `
    for (const item of nodes) {
      const phrases = [item.title, ...item.aliases].map((alias) => normalizePhrase(alias)).filter((alias) => alias.length >= 3)
      if (!phrases.some((phrase) => haystack.includes(` ${phrase} `))) continue
      edges.push({
        id: `MENTIONED_IN:${doc.id}:${item.id}`,
        type: 'MENTIONED_IN',
        sourceId: doc.id,
        targetId: item.id,
        evidenceChunkId: `${doc.id}__0`,
        weight: EDGE_WEIGHT.MENTIONED_IN,
      })
    }
  }

  return { version: SEED_VERSION, nodes, edges, documents, chunks }
}
