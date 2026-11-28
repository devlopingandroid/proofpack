import test from 'node:test'
import assert from 'node:assert/strict'
import { applyFinding, buildPayload, decide, invalidate, LIMITS, newProject, removeClaim, removeEvidence, reportMarkdown, sampleProject, updateClaim, upsertEvidence, validateExtraction, validateFinding, validateImage, validateTextFile } from '../src/domain.js'
import { friendlyError } from '../src/ai-errors.js'
import 'fake-indexeddb/auto'
import { loadWorkspace, saveWorkspace } from '../src/storage.js'

const fixture = (id = 'C-01') => ({ claimId: id, verdict: 'needs_evidence', evidenceIds: ['E-01'], reason: 'One supplied check is narrow.', limitations: 'Supplied text is not independently verified.', missingEvidence: 'Other devices were not tested.', suggestedWording: 'Works offline with a downloaded model.', nextTest: 'Disable networking on a device without the model.' })

test('new reviews start empty; sample is explicitly fictional with no synthetic verdicts', () => {
  const p = newProject(); assert.equal(p.sample, false); assert.equal(p.claims.length, 0)
  const s = sampleProject(); assert.equal(s.sample, true); assert.ok(s.evidence.every(e => /fictional/i.test(e.text))); assert.ok(s.claims.every(c => !c.finding))
})
test('extractor validates atomic claim strings and assigns stable unique IDs', () => {
  const claims = validateExtraction({ claims: [{ text: 'Works offline.' }, { text: 'Saves locally.' }] })
  assert.notEqual(claims[0].id, claims[1].id); assert.ok(claims.every(c => c.selected))
  assert.throws(() => validateExtraction({ claims: [{ text: 'a' }, { text: 'a' }] }))
  assert.throws(() => validateExtraction({ claims: [{ text: 'x'.repeat(351) }] }))
  assert.throws(() => validateExtraction({ claims: 'bad' }))
})
test('findings must match claim IDs and only linked evidence IDs', () => {
  const p = sampleProject(); assert.equal(validateFinding(fixture(), p.claims[0], p.evidence).claimId, 'C-01')
  for (const bad of [{ claimId: 'C-02' }, { evidenceIds: ['E-02'] }, { evidenceIds: ['invented'] }, { evidenceIds: ['E-01', 'E-01'] }, { verdict: 'guaranteed' }, { reason: '' }]) assert.throws(() => validateFinding({ ...fixture(), ...bad }, p.claims[0], p.evidence))
})
test('supported/contradicted findings need references; no-evidence claims remain reviewable', () => {
  const p = sampleProject()
  assert.throws(() => validateFinding({ ...fixture(), verdict: 'supported', evidenceIds: [] }, p.claims[0], p.evidence))
  assert.equal(validateFinding({ ...fixture(), evidenceIds: [] }, p.claims[0], []).verdict, 'needs_evidence')
})
test('out-of-order findings are applied by stable ID rather than array position', () => {
  let p = sampleProject(); p = applyFinding(p, { ...fixture('C-03'), evidenceIds: ['E-03'] }); p = applyFinding(p, fixture())
  assert.equal(p.claims[2].finding.claimId, 'C-03'); assert.equal(p.claims[0].finding.claimId, 'C-01'); assert.equal(p.claims[1].finding, undefined)
  assert.throws(() => applyFinding(p, fixture('missing')))
})
test('editing linked evidence invalidates findings and decisions on old and new links', () => {
  let p = applyFinding(sampleProject(), fixture()); p = decide(p, 'C-01', 'overridden', 'contradicted', 'Reviewed original evidence.')
  p = upsertEvidence(p, { ...p.evidence[0], claimIds: ['C-02'] })
  assert.equal(p.claims[0].finding, null); assert.equal(p.claims[0].decision, null); assert.equal(p.claims[1].finding, null)
})
test('claim edits and evidence removal clear stale decisions; selection does not', () => {
  const p = decide(applyFinding(sampleProject(), fixture()), 'C-01', 'accepted', 'needs_evidence', 'Narrow environment only.')
  assert.ok(updateClaim(p, 'C-01', { selected: false }).claims[0].finding)
  assert.equal(updateClaim(p, 'C-01', { text: 'Changed claim' }).claims[0].decision, null)
  assert.equal(removeEvidence(p, 'E-01').claims[0].finding, null)
  assert.equal(invalidate(p, ['C-01']).claims[0].finding, null)
})
test('removing a claim removes dangling evidence links', () => {
  const p = removeClaim(sampleProject(), 'C-01'); assert.ok(p.evidence.every(e => !e.claimIds.includes('C-01')))
})
test('review payload excludes unlinked evidence and bounds image counts / text', () => {
  const p = sampleProject(); const payload = buildPayload(p, p.claims[0]); assert.deepEqual(payload.data.evidence.map(e => e.id), ['E-01'])
  p.evidence.push(...Array.from({ length: 3 }, (_, i) => ({ id: `I${i}`, title: 'Image', claimIds: ['C-01'], image: { data: 'fixture', mimeType: 'image/png' } })))
  assert.throws(() => buildPayload(p, p.claims[0]), /two screenshots/)
  const other = sampleProject(); other.evidence[0].text = 'x'.repeat(LIMITS.request + 1); assert.throws(() => buildPayload(other, other.claims[0]), /too much/)
})
test('human decisions require finding and nonempty reviewer note', () => {
  assert.throws(() => decide(sampleProject(), 'C-01', 'accepted', 'supported', 'reason'))
  const p = applyFinding(sampleProject(), fixture()); assert.throws(() => decide(p, 'C-01', 'accepted', 'needs_evidence', ' '))
  const result = decide(p, 'C-01', 'overridden', 'contradicted', 'Observed failure contradicts always.'); assert.equal(result.claims[0].decision.verdict, 'contradicted')
})
test('Markdown preserves evidence references, human notes and unknown processing source without fabrication', () => {
  const p = decide(applyFinding(sampleProject(), fixture()), 'C-01', 'accepted', 'needs_evidence', 'Checked supplied log.')
  const report = reportMarkdown(p); assert.match(report, /FICTIONAL SAMPLE/); assert.match(report, /E-01/); assert.match(report, /Unknown/); assert.match(report, /Checked supplied log/); assert.doesNotMatch(report, /Actually processed in cloud/)
  assert.equal(JSON.parse(JSON.stringify(p)).evidence[0].id, 'E-01')
})
test('file type and size validation rejects misleading/oversized inputs', () => {
  validateTextFile({ name: 'README.md', size: 100 }); validateImage({ name: 'check.png', type: 'image/png', size: 100 })
  assert.throws(() => validateTextFile({ name: 'report.pdf', size: 100 })); assert.throws(() => validateImage({ name: 'x.png', type: 'image/gif', size: 100 })); assert.throws(() => validateImage({ name: 'x.png', type: 'image/png', size: LIMITS.file + 1 }))
})
test('IndexedDB roundtrip preserves projects, attachments, findings and decisions', async () => {
  const p = decide(applyFinding(sampleProject(), fixture()), 'C-01', 'accepted', 'needs_evidence', 'Test note.')
  p.evidence[0].image = { data: 'fixture-only', mimeType: 'image/png' }
  const w = { version: 1, activeId: p.id, projects: [p] }; await saveWorkspace(w); assert.deepEqual(await loadWorkspace(), w)
})
test('actionable errors cover App Check, quota, offline and unavailable devices', () => {
  assert.match(friendlyError(new Error('403 AppCheck')), /App Check/); assert.match(friendlyError(new Error('429 quota')), /quota/); assert.match(friendlyError(new Error('Failed to fetch')), /network/); assert.match(friendlyError(new Error('LanguageModel unavailable')), /not sent.*cloud/)
})
