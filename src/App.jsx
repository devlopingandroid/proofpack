import { useEffect, useRef, useState } from 'react'
import './App.css'
import { applyFinding, decide, invalidate, label, LIMITS, newProject, removeClaim, removeEvidence, reportMarkdown, sampleProject, uid, updateClaim, upsertEvidence, VERDICTS } from './domain'
import { loadWorkspace, saveWorkspace } from './storage'
import { download, readScreenshot, readSource } from './files'
import { extractClaims, isFirebaseConfigured, prepareReview } from './firebase'
import { runPreparedBatch } from './review-batch'
import { friendlyError } from './ai-errors'
import CodeReview from './CodeReview'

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
  const [detailPanel, setDetailPanel] = useState('evidence')
  const [step, setStep] = useState('source')
  const [evidenceFormOpen, setEvidenceFormOpen] = useState(false)
  const [productMode, setProductMode] = useState('code')
  const saveQueue = useRef(Promise.resolve())

  useEffect(() => {
    let mounted = true
    loadWorkspace().then(saved => {
      if (!mounted) return
      if (saved && (saved.version !== 1 || !Array.isArray(saved.projects) || !saved.projects.length)) throw new Error('Saved workspace is not recognized. Existing browser data was left untouched.')
      const initial = newProject()
      setWorkspace(saved || { version: 1, activeId: initial.id, projects: [initial] })
      setStorageStatus(saved ? 'Opened saved reviews' : 'New local workspace')
      if (saved?.projects.find(p => p.id === saved.activeId)?.claims.length) setStep('review')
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
  const resetPanels = () => { setActiveClaim(null); setDraftEvidence(emptyEvidence()); setNote(''); setProposed(null); setError(''); setDetailPanel('evidence'); setEvidenceFormOpen(false) }
  const addProject = (sample = false) => {
    if (workspace.projects.length >= 12) { setError('Keep up to 12 local reviews. Export older reviews for an external copy.'); return }
    const p = sample ? sampleProject() : newProject()
    setWorkspace(w => ({ ...w, activeId: p.id, projects: [...w.projects, p] })); resetPanels(); setStep(sample ? 'review' : 'source')
  }
  const selected = project?.claims.filter(c => c.selected) || []
  const current = project?.claims.find(c => c.id === activeClaim) || selected[0] || project?.claims[0]
  const linked = project?.evidence.filter(e => e.claimIds.includes(current?.id)) || []
  const counts = project?.claims.reduce((all, c) => { if (c.finding) all[c.decision?.verdict || c.finding.verdict]++; if (c.decision) all.human++; return all }, { supported: 0, contradicted: 0, needs_evidence: 0, human: 0 })
  const reviewed = project?.claims.filter(c => c.finding).length || 0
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
  const review = async (targets = selected) => {
    if (!targets.length) return
    setStep('review')
    setDetailPanel('findings')
    setBusy(true); setError(''); setProgress(null); setStatus(`Reviewing ${targets.length} claim(s)…`)
    change(p => invalidate(p, targets.map(c => c.id)))
    try {
      const results = await runPreparedBatch(targets, c => prepareReview(project, c, mode, options), finding => change(p => applyFinding(p, finding)))
      const failures = results.filter(r => r.status === 'rejected').map(r => `${r.id}: ${friendlyError(r.reason)}`)
      if (failures.length) setError(failures.join('\n'))
      setStatus(`${results.length - failures.length} of ${targets.length} claims reviewed. ${failures.length ? 'Select failed claims to retry.' : 'Inspect the AI suggestions before accepting them.'}`)
    } catch (cause) { setError(friendlyError(cause)); setStatus('Review stopped. Completed findings remain saved.') }
    finally { setBusy(false) }
  }
  const saveEvidence = (event) => {
    event.preventDefault()
    if (!draftEvidence.title.trim() || !draftEvidence.claimIds.length || (!draftEvidence.text.trim() && !draftEvidence.image)) { setError('Give evidence a title, link at least one claim, and provide text or a screenshot.'); return }
    if (draftEvidence.type === 'screenshot' && !draftEvidence.image) { setError('Attach a JPG/PNG screenshot or choose a text evidence type.'); return }
    if (project.evidence.length >= LIMITS.items && !project.evidence.some(e => e.id === draftEvidence.id)) { setError('Limit: 24 evidence items per review.'); return }
    change(p => upsertEvidence(p, { ...draftEvidence, title: draftEvidence.title.trim() }))
    setDraftEvidence(emptyEvidence()); setEvidenceFormOpen(false); setError('')
  }
  const humanDecision = (kind) => {
    try { const next = decide(project, current.id, kind, kind === 'accepted' ? current.finding.verdict : override, note); change(() => next); setNote(''); setError('') }
    catch (cause) { setError(cause.message) }
  }
  const canSend = isFirebaseConfigured && (mode === 'device' || consent)

  const editEvidence = (item) => { setDraftEvidence({ ...item }); setEvidenceFormOpen(true); setDetailPanel('evidence') }
  const addClaim = () => {
    const id = uid('C')
    change(p => ({ ...p, claims: [...p.claims, { id, text: '', selected: true }] }))
    setActiveClaim(id); setStep('review'); setDetailPanel('evidence'); setNote('')
  }
  const addProposals = () => {
    const chosen = proposed.claims.filter(c => c.selected)
    change(p => ({ ...p, claims: [...p.claims, ...chosen], operations: [...p.operations, { kind: 'extraction', inferenceSource: proposed.inferenceSource, rawInferenceSource: proposed.rawInferenceSource, at: new Date().toISOString() }] }))
    setActiveClaim(chosen[0]?.id); setProposed(null); setStep('review'); setDetailPanel('evidence')
  }
  const copyReport = async () => {
    try { await navigator.clipboard.writeText(reportMarkdown(project)); setStatus('Markdown report copied to clipboard.') }
    catch { setError('Clipboard access was unavailable. Use Export Markdown or select the text in the report preview.') }
  }

  if (!project) return <main className="boot"><h1>ProofPack</h1><p role="status">{storageStatus}</p>{error && <p role="alert">{error}</p>}</main>
  return <div className="app-shell">
    <a href="#main-content" className="skip-link">Skip to workspace</a>
    <header className="topbar">
      <a className="brand" href="#main-content"><span className="brand-mark">P</span><span>ProofPack</span></a>
      <span className="product-label">Codebase & evidence review</span>
      <span className="storage-status">{storageStatus}</span>
    </header>

    <div className="project-bar">
      <label>Saved review<select value={workspace.activeId} disabled={busy} onChange={e => {
        const nextId = e.target.value
        setWorkspace(w => ({ ...w, activeId: nextId })); resetPanels()
        setStep(workspace.projects.find(p => p.id === nextId)?.claims.length ? 'review' : 'source')
      }}>{workspace.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <button disabled={busy} onClick={() => addProject()}>New review</button>
      {productMode === 'claims' && <button className="sample-button" disabled={busy} onClick={() => addProject(true)}>Open demo sample</button>}
    </div>

    <main id="main-content">
      <nav className="product-modes" aria-label="Review type">{[['code','Codebase review'],['claims','Claim & evidence review']].map(([id,title])=><button key={id} disabled={busy} aria-pressed={productMode===id} onClick={()=>{setProductMode(id);setConsent(false);setError('')}}>{title}</button>)}</nav>
      <div className="page-heading"><div><h1>{productMode === 'code' ? 'Find the gaps in your codebase.' : 'Check your claims against the evidence.'}</h1><p>{productMode === 'code' ? 'Import a project, see parameter-wise checklist gaps, and ask AI for file-level explanations and fixes.' : 'Paste a project description, link the proof, and review what you can safely say.'}</p></div></div>
      {productMode === 'claims' && <nav className="steps" aria-label="Review workflow">
        {[['source', 'Project'], ['review', 'Claims & evidence'], ['report', 'Report']].map(([id, title], i) => <button key={id} disabled={busy} aria-current={step === id ? 'step' : undefined} onClick={() => setStep(id)}><span className="step-number">{i + 1}</span>{title}{id === 'review' && project.claims.length > 0 && <span className="step-count">{project.claims.length}</span>}</button>)}
      </nav>}
      {productMode === 'claims' && project.sample && <aside className="sample-notice"><strong>Demo sample: PocketNotes.</strong> These claims and logs are fictional. Run a real AI review to generate findings.</aside>}

      <section className="processing" aria-label="AI processing settings">
        <div className="processing-controls"><label>AI processing<select value={mode} disabled={busy} onChange={e => { setMode(e.target.value); setConsent(false) }}><option value="hybrid">Device preferred, cloud fallback</option><option value="device">Device only</option><option value="cloud">Cloud only</option></select></label>
          <div className="processing-explanation"><p>{mode === 'device' ? 'AI uses the on-device path. If its local model is unavailable, the request fails without cloud fallback. Initial model setup may need internet.' : productMode === 'code' ? 'Selected source chunks and their file paths may be sent to Google cloud AI when you start AI review. Folder import and the checklist stay local. Inspect the selected files first.' : 'Source text or the current claim and its linked evidence, including screenshot pixels, may be sent to Google cloud AI. Unlinked evidence is excluded.'}</p>
          {mode !== 'device' && <label className="check-line"><input type="checkbox" disabled={busy} checked={consent} onChange={e => setConsent(e.target.checked)} />Allow cloud processing for this session</label>}</div>
        </div>
        {!isFirebaseConfigured && <p className="setup">AI connection is not configured. Manual editing, local saving and exports still work. See the repository setup instructions.</p>}
        <div role="status" aria-live="polite" className="operation-status">{busy && <span className="spinner" />}<span>{status}</span>{busy && progress !== null && <span>Model download: {progress}%</span>}</div>
      </section>
      {error && <div role="alert" className="error-message"><div><strong>Unable to complete the action</strong><p>{error}</p></div><button onClick={() => setError('')}>Dismiss</button></div>}

      {productMode === 'code' && <CodeReview key={project.id} project={project} change={change} busy={busy} setBusy={setBusy} setError={setError} setStatus={setStatus} mode={mode} options={options} canSend={canSend} />}
      {productMode === 'claims' && <fieldset disabled={busy} className="editor-fieldset">
      {step === 'source' && <section className="panel source-panel" aria-labelledby="source-title">
        <div className="section-heading"><div><h2 id="source-title">1. Add your project description</h2><p>Use your README, release notes, or hackathon submission text.</p></div><label className="file-button">Import .md or .txt<input type="file" accept=".md,.txt,text/plain,text/markdown" onChange={async e => { const f = e.target.files[0]; if (!f) return; try { const source = await readSource(f); change(p => ({ ...p, source })); setProposed(null); setError('') } catch (cause) { setError(cause.message) } e.target.value = '' }} /></label></div>
        <label>Review name<input value={project.name} maxLength={80} onChange={e => change(p => ({ ...p, name: e.target.value }))} /></label>
        <label>Project description<textarea rows={7} maxLength={LIMITS.source} value={project.source} placeholder={'Example: The app always works offline. Notes survive a page refresh.'} onChange={e => { change(p => ({ ...p, source: e.target.value })); setProposed(null) }} /></label>
        <div className="source-actions"><small>{project.source.length.toLocaleString()} / 6,000 characters · English text</small><div className="button-row"><button onClick={addClaim} disabled={project.claims.length >= LIMITS.claims}>Add a claim manually</button><button className="primary" disabled={!canSend || !project.source.trim()} onClick={extract}>Extract claims with AI</button></div></div>
        {!canSend && isFirebaseConfigured && <p className="action-hint">To use AI, allow cloud processing above or choose Device only.</p>}
        {!project.source && <div className="example-input"><strong>What does ProofPack check?</strong><p>A claim says “always works offline.” A supplied log reports failure without a downloaded model. ProofPack compares the two, suggests more accurate wording, and identifies the next useful test.</p><button className="text-button" onClick={() => addProject(true)}>Try this example with the demo sample</button></div>}
        {proposed && <section className="proposal" aria-labelledby="proposal-title"><h3 id="proposal-title">Choose the claims to keep</h3><p className="muted">{sourceName(proposed.inferenceSource)}. Check each proposal against its source excerpt.</p>
          {!proposed.claims.length && <p className="empty-state">No checkable claims found. Try a more specific description or add a claim manually.</p>}
          {proposed.claims.map((c, i) => <article className="proposal-item" key={c.id}><label className="check-line"><input type="checkbox" checked={c.selected} onChange={e => setProposed(r => ({ ...r, claims: r.claims.map(x => x.id === c.id ? { ...x, selected: e.target.checked } : x) }))} />Keep claim {i + 1}</label><label>Claim wording<input value={c.text} maxLength={LIMITS.claim} onChange={e => setProposed(r => ({ ...r, claims: r.claims.map(x => x.id === c.id ? { ...x, text: e.target.value } : x) }))} /></label>{c.sourceQuote && <blockquote><span>Source excerpt</span>{c.sourceQuote}</blockquote>}</article>)}
          <div className="source-actions"><small>{proposed.claims.filter(c => c.selected).length} selected · {LIMITS.claims - project.claims.length} spaces left</small><div className="button-row"><button onClick={() => setProposed(null)}>Discard</button><button className="primary" disabled={!proposed.claims.some(c => c.selected) || project.claims.length + proposed.claims.filter(c => c.selected).length > LIMITS.claims || proposed.claims.some(c => c.selected && !c.text.trim())} onClick={addProposals}>Add selected claims</button></div></div>
        </section>}
        {project.claims.length > 0 && <div className="step-footer"><button onClick={() => setStep('review')}>Continue to claims & evidence</button></div>}
      </section>}

      {step === 'review' && <section aria-labelledby="review-title">
        <div className="section-heading step-heading"><div><h2 id="review-title">2. Compare claims with supplied evidence</h2><p>Choose a claim, add what supports it, then ask AI to review it.</p></div><button onClick={() => setStep('report')}>View report</button></div>
        <div className="review-layout">
          <aside className="claims-panel panel" aria-label="Claim list"><div className="claims-heading"><h3>Claims</h3><span className="muted">{project.claims.length} / {LIMITS.claims}</span></div>
            {!project.claims.length && <p className="empty-state">No claims yet. Extract them from your project or add one below.</p>}
            {project.claims.map(c => <article className={`claim-row ${current?.id === c.id ? 'active' : ''}`} key={c.id}>
              <label className="claim-selection"><input type="checkbox" checked={c.selected} onChange={e => change(p => updateClaim(p, c.id, { selected: e.target.checked }))} aria-label={`Select ${c.id} for batch review`} /></label>
              <button className="claim-open" aria-pressed={current?.id === c.id} onClick={() => { setActiveClaim(c.id); setNote(''); setOverride('needs_evidence'); setEvidenceFormOpen(false) }}><span className="claim-id">{c.id}</span><span className="claim-title">{c.text || 'Untitled claim'}</span><span className={`verdict ${c.decision?.verdict || c.finding?.verdict || ''}`}>{c.decision ? 'Human: ' : c.finding ? 'AI: ' : ''}{label(c.decision?.verdict || c.finding?.verdict || 'Not reviewed')}</span></button>
            </article>)}
            <button className="wide" disabled={project.claims.length >= LIMITS.claims} onClick={addClaim}>+ Add claim</button>
            {project.claims.length > 1 && <div className="batch-actions"><button className="wide" disabled={!canSend || !selected.length || selected.some(c => !c.text.trim())} onClick={() => review()}>Review selected ({selected.length})</button><small>Checkboxes select claims for a batch review.</small></div>}
          </aside>
          {!current ? <div className="panel empty-state"><h3>Start with one specific claim.</h3><p>For example: “Notes are saved locally after refresh.”</p><button onClick={addClaim}>Add your first claim</button></div> : <div className="claim-detail panel">
            <div className="claim-detail-header"><span className="claim-id">{current.id}</span><button className="text-button danger" onClick={() => { change(p => removeClaim(p, current.id)); setNote(''); setEvidenceFormOpen(false) }}>Remove claim</button></div>
            <label>Claim to check<textarea rows={2} value={current.text} maxLength={LIMITS.claim} placeholder="Write one specific, checkable claim." onChange={e => change(p => updateClaim(p, current.id, { text: e.target.value }))} /></label>
            {current.sourceQuote && <details className="source-quote"><summary>View original source excerpt</summary><blockquote>{current.sourceQuote}</blockquote></details>}
            <div className="claim-review-action"><small>Only this claim and its {linked.length} linked evidence item{linked.length === 1 ? '' : 's'} will be reviewed.</small><button className="primary" disabled={!canSend || !current.text.trim()} onClick={() => review([current])}>{current.finding ? 'Review this claim again' : 'Review this claim'}</button></div>
            {!canSend && isFirebaseConfigured && <p className="action-hint">Allow cloud processing above or choose Device only to run a review.</p>}
            <div className="detail-switch" role="group" aria-label="Claim detail view"><button aria-pressed={detailPanel === 'evidence'} onClick={() => setDetailPanel('evidence')}>Evidence ({linked.length})</button><button aria-pressed={detailPanel === 'findings'} onClick={() => setDetailPanel('findings')}>AI finding{current.finding ? ' · ready' : ''}</button></div>

            {detailPanel === 'evidence' && <section aria-label="Linked evidence">
              <div className="section-heading evidence-heading"><h3>Evidence for this claim</h3><button disabled={project.evidence.length >= LIMITS.items} onClick={() => { setDraftEvidence({ ...emptyEvidence(), claimIds: [current.id] }); setEvidenceFormOpen(true) }}>+ Add evidence</button></div>
              {!linked.length && <div className="empty-state"><p>No evidence linked yet. Add a test log, code excerpt, note or screenshot.</p><small>You can still review this claim; AI should identify what evidence is missing.</small></div>}
              {linked.map(e => <article className="evidence-item" key={e.id}><div className="evidence-meta"><span className="claim-id">{e.id}</span><span>{e.type.replace('_', ' ')}</span></div><h4>{e.title}</h4>{e.text && <p>{e.text}</p>}{e.image && <img className="evidence-preview" src={`data:${e.image.mimeType};base64,${e.image.data}`} alt={`Supplied screenshot: ${e.title}`} />}<div className="button-row"><button onClick={() => editEvidence(e)}>Edit</button><button className="text-button danger" onClick={() => change(p => removeEvidence(p, e.id))}>Remove</button></div></article>)}
              {evidenceFormOpen && <form onSubmit={saveEvidence} className="evidence-form"><h3>{project.evidence.some(e => e.id === draftEvidence.id) ? 'Edit evidence' : 'Add evidence'}</h3><label>Title<input value={draftEvidence.title} maxLength={100} onChange={e => setDraftEvidence(d => ({ ...d, title: e.target.value }))} placeholder="e.g. Chrome offline test, Nov 29" required /></label><label>Type<select value={draftEvidence.type} onChange={e => setDraftEvidence(d => ({ ...d, type: e.target.value, image: null }))}><option value="test_log">Test log</option><option value="code">Code excerpt</option><option value="note">Note</option><option value="screenshot">Screenshot</option></select></label><label>Evidence text<textarea rows={4} maxLength={LIMITS.evidence} value={draftEvidence.text} onChange={e => setDraftEvidence(d => ({ ...d, text: e.target.value }))} placeholder="Include the environment, what you did, and what happened. Do not paste secrets." /></label><small>{draftEvidence.text.length} / {LIMITS.evidence} characters</small>
                {draftEvidence.type === 'screenshot' && <label>JPG or PNG, up to 2 MB<input type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" onChange={async e => { const f = e.target.files[0]; if (!f) return; try { const image = await readScreenshot(f); setDraftEvidence(d => ({ ...d, image })); setError('') } catch (cause) { setError(cause.message) } e.target.value = '' }} />{draftEvidence.image && <><img className="evidence-preview" alt="Screenshot attachment preview" src={`data:${draftEvidence.image.mimeType};base64,${draftEvidence.image.data}`} /><small>Resized to {draftEvidence.image.width} × {draftEvidence.image.height}. The original stays on your computer.</small></>}</label>}
                <fieldset className="link-choices"><legend>Linked claims</legend>{project.claims.map(c => <label className="check-line" key={c.id}><input type="checkbox" checked={draftEvidence.claimIds.includes(c.id)} onChange={e => setDraftEvidence(d => ({ ...d, claimIds: e.target.checked ? [...d.claimIds, c.id] : d.claimIds.filter(id => id !== c.id) }))} />{c.text || 'Untitled claim'}</label>)}</fieldset><div className="button-row"><button className="primary" type="submit">Save evidence</button><button type="button" onClick={() => { setDraftEvidence(emptyEvidence()); setEvidenceFormOpen(false) }}>Cancel</button></div>
              </form>}
              {project.evidence.some(e => !e.claimIds.length) && <details className="unlinked-evidence"><summary>Unlinked evidence ({project.evidence.filter(e => !e.claimIds.length).length})</summary>{project.evidence.filter(e => !e.claimIds.length).map(e => <button key={e.id} onClick={() => editEvidence(e)}>{e.title}</button>)}</details>}
            </section>}

            {detailPanel === 'findings' && <section className="findings" aria-label="AI finding and human review">
              {!current.finding ? <div className="empty-state"><h3>{busy ? 'Reviewing the supplied evidence…' : 'No AI finding yet'}</h3><p>{busy ? 'The result will appear here after validation.' : 'Add evidence, then click Review this claim. Findings are generated by a real AI request.'}</p></div> : <>
                <div className="finding-heading"><span className={`verdict ${current.finding.verdict}`}>AI suggestion: {label(current.finding.verdict)}</span><span className="inference-source">{sourceName(current.finding.inferenceSource)}</span></div>
                <dl>{[['Why', 'reason'], ['Suggested wording', 'suggestedWording'], ['Next test', 'nextTest'], ['Missing evidence', 'missingEvidence'], ['Limits of this review', 'limitations']].map(([title, key]) => <div className={key === 'suggestedWording' ? 'wording' : ''} key={key}><dt>{title}</dt><dd>{current.finding[key]}</dd></div>)}</dl>
                <div className="citation-row">Evidence used: {current.finding.evidenceIds.length ? current.finding.evidenceIds.map(id => <button key={id} onClick={() => editEvidence(project.evidence.find(e => e.id === id))}>{id}</button>) : 'None supplied or referenced'}</div>
                {current.decision && <div className="human-decision"><strong>Human {current.decision.kind}: {label(current.decision.verdict)}</strong><p>{current.decision.note}</p></div>}
                <div className="human-review"><h3>Your decision</h3><p className="muted">AI suggests. You decide what the evidence supports.</p><label>Reviewer note<textarea rows={2} maxLength={1200} value={note} onChange={e => setNote(e.target.value)} placeholder="Explain why you accept or change this finding." /></label><div className="decision-actions"><button disabled={!note.trim()} onClick={() => humanDecision('accepted')}>Accept AI suggestion</button><label>Change verdict<select value={override} onChange={e => setOverride(e.target.value)}>{VERDICTS.map(v => <option key={v} value={v}>{label(v)}</option>)}</select></label><button disabled={!note.trim()} onClick={() => humanDecision('overridden')}>Save override</button></div><small>A note is required. Editing the claim or its evidence clears the old finding and human decision.</small></div>
              </>}
            </section>}
          </div>}
        </div>
      </section>}

      {step === 'report' && <section className="panel report-panel" aria-labelledby="report-title"><div className="section-heading"><div><h2 id="report-title">3. Review and export</h2><p>{project.name}</p></div><button onClick={() => setStep('review')}>Back to claims</button></div>
        <p className="report-coverage">{reviewed} of {project.claims.length} claims have AI findings. {counts.human} have a human decision.</p>
        <div className="summary-counts">{VERDICTS.map(v => <div key={v}><strong>{counts[v]}</strong><span>{label(v)}</span></div>)}<div><strong>{project.claims.length - reviewed}</strong><span>Not reviewed</span></div></div>
        <p className="muted">Counts use human verdicts where provided. They describe this review, not a validated readiness score.</p>
        {!project.claims.length ? <p className="empty-state">Add and review claims to build your report.</p> : <div className="report-table-wrap"><table><caption className="visually-hidden">Claim review summary</caption><thead><tr><th>Claim</th><th>Finding</th><th>Human review</th><th>Evidence</th></tr></thead><tbody>{project.claims.map(c => <tr key={c.id}><td><button className="table-claim" onClick={() => { setActiveClaim(c.id); setStep('review'); setDetailPanel(c.finding ? 'findings' : 'evidence'); setNote('') }}>{c.text || 'Untitled claim'}</button></td><td><span className={`verdict ${c.finding?.verdict || ''}`}>{label(c.finding?.verdict || 'Not reviewed')}</span></td><td>{c.decision ? `${c.decision.kind}: ${label(c.decision.verdict)}` : 'Pending'}</td><td>{project.evidence.filter(e => e.claimIds.includes(c.id)).map(e => e.id).join(', ') || 'None'}</td></tr>)}</tbody></table></div>}
        <div className="export-actions"><button className="primary" onClick={() => download(reportMarkdown(project), 'proofpack-report.md', 'text/markdown')}>Export Markdown</button><button onClick={() => download(JSON.stringify({ format: 'proofpack-review-v1', project }, null, 2), 'proofpack-report.json', 'application/json')}>Export JSON</button><button onClick={copyReport}>Copy Markdown</button></div>
        <details className="report-preview"><summary>Preview Markdown report</summary><pre>{reportMarkdown(project)}</pre></details>
        <p className="report-note">Exports include claim IDs, evidence, AI findings, actual reported processing sources and human notes. JSON includes compressed screenshots.</p>
      </section>}
      </fieldset>}
      <p className="scope-note">ProofPack reviews imported source and supplied evidence. It does not execute code or tests, measure runtime performance, authenticate screenshots or certify software. Imported scope and actual AI coverage are shown.</p>
    </main>
    <footer><span>ProofPack · Make every claim earn its place.</span><a href="https://github.com/devlopingandroid/proofpack" target="_blank" rel="noreferrer">Code & setup</a></footer>
  </div>
}
