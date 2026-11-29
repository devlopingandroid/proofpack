export const VERDICTS = ['supported', 'contradicted', 'needs_evidence']
export const LIMITS = { source: 6000, claims: 12, claim: 350, evidence: 1800, items: 24, file: 2 * 1024 * 1024, request: 10500, images: 2 }
export const uid = (prefix) => `${prefix}-${crypto.randomUUID()}`
export const label = (value) => ({ supported: 'Supported', contradicted: 'Contradicted', needs_evidence: 'Needs evidence' }[value] || value)
export const newProject = () => ({ id: uid('project'), name: 'Untitled review', sample: false, source: '', claims: [], evidence: [], operations: [] })
export function sampleProject() {
  const p = newProject()
  return { ...p, name: 'Sample · PocketNotes release', sample: true,
    source: '# PocketNotes\nThe app always works offline. Notes are saved locally after refresh. The app supports Chrome, Android and iOS.',
    claims: [
      { id: 'C-01', text: 'The app always works offline.', selected: true },
      { id: 'C-02', text: 'Notes are saved locally after refresh.', selected: true },
      { id: 'C-03', text: 'The app supports Chrome, Android and iOS.', selected: true },
    ], evidence: [
      { id: 'E-01', title: 'Offline check · supplied sample', type: 'test_log', claimIds: ['C-01'], text: 'Offline generation passed on Chrome with a downloaded local model. Generation failed on a device without that model. This is fictional demo evidence, not a test executed by ProofPack.' },
      { id: 'E-02', title: 'Refresh check · supplied sample', type: 'test_log', claimIds: ['C-02'], text: 'Created note N1, refreshed Chrome, reopened the page; note N1 remained. Fictional demo evidence supplied for the example.' },
      { id: 'E-03', title: 'Build inventory · supplied sample', type: 'note', claimIds: ['C-03'], text: 'Only a Chrome web build and Chrome testing notes are supplied. No Android or iOS builds or tests. Fictional demo evidence.' },
    ] }
}
export function invalidate(project, claimIds) {
  const ids = new Set(claimIds)
  return { ...project, claims: project.claims.map((c) => ids.has(c.id) ? { ...c, finding: null, decision: null } : c) }
}
export function updateClaim(project, id, patch) {
  const updated = patch.text !== undefined ? invalidate(project, [id]) : project
  return { ...updated, claims: updated.claims.map(c => c.id === id ? { ...c, ...patch } : c) }
}
export function removeClaim(project, id) {
  return { ...project, claims: project.claims.filter(c => c.id !== id), evidence: project.evidence.map(e => ({ ...e, claimIds: e.claimIds.filter(i => i !== id) })) }
}
export function upsertEvidence(project, evidence) {
  const previous = project.evidence.find(e => e.id === evidence.id)
  const next = invalidate(project, [...(previous?.claimIds || []), ...evidence.claimIds])
  return { ...next, evidence: previous ? next.evidence.map(e => e.id === evidence.id ? evidence : e) : [...next.evidence, evidence] }
}
export function removeEvidence(project, id) {
  const item = project.evidence.find(e => e.id === id)
  return { ...invalidate(project, item?.claimIds || []), evidence: project.evidence.filter(e => e.id !== id) }
}
function requireText(value, name, max = 2400, empty = false) {
  if (typeof value !== 'string' || (!empty && !value.trim()) || value.length > max) throw new Error(`Invalid AI response: ${name}. Retry the operation.`)
  return value.trim()
}
export function validateExtraction(data, source) {
  if (!data || !Array.isArray(data.claims) || data.claims.length > LIMITS.claims) throw new Error('Invalid AI response: claims array.')
  const texts = data.claims.map(c => requireText(c.text, 'claim text', LIMITS.claim))
  if (new Set(texts).size !== texts.length) throw new Error('Invalid AI response: duplicate claims.')
  const normalize = text => text.replace(/\s+/g, ' ').trim()
  const quotes = source === undefined ? null : data.claims.map(c => {
    const quote = requireText(c.sourceQuote, 'source quote', LIMITS.source)
    if (!normalize(source).includes(normalize(quote))) throw new Error('Invalid AI response: source quote was not found in your text. No claims were added. Retry extraction.')
    return quote
  })
  return texts.map((text, i) => ({ id: uid('C'), text, selected: true, ...(quotes ? { sourceQuote: quotes[i] } : {}) }))
}
export function validateFinding(data, claim, evidence) {
  if (!data || data.claimId !== claim.id || !VERDICTS.includes(data.verdict)) throw new Error('Invalid AI response: claim ID or verdict does not match.')
  const linked = new Set(evidence.filter(e => e.claimIds.includes(claim.id)).map(e => e.id))
  if (!Array.isArray(data.evidenceIds) || data.evidenceIds.some(id => !linked.has(id)) || new Set(data.evidenceIds).size !== data.evidenceIds.length) throw new Error('Invalid AI response: unknown, unlinked or duplicate evidence reference.')
  if (data.verdict !== 'needs_evidence' && !data.evidenceIds.length) throw new Error('Invalid AI response: this verdict requires evidence references.')
  const result = { claimId: claim.id, verdict: data.verdict, evidenceIds: data.evidenceIds }
  for (const key of ['reason', 'limitations', 'missingEvidence', 'suggestedWording', 'nextTest']) result[key] = requireText(data[key], key)
  return result
}
export function validateTextFile(file) {
  if (!/\.(md|txt)$/i.test(file.name) || file.size > 32 * 1024) throw new Error('Use a .md or .txt file smaller than 32 KB. Imported text is limited to 6,000 characters.')
}
export function validateImage(file) {
  if (!['image/jpeg', 'image/png'].includes(file.type) || !/\.(png|jpe?g)$/i.test(file.name) || file.size > LIMITS.file) throw new Error('Use a JPG or PNG image up to 2 MB.')
}
export function buildPayload(project, claim) {
  const items = project.evidence.filter(e => e.claimIds.includes(claim.id))
  if (items.filter(e => e.image).length > LIMITS.images) throw new Error('Link no more than two screenshots to one claim.')
  const data = { claim: { id: claim.id, text: claim.text }, evidence: items.map(({ id, title, type, text, image }) => ({ id, title, type, text, hasImage: Boolean(image) })) }
  if (JSON.stringify(data).length > LIMITS.request) throw new Error('This claim has too much evidence for one review. Shorten notes or unlink some evidence.')
  return { data, images: items.filter(e => e.image).map(e => ({ id: e.id, ...e.image })) }
}
export function applyFinding(project, finding) {
  if (!project.claims.some(c => c.id === finding.claimId)) throw new Error('Claim no longer exists.')
  return { ...project, claims: project.claims.map(c => c.id === finding.claimId ? { ...c, finding, decision: null } : c) }
}
export function decide(project, claimId, kind, verdict, note) {
  const claim = project.claims.find(c => c.id === claimId)
  if (!claim?.finding || !['accepted', 'overridden'].includes(kind) || !VERDICTS.includes(verdict) || !note.trim()) throw new Error('A reviewed claim and a reviewer note are required.')
  return { ...project, claims: project.claims.map(c => c.id === claimId ? { ...c, decision: { kind, verdict, note: note.trim(), at: new Date().toISOString() } } : c) }
}
const mdText = (text) => String(text || '').replace(/[<>]/g, '').replace(/([\\`*_{}[\]#|!])/g, '\\$1')
export function reportMarkdown(project) {
  const lines = [`# ${mdText(project.name)} — ProofPack`, '', 'Supplied evidence review. ProofPack did not execute tests or independently verify supplied artifacts.', ...(project.sample ? ['', '**FICTIONAL SAMPLE PROJECT — demonstration data only.**'] : []), '']
  for (const c of project.claims) {
    const f = c.finding
    lines.push(`## ${mdText(c.id)} · ${mdText(c.text)}`, '', `AI suggestion: ${f ? label(f.verdict) : 'Not reviewed'}`, `Human decision: ${c.decision ? `${c.decision.kind} · ${label(c.decision.verdict)} · ${mdText(c.decision.note)}` : 'Pending'}`)
    if (c.sourceQuote) lines.push(`Source excerpt: ${mdText(c.sourceQuote)}`)
    if (f) lines.push(`Actual inference source: ${f.inferenceSource || 'Unknown (SDK did not report)'}`, `Reason: ${mdText(f.reason)}`, `Evidence references: ${f.evidenceIds.map(mdText).join(', ') || 'None'}`, `Limitations: ${mdText(f.limitations)}`, `Missing evidence: ${mdText(f.missingEvidence)}`, `Suggested wording: ${mdText(f.suggestedWording)}`, `Next test: ${mdText(f.nextTest)}`)
    lines.push('')
  }
  lines.push('## Evidence inventory', '')
  for (const e of project.evidence) lines.push(`### ${mdText(e.id)} · ${mdText(e.title)}`, `Type: ${mdText(e.type)} · Linked claims: ${e.claimIds.map(mdText).join(', ') || 'None'}`, '', mdText(e.text), ...(e.image ? ['', 'Screenshot attached in JSON export; content not independently authenticated.'] : []), '')
  return lines.join('\n')
}
