import { useEffect, useRef, useState } from 'react'
import './App.css'
import { applyFinding, decide, label, LIMITS, newProject, removeClaim, removeEvidence, reportMarkdown, sampleProject, uid, updateClaim, upsertEvidence, VERDICTS } from './domain'
import { loadWorkspace, saveWorkspace } from './storage'
import { download, readScreenshot, readSource } from './files'
import { extractClaims, isFirebaseConfigured, reviewOne } from './firebase'
import { friendlyError } from './ai-errors'

const sourceName = (value) => value === 'ON_DEVICE' ? 'Actually processed on device' : value === 'IN_CLOUD' ? 'Actually processed in cloud' : 'Source not reported by SDK'
const emptyEvidence = () => ({ id: uid('E'), title: '', type: 'test_log', text: '', claimIds: [], image: null })

export default function App() {
  const [workspace, setWorkspace] = useState(null)
  const [storageStatus, setStorageStatus] = useState('Opening local reviews…')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('No AI request has run in this session.')
  const [progress, setProgress] = useState(null)
  const [mode, setMode] = useState('hybrid')
  const [consent, setConsent] = useState(false)
  const [activeClaim, setActiveClaim] = useState(null)
  const [draftEvidence, setDraftEvidence] = useState(emptyEvidence)
  const [note, setNote] = useState('')
  const [override, setOverride] = useState('needs_evidence')
  const [proposed, setProposed] = useState(null)
  const saveQueue = useRef(Promise.resolve())
  const fieldsetRef = useRef(null)

  useEffect(() => {
    let mounted = true
    loadWorkspace().then(saved => {
      if (!mounted) return
      if (saved && (saved.version !== 1 || !Array.isArray(saved.projects) || !saved.projects.length)) throw new Error('Saved workspace is not recognized. Existing browser data was left untouched.')
      const initial = newProject()
      setWorkspace(saved || { version: 1, activeId: initial.id, projects: [initial] })
      setStorageStatus(saved ? 'Opened saved reviews' : 'New local workspace')
    }).catch(cause => { if (mounted) { setError(`Local storage could not open: ${cause.message}`); setStorageStatus('Local storage unavailable. Reload after allowing browser storage.') } })
    return () => { mounted = false }
  }, [])

  useEffect(() => {
    if (!workspace) return
    // Serialize writes to prevent a slow earlier transaction overwriting newer edits.
    saveQueue.current = saveQueue.current.catch(() => {}).then(() => saveWorkspace(workspace)).then(() => setStorageStatus('Saved on this browser')).catch(() => { setStorageStatus('Save failed — export JSON now'); setError('Browser storage is full or unavailable. Export JSON to keep a copy; current changes are only in memory.') })
  }, [workspace])

  const project = workspace?.projects.find(p => p.id === workspace.activeId)
  const change = (fn) => setWorkspace(w => ({ ...w, projects: w.projects.map(p => p.id === w.activeId ? fn(p) : p) }))
  const resetPanels = () => { setActiveClaim(null); setDraftEvidence(emptyEvidence()); setNote(''); setProposed(null); setError('') }
  const addProject = (sample = false) => {
    if (workspace.projects.length >= 12) { setError('Keep up to 12 local reviews. Export older reviews for an external copy.'); return }
    const p = sample ? sampleProject() : newProject()
    setWorkspace(w => ({ ...w, activeId: p.id, projects: [...w.projects, p] })); resetPanels()
  }
  const selected = project?.claims.filter(c => c.selected) || []
  const current = project?.claims.find(c => c.id === activeClaim) || selected[0] || project?.claims[0]
  const linked = project?.evidence.filter(e => e.claimIds.includes(current?.id)) || []
  const counts = project?.claims.reduce((all, c) => { if (c.finding) all[c.decision?.verdict || c.finding.verdict]++; if (c.decision) all.human++; return all }, { supported: 0, contradicted: 0, needs_evidence: 0, human: 0 })
  const options = { cloudConsent: consent, onProgress: setProgress, onStatus: setStatus }

  const extract = async () => {
    setBusy(true); setError(''); setProgress(null); setStatus('Preparing claim extraction…')
    try {
      const result = await extractClaims(project.source, mode, options)
      setProposed(result)
      setStatus(`Extraction complete · ${sourceName(result.inferenceSource)}`)
    } catch (cause) { setError(friendlyError(cause)); setStatus('Extraction failed. No claims were changed. Retry after resolving the issue.') }
    finally { setBusy(false) }
  }
  const review = async () => {
    setBusy(true); setError(''); setProgress(null); setStatus(`Reviewing ${selected.length} selected claim(s)…`)
    // Start all model initializations inside this user gesture, including image variants.
    const results = await Promise.allSettled(selected.map(c => reviewOne(project, c, mode, options)))
    const failures = []
    const findings = []
    results.forEach((r, i) => r.status === 'fulfilled' ? findings.push(r.value) : failures.push(`${selected[i].id}: ${friendlyError(r.reason)}`))
    change(p => findings.reduce((next, f) => applyFinding(next, f), p))
    if (failures.length) setError(failures.join('\n'))
    setStatus(`${findings.length} of ${selected.length} claims reviewed. ${failures.length ? 'Select failed claims to retry.' : 'Inspect the AI suggestions before accepting them.'}`)
    setBusy(false)
  }
  const saveEvidence = (event) => {
    event.preventDefault()
    if (!draftEvidence.title.trim() || !draftEvidence.claimIds.length || (!draftEvidence.text.trim() && !draftEvidence.image)) { setError('Give evidence a title, link at least one claim, and provide text or a screenshot.'); return }
    if (draftEvidence.type === 'screenshot' && !draftEvidence.image) { setError('Attach a JPG/PNG screenshot or choose a text evidence type.'); return }
    if (project.evidence.length >= LIMITS.items && !project.evidence.some(e => e.id === draftEvidence.id)) { setError('Limit: 24 evidence items per review.'); return }
    change(p => upsertEvidence(p, { ...draftEvidence, title: draftEvidence.title.trim() }))
    setDraftEvidence(emptyEvidence()); setError('')
  }
  const humanDecision = (kind) => {
    try { change(p => decide(p, current.id, kind, kind === 'accepted' ? current.finding.verdict : override, note)); setNote(''); setError('') }
    catch (cause) { setError(cause.message) }
  }
  const canSend = isFirebaseConfigured && (mode === 'device' || consent)

  if (!project) return <main className="boot"><h1>ProofPack</h1><p role="status">{storageStatus}</p>{error && <p role="alert">{error}</p>}</main>
  return <div className="app-shell">
    <a href="#main-content" className="skip-link">Skip to review workspace</a>
    <header className="topbar"><a className="brand" href="#main-content"><span className="brand-icon">P</span>ProofPack<span className="brand-dot">.</span></a><span className="local-state">◉ {storageStatus}</span></header>
    <div className="project-bar"><label>Open review<select value={workspace.activeId} disabled={busy} onChange={e => { setWorkspace(w => ({ ...w, activeId: e.target.value })); resetPanels() }}>{workspace.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><button disabled={busy} onClick={() => addProject()}>＋ New review</button><button disabled={busy} onClick={() => addProject(true)}>Load sample project</button></div>
    <main id="main-content">
      <section className="intro"><div className="eyebrow">BUILD WITH PROOF</div><h1>Make every claim<br /><em>earn its place.</em></h1><p>Connect project promises to supplied evidence. Find gaps, refine the wording, and leave a clear review trail.</p></section>
      {project.sample && <div className="sample-banner"><strong>Fictional sample project</strong> · These are supplied example artifacts. No tests were executed by ProofPack. AI verdicts appear only after an actual review.</div>}
      {error && <div role="alert" className="error-message"><strong>Action needed</strong><p>{error}</p><button onClick={() => setError('')}>Dismiss</button></div>}
      <section className="processing card"><div><span className="section-kicker">PROCESSING CONTROL</span><h2>Your content. Your choice.</h2></div><label>Inference preference<select value={mode} disabled={busy} onChange={e => { setMode(e.target.value); setConsent(false) }}><option value="hybrid">Device preferred · cloud fallback allowed</option><option value="device">Device only · never cloud fallback</option><option value="cloud">Cloud only · explicit testing path</option></select></label>
        <p>{mode === 'device' ? 'Requests stay in the on-device inference path. If the device model is unavailable, the request fails rather than falling back. Initial model download and App Check setup may require network access.' : 'The source text, selected claim text, linked evidence notes, and linked screenshot pixels used for each request may be sent to Google cloud AI. Unlinked evidence is excluded from claim reviews.'}</p>
        {mode !== 'device' && <label className="check-line"><input type="checkbox" disabled={busy} checked={consent} onChange={e => setConsent(e.target.checked)} /> I allow cloud processing for this session in this mode.</label>}
        {!isFirebaseConfigured && <details className="setup"><summary>Firebase connection required for AI actions</summary><p>Set Firebase Web app values and the reCAPTCHA Enterprise site key in .env.local. Restart Vite. Manual review, evidence linking, saving, and exports work without a connection.</p></details>}
        <div role="status" aria-live="polite" className="operation-status">{busy && <span className="spinner" />}{status}{busy && progress !== null && <span>Device download: {progress}%</span>}</div>
      </section>
      <fieldset ref={fieldsetRef} disabled={busy} className="editor-fieldset">
      <section className="card source-section"><div className="section-heading"><div><span className="section-kicker">01 / PROJECT SOURCE</span><h2>Start with what your project says.</h2></div><label className="file-button">Import .md / .txt<input type="file" accept=".md,.txt,text/plain,text/markdown" onChange={async e => { const f = e.target.files[0]; if (!f) return; try { const source = await readSource(f); change(p => ({ ...p, source })); setProposed(null); setError('') } catch (cause) { setError(cause.message) } e.target.value = '' }} /></label></div>
        <label>Review name<input value={project.name} maxLength={80} onChange={e => change(p => ({ ...p, name: e.target.value }))} /></label>
        <label>README, project description, or release notes<textarea rows={5} maxLength={LIMITS.source} value={project.source} placeholder="Paste the claims your project makes…" onChange={e => { change(p => ({ ...p, source: e.target.value })); setProposed(null) }} /></label><div className="source-actions"><small>{project.source.length.toLocaleString()} / 6,000 characters · English text</small><button className="primary" disabled={!canSend || !project.source.trim()} onClick={extract}>Extract claims with AI ↗</button></div>
        {proposed && <div className="proposal"><h3>{proposed.claims.length} proposed claims</h3><p>{sourceName(proposed.inferenceSource)}. Review and edit them before adding.</p>{proposed.claims.map(c => <label key={c.id}><input value={c.text} maxLength={LIMITS.claim} onChange={e => setProposed(r => ({ ...r, claims: r.claims.map(x => x.id === c.id ? { ...x, text: e.target.value } : x) }))} /></label>)}<button disabled={!proposed.claims.length || project.claims.length + proposed.claims.length > LIMITS.claims || proposed.claims.some(c => !c.text.trim())} onClick={() => { change(p => ({ ...p, claims: [...p.claims, ...proposed.claims], operations: [...p.operations, { kind: 'extraction', inferenceSource: proposed.inferenceSource, at: new Date().toISOString() }] })); setProposed(null) }}>Add these claims</button><button onClick={() => setProposed(null)}>Discard proposals</button></div>}
      </section>
      <div className="workspace-grid">
      <section className="card claims-panel"><div className="section-heading"><div><span className="section-kicker">02 / CLAIMS</span><h2>Specific. Checkable. Reviewable.</h2></div><span className="count">{project.claims.length}/{LIMITS.claims}</span></div><p className="muted">Select claims to review. Open a claim to inspect its evidence and findings.</p>
        {!project.claims.length && <div className="empty-state">Extract claims above, add one manually, or load the labelled sample.</div>}
        {project.claims.map(c => <article className={`claim-item ${current?.id === c.id ? 'active' : ''}`} key={c.id}><div className="claim-item-top"><label className="check-line"><input type="checkbox" checked={c.selected} onChange={e => change(p => updateClaim(p, c.id, { selected: e.target.checked }))} /><span className="mono">{c.id}</span></label><button className="text-button" onClick={() => change(p => removeClaim(p, c.id))} aria-label={`Remove ${c.id}`}>Remove</button></div><label className="visually-hidden" htmlFor={c.id}>Claim {c.id}</label><textarea id={c.id} rows={2} value={c.text} maxLength={LIMITS.claim} onChange={e => change(p => updateClaim(p, c.id, { text: e.target.value }))} /><div className="claim-item-bottom"><span className={`verdict ${c.decision?.verdict || c.finding?.verdict || ''}`}>{c.decision ? 'Human · ' : c.finding ? 'AI · ' : ''}{label(c.decision?.verdict || c.finding?.verdict || 'Not reviewed')}</span><button onClick={() => { setActiveClaim(c.id); setNote(''); setOverride('needs_evidence') }}>Open →</button></div></article>)}
        <button className="add-button" disabled={project.claims.length >= LIMITS.claims} onClick={() => { const id = uid('C'); change(p => ({ ...p, claims: [...p.claims, { id, text: 'New claim', selected: true }] })); setActiveClaim(id) }}>＋ Add a claim</button>
        <button className="primary wide" disabled={!canSend || !selected.length || selected.some(c => !c.text.trim())} onClick={review}>Review {selected.length} selected claim{selected.length === 1 ? '' : 's'} ↗</button><small>Each request contains one claim and only its linked evidence. Up to 2 screenshots per claim.</small>
      </section>
      <div className="right-stack">
      <section className="card evidence-panel"><span className="section-kicker">03 / EVIDENCE</span><h2>Show your working.</h2><p className="muted">{current ? `Linked to ${current.id}: ${current.text}` : 'Add a claim to start linking evidence.'}</p>
        {linked.map(e => <article className="evidence-item" key={e.id}><div><span className="mono">{e.id}</span> · {e.type.replace('_', ' ')}</div><h3>{e.title}</h3><p>{e.text}</p>{e.image && <img className="evidence-preview" src={`data:${e.image.mimeType};base64,${e.image.data}`} alt={`Supplied screenshot: ${e.title}`} />}<button onClick={() => setDraftEvidence({ ...e })}>Edit evidence</button><button onClick={() => change(p => removeEvidence(p, e.id))}>Remove evidence</button></article>)}
        {!linked.length && <p className="empty-state">No evidence linked to this claim yet.</p>}
        <details open={Boolean(draftEvidence.title)}><summary>Add or edit evidence · {project.evidence.length}/{LIMITS.items} items</summary><form onSubmit={saveEvidence} className="evidence-form"><label>Title<input value={draftEvidence.title} maxLength={100} onChange={e => setDraftEvidence(d => ({ ...d, title: e.target.value }))} required /></label><label>Type<select value={draftEvidence.type} onChange={e => setDraftEvidence(d => ({ ...d, type: e.target.value, image: null }))}><option value="test_log">Test log</option><option value="code">Code excerpt</option><option value="note">Note</option><option value="screenshot">Screenshot</option></select></label><label>Evidence text<textarea rows={3} maxLength={LIMITS.evidence} value={draftEvidence.text} onChange={e => setDraftEvidence(d => ({ ...d, text: e.target.value }))} placeholder="Include the test environment and observed result. Do not paste secrets." /></label><small>{draftEvidence.text.length}/{LIMITS.evidence} characters</small>
          {draftEvidence.type === 'screenshot' && <label>JPG / PNG · up to 2 MB<input type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" onChange={async e => { const f = e.target.files[0]; if (!f) return; try { const image = await readScreenshot(f); setDraftEvidence(d => ({ ...d, image })); setError('') } catch (cause) { setError(cause.message) } e.target.value = '' }} />{draftEvidence.image && <><img className="evidence-preview" alt="Screenshot attachment preview" src={`data:${draftEvidence.image.mimeType};base64,${draftEvidence.image.data}`} /><small>Resized to {draftEvidence.image.width} × {draftEvidence.image.height} for bounded review. Original remains on your computer.</small></>}</label>}
          <div className="link-choices"><span>Link to claims</span>{project.claims.map(c => <label className="check-line" key={c.id}><input type="checkbox" checked={draftEvidence.claimIds.includes(c.id)} onChange={e => setDraftEvidence(d => ({ ...d, claimIds: e.target.checked ? [...d.claimIds, c.id] : d.claimIds.filter(id => id !== c.id) }))} />{c.text}</label>)}</div><button className="primary" type="submit">Save evidence</button><button type="button" onClick={() => setDraftEvidence(emptyEvidence())}>Clear form</button></form></details>
        {project.evidence.some(e => !e.claimIds.length) && <p className="muted">Unlinked evidence: {project.evidence.filter(e => !e.claimIds.length).map(e => <button key={e.id} onClick={() => setDraftEvidence({ ...e })}>{e.title}</button>)}</p>}
      </section>
      <section className="card findings-panel"><span className="section-kicker">04 / FINDINGS & HUMAN REVIEW</span><h2>Decide what the evidence earns.</h2>
        {!current?.finding ? <p className="empty-state">Select a claim and run a review. No verdicts are pre-filled.</p> : <><div className="finding-heading"><span className={`verdict ${current.finding.verdict}`}>AI suggested · {label(current.finding.verdict)}</span><small>{sourceName(current.finding.inferenceSource)}</small></div><p className="muted mono">{current.id}</p><h3>{current.text}</h3><dl>{[['Reason', 'reason'], ['Limits of supplied evidence', 'limitations'], ['Missing evidence', 'missingEvidence'], ['Suggested wording', 'suggestedWording'], ['Next useful test', 'nextTest']].map(([title, key]) => <div key={key}><dt>{title}</dt><dd>{current.finding[key]}</dd></div>)}</dl><div className="citation-row">Evidence references: {current.finding.evidenceIds.length ? current.finding.evidenceIds.map(id => <button key={id} onClick={() => setDraftEvidence({ ...project.evidence.find(e => e.id === id) })}>{id}</button>) : 'No evidence supplied/referenced'}</div>
          {current.decision && <div className="human-decision"><strong>Human {current.decision.kind} · {label(current.decision.verdict)}</strong><p>{current.decision.note}</p></div>}
          <label>Reviewer note (required)<textarea rows={2} maxLength={1200} value={note} onChange={e => setNote(e.target.value)} placeholder="Why do you agree, or why are you changing the verdict?" /></label><div className="decision-actions"><button disabled={!note.trim()} onClick={() => humanDecision('accepted')}>Accept AI suggestion</button><label>Override verdict<select value={override} onChange={e => setOverride(e.target.value)}>{VERDICTS.map(v => <option key={v} value={v}>{label(v)}</option>)}</select></label><button disabled={!note.trim()} onClick={() => humanDecision('overridden')}>Save override</button></div><small>Editing a claim or linked evidence clears affected findings and human decisions.</small></>}
      </section></div></div>
      </fieldset>
      <section className="card summary-panel"><div><span className="section-kicker">05 / REVIEW SUMMARY</span><h2>A trail you can stand behind.</h2><p className="muted">Counts describe this review, not an independently validated readiness score.</p></div><div className="summary-counts">{VERDICTS.map(v => <div key={v}><strong>{counts[v]}</strong><span>{label(v)}</span></div>)}<div><strong>{project.claims.length - project.claims.filter(c => c.finding).length}</strong><span>Not reviewed</span></div><div><strong>{counts.human}</strong><span>Human reviewed</span></div></div><div className="export-actions"><button onClick={() => download(reportMarkdown(project), 'proofpack-report.md', 'text/markdown')}>Export Markdown ↓</button><button onClick={() => download(JSON.stringify({ format: 'proofpack-review-v1', project }, null, 2), 'proofpack-report.json', 'application/json')}>Export JSON ↓</button></div><p className="report-note">Reports include evidence IDs, suggestions, actual reported inference sources, and human notes. JSON also includes compressed screenshots. Supplied evidence is not independently authenticated.</p></section>
      <section className="how-it-works"><div><span className="section-kicker">EVIDENCE FIRST</span><h2>Say what you can show.</h2></div><p>ProofPack reviews the artifacts you supply. It does not execute tests, audit a repository, or certify your software. Keep confidential material out of cloud-enabled requests unless you intend to share it.</p></section>
    </main><footer><span>ProofPack · Make every claim earn its place.</span><span>Built for #BuildHybridAI 2026</span></footer>
  </div>
}
