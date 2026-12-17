export interface SeedDocument {
  id: string
  projectId: string
  title: string
  kind: string
  authoredAt: string
  body: string
  authorId: string
  evidences: string[]
}

export const SEED_DOCUMENTS: SeedDocument[] = [
  {
    id: 'doc-adr-009',
    projectId: 'p-harbor',
    title: 'ADR-009 In-place Aveeno page edits',
    kind: 'adr',
    authoredAt: '2025-01-20',
    authorId: 'person-mira',
    evidences: ['d-harbor-crud'],
    body: `DXP Aveeno page updates were applied by editing the live page in place. Each monthly content task changed the current modules directly. Mira Chen accepted this for the first content drops so the Avengers list could ship against the January integration check.

The tasks were the usual Aveeno list items: product page modules, ingredient copy, and campaign blocks. History existed only as a CMS audit row, which a coordinator could not open without a developer.

These in-place Aveeno page edits are the baseline. ADR-014 later superseded them. They are not the current way the December content drop is published.`,
  },
  {
    id: 'doc-adr-014',
    projectId: 'p-harbor',
    title: 'ADR-014 Aveeno content release log',
    kind: 'adr',
    authoredAt: '2025-03-12',
    authorId: 'person-mira',
    evidences: ['d-harbor-events'],
    body: `The accepted decision superseded the in-place Aveeno page edits. Aveeno will stop treating the live page as the source of truth. ADR-014 superseded the in-place Aveeno page edits described in ADR-009. The source of truth is an append-only content release log. The published site is a projection that can be rebuilt for any earlier content drop.

Mira Chen accepted the change after the client asked what the product page looked like on a previous campaign date. In-place edits could not answer that. A release replay is a designed operation.

Brand sites must not publish Aveeno, Zyrtec, Benadryl, or Tylenol by a one-off script. Those DXP projects share this release log. An Aveeno-only CMS was considered and rejected in ADR-030.

Content module versions must stay explicit. Replaying a release is unsafe if a module schema changed and the migrator was edited in place. That open risk is module migrator drift. See the Aveeno replay runbook before anyone replays content releases.`,
  },
  {
    id: 'doc-adr-030',
    projectId: 'p-harbor',
    title: 'ADR-030 Aveeno-only CMS rejected',
    kind: 'adr',
    authoredAt: '2025-04-02',
    authorId: 'person-mira',
    evidences: ['d-harbor-dynamo'],
    body: `Aveeno will not get its own CMS beside the DXP shared pipeline. Mira Chen rejected an Aveeno-only CMS. A separate space made the monthly task list hard to trace, and a request such as "all product modules changed in December" is a normal coordinator question, not an edge case.

The shared pipeline already holds the release log and the preview site. A second CMS would split publishing and force a second review story. Aveeno stays on the same path as Neutrogena, OGX, and the other JnJ brand projects.

This rejection is only about an Aveeno-only CMS. It is not a ban on Next.js for other clients.`,
  },
  {
    id: 'doc-adr-018',
    projectId: 'p-harbor',
    title: 'ADR-018 Payload-hash publish check',
    kind: 'adr',
    authoredAt: '2025-05-18',
    authorId: 'person-mira',
    evidences: ['d-harbor-hash'],
    body: `The payload-hash publish check was abandoned for Aveeno. Aveeno content publishes were protected by a SHA-256 payload hash. The hash was the publish check, stored for 24 hours. A retry with the same bytes returned the original publish result.

Mira Chen accepted the payload-hash publish check because the content job already retried on timeouts and the team wanted a server-side key that did not require a change to the ActiveCollab task. The hash included every field the job sent, including updatedAt.

ADR-021 later superseded this decision. The payload-hash publish check is not the current Aveeno rule.`,
  },
  {
    id: 'doc-adr-021',
    projectId: 'p-harbor',
    title: 'ADR-021 Stable content task id',
    kind: 'adr',
    authoredAt: '2025-06-09',
    authorId: 'person-mira',
    evidences: ['d-harbor-idem'],
    body: `The payload-hash publish check was abandoned for Aveeno. Each Aveeno content publish must carry the ActiveCollab task id. That content task id is the publish key. The key is stored for 72 hours. A retry of the same task returns the original result and does not publish the modules again.

ADR-021 superseded ADR-018. The payload-hash publish check was abandoned because the job included an updatedAt timestamp, and the content task id replaced that hash. A timeout retry changed the timestamp, changed the hash, and was accepted as a new publish. The December Aveeno duplicate publish wrote the same product modules twice. Samir Rahman led the correction with a compensating release. Live rows were not deleted by hand.

The content task id is the task number already on the Aveeno list, and it stays stable across retries. Keys may be deleted after 72 hours only if the release queue has acknowledged the publish. Deleting a key earlier can reintroduce duplicates. That residual open risk is the content task id TTL, and it still sits with Mira Chen.

This rule is about Aveeno content tasks. It is not the Propelhealth preview id.`,
  },
  {
    id: 'doc-adr-022',
    projectId: 'p-harbor',
    title: 'ADR-022 Aveeno release queue',
    kind: 'adr',
    authoredAt: '2025-06-11',
    authorId: 'person-mira',
    evidences: ['d-harbor-outbox'],
    body: `Aveeno publishes through a release queue in the same database as the content release log. The task transaction writes the release and the queue row together. A worker reads the queue and publishes. Preview sites never read the log directly.

ADR-022 depends on the content release log. A publish that fails is retried from the queue. Consumers must treat delivery as at-least-once and rely on the content task id from ADR-021.

Samir Rahman owns the queue alert. Queue lag is part of the Aveeno operations note for the monthly list.`,
  },
  {
    id: 'doc-inc-441',
    projectId: 'p-harbor',
    title: 'December Aveeno duplicate publish',
    kind: 'incident',
    authoredAt: '2025-12-02',
    authorId: 'person-samir',
    evidences: ['l-inc441'],
    body: `The December Aveeno duplicate publish is the change in the content pipeline. A retry of one content task must not create a second publish. During the December content drop a release-queue restart stalled the Aveeno projection. The job retried content tasks that had timed out. Under the payload-hash publish check the key was a hash of the payload. The payload included updatedAt, which the job refreshed on every retry, so each retry looked new.

The December Aveeno duplicate publish wrote the same product modules twice on the campaign pages. The pages looked wrong until a compensating release was appended. Nothing was deleted by hand. The release log stayed append-only, which made the correction auditable.

Samir Rahman commanded the incident. Mira Chen proposed the follow-up that became ADR-021. The content job must send the stable ActiveCollab task id, and Aveeno must abandon the payload-hash publish check. The 24-hour hash was the wrong shape for a retry that is the same content task with different bytes.

The change in the content pipeline is that a retry of one task must not create a second publish. Client review signed the corrected pages on 4 December. The lesson is that a publish key has to identify the content task, not the bytes of one attempt.`,
  },
  {
    id: 'doc-replay-runbook',
    projectId: 'p-harbor',
    title: 'Aveeno content release replay runbook',
    kind: 'runbook',
    authoredAt: '2025-12-08',
    authorId: 'person-mira',
    evidences: ['r-harbor-upcaster'],
    body: `Replay rebuilds Aveeno pages from the content release log. Run it only when the module migrator tests are green on the commit about to be deployed. That condition must be true before Aveeno content releases are replayed. A migrator edited in place will rewrite old campaign pages on the second replay.

The runbook allows four steps: pause the release queue, note the log position, run the projection, compare the product pages with the client preview, then resume. Do not delete releases to fix a replay. Corrections are new releases.

The open risk of module migrator drift stays open until tests cover every module version still stored. Mira Chen owns that risk. Owen Blake has accepted the residual exposure for versions older than March 2025 because those releases are few and already projected.`,
  },
  {
    id: 'doc-field-cognito-notes',
    projectId: 'p-fieldnote',
    title: 'Propelhealth WordPress spike notes',
    kind: 'meeting',
    authoredAt: '2025-02-11',
    authorId: 'person-jonah',
    evidences: ['d-field-cognito'],
    body: `Propelhealth Forward needed a site the content team could edit. The February spike favored WordPress, the same pattern as the Cogent microsite. It was quick to stand up. Jonah Adeyemi recorded the WordPress spike as the working assumption for the pilot.

Lena Ortiz asked the group to hold the decision. Another WordPress site would split Propelhealth Forward from the preview and release path the Next.js work already used. The Cogent registration microsite can stay on WordPress. Propelhealth Forward should not copy it.

These notes are the superseded WordPress spike, not the accepted build. The accepted decision is ADR-108, which uses Next.js.`,
  },
  {
    id: 'doc-adr-108',
    projectId: 'p-fieldnote',
    title: 'ADR-108 Propelhealth Forward on Next.js',
    kind: 'adr',
    authoredAt: '2025-02-28',
    authorId: 'person-lena',
    evidences: ['d-field-keycloak'],
    body: `Propelhealth Forward is built in Next.js instead of WordPress. ADR-108 superseded the WordPress spike. Lena Ortiz rejected a second CMS. Jonah Adeyemi accepted Next.js for the forward site, the page-change work, and the PMPK events updates.

Preview builds stay available for 8 hours after the pipeline has a problem, so a content review booked that day can still finish. That cache mitigates a preview outage. It is not a bypass. Approved pages still publish under the same release rule after the pipeline returns.

WordPress stays in the notes as the rejected alternative, and as the stack for the Cogent microsite. Do not rebuild Propelhealth Forward on WordPress.`,
  },
  {
    id: 'doc-adr-101',
    projectId: 'p-fieldnote',
    title: 'ADR-101 Propelhealth preview deploys',
    kind: 'adr',
    authoredAt: '2025-03-04',
    authorId: 'person-jonah',
    evidences: ['d-field-offline'],
    body: `Propelhealth Forward previews go through the DXP shared pipeline. The branch opens a preview, and the preview is the only client-facing URL. The site does not get its own public host. This depends on the DXP shared pipeline boundary in ADR-301, which says the pipeline is the only publish path.

Jonah Adeyemi accepted the design because page changes, including the 30 March forward page change, need a link the client can open before the task is closed. If the pipeline is down, the preview link waits. The page must not be pasted into another tool.

Copy can go stale on an old preview. The preview must show the build time before someone approves it. That stale-preview risk is still open. Each preview uses the ActiveCollab task id so a flaky upload does not open two previews for one task. That id belongs to Propelhealth. It is not the Aveeno content task id.`,
  },
  {
    id: 'doc-adr-104',
    projectId: 'p-fieldnote',
    title: 'ADR-104 Propelhealth creative retention',
    kind: 'adr',
    authoredAt: '2025-07-22',
    authorId: 'person-lena',
    evidences: ['d-field-photos'],
    body: `Propelhealth creatives are uploaded to asset storage. The database holds the key and the approval state. A working copy may sit on a laptop for 7 days so a failed upload can be retried, then the local file is deleted.

The site must refuse a creative that is not on the approved list. Unapproved Propelhealth creatives had been committed into the repository. Lena Ortiz owns the control. The lesson record describes that finding. ADR-104 is the durable rule.

Creatives are not stored in git. Only the upload status is stored there.`,
  },
  {
    id: 'doc-field-privacy',
    projectId: 'p-fieldnote',
    title: 'Lesson on unapproved Propelhealth creatives',
    kind: 'lesson',
    authoredAt: '2025-07-18',
    authorId: 'person-lena',
    evidences: ['l-field-privacy'],
    body: `The lesson came from committing unapproved Propelhealth creatives. While cutting the Propelhealth Forward page, creatives that were not approved were committed into the repository next to the page components. The client had not signed those files, and they shipped in a preview.

Lena Ortiz removed the files from the branch and confirmed they had not been copied into the production build. The lesson came from committing unapproved Propelhealth creatives. A convenient assets folder will collect whatever is on the desktop, so the flow has to refuse files that are not approved. ADR-104 records the 7-day local copy and the refusal rule.

Jonah Adeyemi changed the upload note on the task. The lesson is closed. The control remains in force.`,
  },
  {
    id: 'doc-adr-210',
    projectId: 'p-lumen',
    title: 'ADR-210 Phase 3 messaging approval',
    kind: 'adr',
    authoredAt: '2025-05-06',
    authorId: 'person-helen',
    evidences: ['d-lumen-hitl'],
    body: `Phoneblasterpro Phase 3 messaging changes are approved by the project coordinator before they deploy. The Laravel app does not ship a voice or SMS flow change on its own. That is how Phase 3 messaging changes are approved: a person approves them. Helen Cho set the rule with the client, Zane Graser. Priya Natarajan implemented the gate in the release checklist.

Splitting one messaging change into several small tasks to avoid the gate is not allowed. The checklist groups tasks opened on the same flow within 24 hours and applies the approval to the group. That grouping is the mitigation for the task-splitting risk.

The rule lives in this decision. A pilot assistant once quoted the Phase 2 flow with no source. That answer was withdrawn. The Phase 3 rule lives here and nowhere else.`,
  },
  {
    id: 'doc-adr-214',
    projectId: 'p-lumen',
    title: 'ADR-214 Phoneblasterpro and the DXP pipeline',
    kind: 'adr',
    authoredAt: '2025-05-20',
    authorId: 'person-priya',
    evidences: ['d-lumen-bff'],
    body: `Phoneblasterpro will not expose its own public marketing site. Client-facing release notes go through the DXP shared pipeline. ADR-214 depends on the pipeline boundary. Priya Natarajan accepted the dependency so the public page and the brand sites share one preview rule.

The Laravel admin stays on the private network. That admin is not a second public site. Helen Cho required the split so a Phase 3 messaging change can still be approved while the public pipeline is down. The public page shares the fate of the pipeline. The Laravel app does not.`,
  },
  {
    id: 'doc-lumen-chatbot',
    projectId: 'p-lumen',
    title: 'Lesson on the uncited Phase 2 answer',
    kind: 'lesson',
    authoredAt: '2025-05-09',
    authorId: 'person-helen',
    evidences: ['l-lumen-uncited'],
    body: `A pilot assistant told a developer that Phoneblasterpro messaging still used the Phase 2 flow. That was an old note. The Phase 3 rule is coordinator approval before a messaging change deploys. The assistant had no citation, so nobody could see the date or the source.

Helen Cho had the pilot switched off. The lesson is that a fluent answer without a source is a defect. Later assistants must cite the decision record. The rule is in ADR-210 and nowhere else.`,
  },
  {
    id: 'doc-adr-301',
    projectId: 'p-atlas',
    title: 'ADR-301 DXP shared pipeline boundary',
    kind: 'adr',
    authoredAt: '2025-01-30',
    authorId: 'person-priya',
    evidences: ['d-atlas-boundary', 'l-atlas-bypass'],
    body: `The risk that follows from making the DXP shared pipeline the only publish path is shared fate. The DXP shared pipeline is the only publish path for the JnJ brand sites. Aveeno, Zyrtec, Benadryl, Tylenol, Neutrogena, and OGX do not get a separate public host. Propelhealth Forward previews use the same path. Internal apps stay off that path.

Priya Natarajan accepted the boundary after a prototype published a brand page directly and skipped the review rule. That bypass is a lesson: a direct deploy from a laptop is a defect, even when it makes a demo easier.

The concentration is a risk. If the DXP shared pipeline is unavailable, Aveeno monthly drops and Propelhealth previews stop together. That shared-fate risk stays open. The Phoneblasterpro Laravel admin is intentionally outside that fate, so Phase 3 messaging can still be approved. Owen Blake reviews the risk each quarter. Do not publish a brand site from a laptop to keep a demo going.

The risk that follows from making the DXP shared pipeline the only publish path is this shared fate.`,
  },
  {
    id: 'doc-adr-308',
    projectId: 'p-atlas',
    title: 'ADR-308 Database and asset storage',
    kind: 'adr',
    authoredAt: '2025-02-04',
    authorId: 'person-priya',
    evidences: ['d-atlas-stores'],
    body: `The DXP shared pipeline stores records in Postgres and creative files in asset storage. The database holds the key, the owner, and the approval state. It does not hold the file bytes.

Propelhealth creatives and Aveeno campaign files follow this split. Business files do not live in the source repository. Priya Natarajan accepted the split so backups and retention can differ.

Phoneblasterpro is a special case. Its Laravel database holds the messaging flows, and it does not put call recordings in the brand asset bucket.`,
  },
  {
    id: 'doc-adr-012',
    projectId: 'p-atlas',
    title: 'ADR-012 OpenTelemetry on every new service',
    kind: 'adr',
    authoredAt: '2025-03-18',
    authorId: 'person-samir',
    evidences: ['d-otel'],
    body: `Every new service in the portfolio must emit OpenTelemetry traces. Samir Rahman required OpenTelemetry after two releases where a timeout could not be placed on one side of a hop. He is the person who required the baseline. The minimum is a server span per request, the caller trace id propagated, and the content task id as a span attribute when one exists.

The DXP shared pipeline and the Aveeno release queue comply. Propelhealth Forward does not emit traces from the browser. The preview host starts the trace. Browser tracing was rejected because content reviewers work from shared machines.

Owen Blake enforces the rule in design review. A service without a trace header on its pipeline route is not ready to ship.`,
  },
  {
    id: 'doc-risk-q3',
    projectId: 'p-atlas',
    title: 'Q3 delivery risk register',
    kind: 'register',
    authoredAt: '2025-09-30',
    authorId: 'person-owen',
    evidences: [],
    body: `The open risks that sit with Mira Chen are module migrator drift and the content task id TTL. Aveeno, module migrator drift, open, high. Replaying a content release can diverge if a migrator is edited in place. Mitigation in progress is a test per module version. The open risk sits with Mira Chen. The replay runbook forbids a replay while those tests are red.

Aveeno, content task id TTL, open, medium. A task id may be evicted after 72 hours before the release queue has acknowledged the publish. The open risk sits with Mira Chen. Eviction has to check the queue. The source decision is ADR-021.

Propelhealth Forward, stale preview content, open, medium. A reviewer can approve a page against an old preview. The open risk sits with Jonah Adeyemi. The preview shows the build time, and the pipeline rejects a preview older than 48 hours unless the reviewer confirms.

Propelhealth Forward, preview outage, mitigated, medium. An 8 hour preview cache covers a review meeting. The risk sits with Lena Ortiz. The source decision is ADR-108.

Phoneblasterpro, task splitting, mitigated, high. Messaging tasks on one flow inside 24 hours are grouped before the Phase 3 approval gate. The risk sits with Helen Cho. The source decision is ADR-210.

DXP shared pipeline, shared fate, open, high. A pipeline outage stops Aveeno drops and Propelhealth previews together. The Phoneblasterpro Laravel admin stays private. The open risk sits with Priya Natarajan. Owen Blake reviews it. The source decision is ADR-301.

The open risks that sit with Mira Chen are module migrator drift and the content task id TTL. Both are Aveeno risks. No other open risk in this register is hers.`,
  },
]
