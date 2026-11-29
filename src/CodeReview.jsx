import { useEffect, useRef, useState } from 'react'
import { CODE_LIMITS, codebaseReport, codeChunks, codeLines, demoCodebase, importCodebase, isCodeFile, repositoryChecklist } from './codebase'
import { prepareCodeReview } from './firebase'
import { runPreparedBatch } from './review-batch'
import { friendlyError } from './ai-errors'
import { download } from './files'
import './CodeReview.css'

const actualSource = value => value === 'ON_DEVICE' ? 'Actually processed on device' : value === 'IN_CLOUD' ? 'Actually processed in cloud' : 'Source not reported by SDK'

export default function CodeReview({ project, change, busy, setBusy, setError, setStatus, mode, options, canSend }) {
  const [view,setView] = useState('overview')
  const [fileId,setFileId] = useState(null)
  const [lineFocus,setLineFocus] = useState(null)
  const [notes,setNotes] = useState({})
  const [category,setCategory] = useState('all')
  const sourceRef = useRef(null)
  const data = project.codebase
  const save = fn => change(p => ({ ...p, codebase:typeof fn === 'function' ? fn(p.codebase) : fn }))
  const sources = data?.files.filter(isCodeFile) || []
  const selectedIds = data?.selectedFileIds ?? sources.filter(f=>codeChunks(f).length > 0).slice(0,3).map(f=>f.id)
  const selectedChunks = sources.filter(f=>selectedIds.includes(f.id)).flatMap(codeChunks)
  const rubric = data && repositoryChecklist(data)
  const results = Object.values(data?.results || {})
  const reviewedFiles = new Set(results.map(r=>r.fileId)).size
  const totalChunks = sources.flatMap(codeChunks).length
  const currentFile = data?.files.find(f=>f.id === fileId) || sources[0] || data?.files[0]
  const allFindings = results.flatMap(r=>r.findings.map(f=>({ ...f,result:r })))
  const visibleFindings = category === 'all' ? allFindings : allFindings.filter(f=>f.category===category)
  useEffect(()=>{
    const highlighted = sourceRef.current?.querySelector('.focused')
    if(highlighted) sourceRef.current.scrollTop = highlighted.offsetTop - sourceRef.current.offsetTop - 40
  },[fileId,lineFocus,view])
  const selectFile = (id,line=null) => { setFileId(id);setLineFocus(line);setView('ai') }
  const handleImport = async event => {
    const input=event.target, files=Array.from(input.files || [])
    input.value=''
    if(!files.length) return
    setBusy(true);setError('');setStatus('Reading supported files locally. No AI request is being sent…')
    try {
      const imported=await importCodebase(files)
      change(p=>({ ...p, name:p.name==='Untitled review' ? imported.name : p.name, codebase:imported }))
      setFileId(null);setLineFocus(null);setNotes({});setView('overview')
      setStatus(`Imported ${imported.files.length} files locally; skipped ${imported.skipped.length}. Checklist computed without running the code.`)
    } catch(error) { setError(error.message);setStatus('Import failed. The previous review was kept.') }
    finally { setBusy(false) }
  }
  const runReview = async () => {
    if(!selectedChunks.length || selectedChunks.length > CODE_LIMITS.batch) return
    setBusy(true);setError('');setView('ai')
    const ids=new Set(selectedChunks.map(c=>c.id))
    save(d=>({ ...d,results:Object.fromEntries(Object.entries(d.results || {}).filter(([id])=>!ids.has(id))) }))
    setStatus(`Preparing ${selectedChunks.length} source chunks for AI review…`)
    try {
      const outcomes = await runPreparedBatch(selectedChunks,chunk => prepareCodeReview(chunk,data.files.find(f=>f.id===chunk.fileId),mode,options),result => save(d=>({ ...d,results:{ ...d.results,[result.chunkId]:result } })))
      const failed=outcomes.filter(r=>r.status==='rejected')
      if(failed.length) setError(failed.map(r=>`${r.id}: ${friendlyError(r.reason)}`).join('\n'))
      setStatus(`${outcomes.length-failed.length} of ${outcomes.length} source chunks reviewed. AI findings need human review; no code or tests were executed.`)
    } catch(error) { setError(friendlyError(error));setStatus('Code review stopped. Completed chunks remain saved.') }
    finally { setBusy(false) }
  }
  const decide = (finding,status) => {
    const note=notes[finding.id]?.trim()
    if(!note) return
    save(d=>({ ...d,results:{ ...d.results,[finding.result.chunkId]:{ ...d.results[finding.result.chunkId],findings:d.results[finding.result.chunkId].findings.map(f=>f.id===finding.id ? { ...f,decision:{status,note,at:new Date().toISOString()} } : f) } } }))
    setNotes(n=>({ ...n,[finding.id]:'' }))
  }

  return <fieldset disabled={busy} className="editor-fieldset code-review">
    <section className="panel code-import">
      <div className="section-heading"><div><h2>Import your codebase</h2><p>Choose a project folder. Files are read and checked locally; AI runs only when you ask.</p></div><button onClick={()=>{ save(demoCodebase());setFileId(null);setNotes({});setView('overview');setStatus('Fictional code demo loaded. Checklist is local; no AI findings are pre-filled.') }}>Try code demo</button></div>
      <div className="button-row"><label className="file-button">Choose project folder<input type="file" multiple webkitdirectory="" onChange={handleImport} /></label><label className="file-button">Choose source files<input type="file" multiple accept=".js,.jsx,.ts,.tsx,.mjs,.cjs,.py,.java,.go,.rs,.c,.cpp,.h,.cs,.php,.rb,.swift,.kt,.html,.css,.scss,.json,.md,.txt,.toml,.yaml,.yml,.gitignore" onChange={handleImport} /></label><small>Up to 160 readable files / 2 MB. Folder import recommended; ZIP is not supported.</small></div>
      <p className="report-note">Dependency/build folders, environment credentials and detected credential-like content are excluded. Detection is heuristic: inspect the file list before cloud-enabled review. Imported files are saved in this browser, not uploaded to a repository or storage server.</p>
    </section>
    {!data ? <section className="panel code-empty"><h2>See what needs attention, and why.</h2><ol><li><strong>Import.</strong> Include source, README, test files and configuration.</li><li><strong>Check.</strong> Get a transparent checklist across documentation, testing, maintainability, risk patterns and delivery.</li><li><strong>Review.</strong> Ask AI about selected source chunks. Every issue needs a matching file/line excerpt, reason, fix and next test.</li></ol><p className="muted">Runtime correctness, test coverage, performance and dependency vulnerabilities are not measured by this browser review.</p></section> : <>
      {data.sample && <aside className="sample-notice"><strong>Fictional code demo.</strong> Intentionally flawed source. The checklist is calculated from these files; AI findings require a real request.</aside>}
      <div className="code-scope"><strong>{data.name}</strong><span>{data.files.length} imported · {data.skipped.length} skipped · {(data.bytes/1024).toFixed(1)} KB</span>{data.partial && <span className="verdict needs_evidence">Partial import</span>}</div>
      <nav className="code-tabs" aria-label="Code review sections">{[['overview','Checklist'],['ai','AI review'],['report','Report']].map(([id,title])=><button key={id} aria-current={view===id?'page':undefined} onClick={()=>setView(id)}>{title}{id==='ai' && allFindings.length ? ` (${allFindings.length})` : ''}</button>)}</nav>

      {view==='overview' && <>
        <section className="panel code-score"><div className="score-number"><strong>{rubric.score ?? '—'}<span>/100</span></strong><span>Repository checklist</span></div><div><h2>A checklist score, with its limits visible.</h2><p>{rubric.passed} passed / {rubric.assessed} assessed checks × 100, rounded. {rubric.total-rubric.assessed} checks could not be assessed.</p><p className="muted">A heuristic on imported files, not a validated overall quality or readiness rating. AI issues do not silently change this score. Correctness and performance: <strong>not measured</strong>.</p></div></section>
        <div className="parameter-grid">{rubric.categories.map(c=><a href={`#parameter-${c.name.replaceAll(' ','-')}`} className="parameter-card" key={c.name}><span>{c.name}</span><strong>{c.score===null?'Not assessed':`${c.score}/100`}</strong><small>{c.assessed}/{c.total} checks assessed</small></a>)}</div>
        <section className="panel"><h2>Where are the gaps?</h2>{rubric.categories.map(c=><section className="parameter-detail" id={`parameter-${c.name.replaceAll(' ','-')}`} key={c.name}><h3>{c.name}</h3>{c.checks.map(check=><article className="check-result" key={check.id}><div><strong>{check.title}</strong><span className={`verdict ${check.state==='pass'?'supported':check.state==='gap'?'contradicted':'needs_evidence'}`}>{check.state==='pass'?'Pass':check.state==='gap'?'Gap':'Not assessed'}</span></div><p>{check.why}</p>{check.state!=='pass' && <p><strong>Next action:</strong> {check.fix}</p>}{Boolean(check.refs.length) && <div className="check-refs">{check.refs.map((r,i)=><button className="text-button" key={i} onClick={()=>selectFile(r.fileId,r.line)}>{r.path}:{r.line}</button>)}</div>}</article>)}</section>)}</section>
      </>}

      {view==='ai' && <>
        <section className="panel"><div className="section-heading"><div><h2>Review selected source with AI</h2><p>Only selected chunks are sent. Large files are split into bounded chunks; cross-file runtime behavior is not verified.</p></div></div>
          <div className="ai-coverage"><span>{results.length}/{totalChunks} eligible chunks reviewed</span><span>{reviewedFiles}/{sources.length} source files touched by AI</span><span>{allFindings.length} AI suggestions · {allFindings.filter(f=>f.decision).length} human decisions</span></div>
          <div className="file-workspace"><div className="file-picker"><div className="button-row"><button onClick={()=>save(d=>({ ...d,selectedFileIds:sources.filter(f=>codeChunks(f).length).map(f=>f.id) }))}>Select all</button><button onClick={()=>save(d=>({ ...d,selectedFileIds:[] }))}>Clear</button></div>
            {data.files.map(file=><div className={`file-row ${currentFile?.id===file.id?'active':''}`} key={file.id}>{isCodeFile(file) && codeChunks(file).length ? <input type="checkbox" aria-label={`Send ${file.path} to AI review`} checked={selectedIds.includes(file.id)} onChange={e=>save(d=>({ ...d,selectedFileIds:e.target.checked?[...selectedIds,file.id]:selectedIds.filter(id=>id!==file.id) }))} /> : <span className="file-placeholder" />}<button className="file-name" onClick={()=>{setFileId(file.id);setLineFocus(null)}}>{file.path}<small>{file.metadataOnly?'Metadata only':isCodeFile(file)?`${codeChunks(file).length} AI chunks · ${codeLines(file.text).length} lines`:'Context for local checklist'}</small></button></div>)}
          </div><div className="code-source"><div><strong>{currentFile?.path}</strong><span>{lineFocus?`Citation at line ${lineFocus}`:'Imported source · read only'}</span></div><pre ref={sourceRef} tabIndex={0} aria-label={`Source of ${currentFile?.path}`}>{currentFile?.metadataOnly?'Lockfile content was not loaded; only its presence was recorded.':codeLines(currentFile?.text || '').map((line,i)=><span className={lineFocus===i+1?'source-line focused':'source-line'} key={i}><span className="line-number">{i+1}</span>{line || ' '}</span>)}</pre></div></div>
          <div className="source-actions"><small>{selectedIds.length} files selected · {selectedChunks.length} chunks · maximum {CODE_LIMITS.batch} chunks per batch</small><button className="primary" disabled={!canSend || !selectedChunks.length || selectedChunks.length>CODE_LIMITS.batch} onClick={runReview}>Review selected source</button></div>
          {selectedChunks.length>CODE_LIMITS.batch && <p className="action-hint">Select fewer files for this batch. Completed results remain saved while you review the next batch.</p>}
          {!canSend && <p className="action-hint">Choose Device only, or allow cloud processing above, before sending selected code.</p>}
          <p className="report-note">Replacing the import clears all old AI results and reviewer decisions. Re-reviewing a chunk replaces that chunk's findings and decisions. Zero findings does not mean the file is correct or secure.</p>
        </section>
        <section className="panel ai-findings"><div className="section-heading"><div><h2>AI findings</h2><p>Suggestions grounded in exact source excerpts. Review each before acting.</p></div><label>Parameter<select value={category} onChange={e=>setCategory(e.target.value)}><option value="all">All parameters</option>{['reliability','security','maintainability','performance','tests'].map(c=><option value={c} key={c}>{c}</option>)}</select></label></div>
          {!results.length && <p className="empty-state">No AI review has run. Choose source files above, then start a review.</p>}
          {results.length>0 && !visibleFindings.length && <p className="empty-state">No suggestions in this view. This does not establish that the code is issue-free.</p>}
          {visibleFindings.map(f=><article className="code-finding" key={f.id}><div className="finding-heading"><span className={`severity severity-${f.severity}`}>{f.severity} · {f.category}</span><span className="inference-source">{actualSource(f.result.inferenceSource)}</span></div><h3>{f.title}</h3><button className="text-button" onClick={()=>selectFile(f.result.fileId,f.lineStart)}>{f.result.path}:{f.lineStart}–{f.lineEnd}</button><pre>{f.excerpt}</pre><dl><div><dt>Why it matters</dt><dd>{f.reason}</dd></div><div><dt>Suggested fix</dt><dd>{f.fix}</dd></div><div><dt>Next test — not executed</dt><dd>{f.nextTest}</dd></div></dl>{f.decision && <div className="human-decision"><strong>Reviewer marked: {f.decision.status}</strong><p>{f.decision.note}</p></div>}<label>Reviewer note<textarea rows={2} maxLength={1000} value={notes[f.id] || ''} onChange={e=>setNotes(n=>({ ...n,[f.id]:e.target.value }))} placeholder="Record why this issue is actionable or a false positive." /></label><div className="button-row"><button disabled={!notes[f.id]?.trim()} onClick={()=>decide(f,'actionable')}>Mark actionable</button><button disabled={!notes[f.id]?.trim()} onClick={()=>decide(f,'dismissed')}>Dismiss with note</button></div></article>)}
          {Boolean(results.length) && <details className="result-summaries"><summary>Review scope and summaries ({results.length} chunks)</summary>{results.map(r=><div key={r.chunkId}><strong>{r.path}:{r.startLine}–{r.endLine}</strong><p>{r.summary}</p><small>{actualSource(r.inferenceSource)}</small></div>)}</details>}
        </section>
      </>}

      {view==='report' && <section className="panel"><h2>Codebase review report</h2><p>Includes the rubric formula, parameter gaps, cited AI findings, actual processing sources, human notes and skipped-file inventory.</p><div className="export-actions"><button className="primary" onClick={()=>download(codebaseReport(data),'proofpack-code-review.md','text/markdown')}>Export Markdown</button><button onClick={()=>download(JSON.stringify({format:'proofpack-code-review-v1',rubric,codebase:data},null,2),'proofpack-code-review.json','application/json')}>Export JSON backup</button></div><p className="report-note">The JSON backup includes imported source code. Store it appropriately.</p><details className="report-preview"><summary>Preview report</summary><pre>{codebaseReport(data)}</pre></details></section>}
      <details className="skipped-files panel"><summary>Import scope and skipped files ({data.skipped.length})</summary><p className="muted">No dependency installation, code execution, vulnerability database lookup, test execution or AI-authorship detection was performed.</p>{data.skipped.length ? <ul>{data.skipped.map((f,i)=><li key={i}><strong>{f.path}</strong> — {f.reason}</li>)}</ul>:<p>No files were skipped from the supplied selection. This does not prove the selection is the entire repository.</p>}</details>
    </>}
  </fieldset>
}
