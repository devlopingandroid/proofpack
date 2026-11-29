import { useEffect, useMemo, useRef, useState } from 'react'
import { CODE_LIMITS, codebaseReport, codeChunks, codeLines, demoCodebase, importCodebase, isCodeFile, nextCodeBatch, repositoryChecklist } from './codebase'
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
  const [fileFilter,setFileFilter] = useState('')
  const [filePage,setFilePage] = useState(0)
  const [sourcePage,setSourcePage] = useState(0)
  const [findingPage,setFindingPage] = useState(0)
  const sourceRef = useRef(null)
  const data = project.codebase
  const importedFiles = data?.files
  const importPartial = data?.partial
  const save = fn => change(p => ({ ...p, codebase:typeof fn === 'function' ? fn(p.codebase) : fn }))
  const sources = useMemo(()=>data?.files.filter(isCodeFile) || [],[data?.files])
  const chunksByFile = useMemo(()=>new Map(sources.map(f=>[f.id,codeChunks(f)])),[sources])
  const selectedIds = data?.selectedFileIds ?? sources.filter(f=>chunksByFile.get(f.id).length > 0).slice(0,3).map(f=>f.id)
  const selectedChunks = useMemo(()=>{
    const selected = new Set(selectedIds)
    return sources.filter(f=>selected.has(f.id)).flatMap(f=>chunksByFile.get(f.id))
  },[sources,chunksByFile,selectedIds])
  const batch = nextCodeBatch(selectedChunks,data?.results)
  const rubric = useMemo(()=>importedFiles ? repositoryChecklist({ files:importedFiles,partial:importPartial }) : null,[importedFiles,importPartial])
  const results = useMemo(()=>Object.values(data?.results || {}),[data?.results])
  const reviewedFiles = new Set(results.map(r=>r.fileId)).size
  const totalChunks = useMemo(()=>Array.from(chunksByFile.values()).reduce((n,items)=>n+items.length,0),[chunksByFile])
  const currentFile = data?.files.find(f=>f.id === fileId) || sources[0] || data?.files[0]
  const currentLines = useMemo(()=>codeLines(currentFile?.text || ''),[currentFile])
  const filteredFiles = useMemo(()=>data?.files.filter(f=>f.path.toLowerCase().includes(fileFilter.toLowerCase())) || [],[data?.files,fileFilter])
  const filePages = Math.max(1,Math.ceil(filteredFiles.length/100))
  const activeFilePage = Math.min(filePage,filePages-1)
  const visibleFiles = filteredFiles.slice(activeFilePage*100,(activeFilePage+1)*100)
  const sourcePages = Math.max(1,Math.ceil(currentLines.length/500))
  const activeSourcePage = Math.min(sourcePage,sourcePages-1)
  const sourceStart = activeSourcePage*500
  const allFindings = useMemo(()=>results.flatMap(r=>r.findings.map(f=>({ ...f,result:r }))),[results])
  const filteredFindings = category === 'all' ? allFindings : allFindings.filter(f=>f.category===category)
  const findingPages = Math.max(1,Math.ceil(filteredFindings.length/20))
  const activeFindingPage = Math.min(findingPage,findingPages-1)
  const visibleFindings = filteredFindings.slice(activeFindingPage*20,(activeFindingPage+1)*20)
  useEffect(()=>{
    const highlighted = sourceRef.current?.querySelector('.focused')
    if(highlighted) sourceRef.current.scrollTop = highlighted.offsetTop - sourceRef.current.offsetTop - 40
  },[fileId,lineFocus,view,sourcePage])
  const selectFile = (id,line=null) => { setFileId(id);setLineFocus(line);setSourcePage(line ? Math.floor((line-1)/500) : 0);setView('ai') }
  const handleImport = async event => {
    const input=event.target, files=Array.from(input.files || [])
    input.value=''
    if(!files.length) return
    setBusy(true);setError('');setStatus('Reading supported files locally. No AI request is being sent…')
    try {
      const imported=await importCodebase(files, p=>setStatus(`Reading files locally: ${p.processed.toLocaleString()}/${p.total.toLocaleString()} entries checked · ${p.imported.toLocaleString()} imported · ${(p.bytes/1024/1024).toFixed(1)} MB`))
      change(p=>({ ...p, name:p.name==='Untitled review' ? imported.name : p.name, codebase:imported }))
      setFileId(null);setLineFocus(null);setFileFilter('');setFilePage(0);setSourcePage(0);setNotes({});setView('overview')
      setStatus(`Imported ${imported.files.length} files locally; skipped ${imported.skipped.length}. Checklist computed without running the code.`)
    } catch(error) { setError(error.message);setStatus('Import failed. The previous review was kept.') }
    finally { setBusy(false) }
  }
  const runReview = async () => {
    if(!batch.chunks.length) return
    setBusy(true);setError('');setView('ai')
    const ids=new Set(batch.chunks.map(c=>c.id))
    save(d=>({ ...d,results:Object.fromEntries(Object.entries(d.results || {}).filter(([id])=>!ids.has(id))) }))
    setStatus(`Preparing ${batch.chunks.length} source chunks for AI review; ${Math.max(0,batch.pending-batch.chunks.length)} pending after this batch…`)
    try {
      const outcomes = await runPreparedBatch(batch.chunks,chunk => prepareCodeReview(chunk,data.files.find(f=>f.id===chunk.fileId),mode,options),result => save(d=>({ ...d,results:{ ...d.results,[result.chunkId]:result } })))
      const failed=outcomes.filter(r=>r.status==='rejected')
      if(failed.length) setError(failed.map(r=>`${r.id}: ${friendlyError(r.reason)}`).join('\n'))
      setStatus(`${outcomes.length-failed.length} of ${outcomes.length} source chunks reviewed in this batch. ${Math.max(0,batch.pending-(outcomes.length-failed.length))} selected chunks pending. No code or tests were executed.`)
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
      <div className="section-heading"><div><h2>Import your codebase</h2><p>Choose a project folder. Files are read and checked locally; AI runs only when you ask.</p></div><button onClick={()=>{ save(demoCodebase());setFileId(null);setLineFocus(null);setSourcePage(0);setFilePage(0);setFileFilter('');setFindingPage(0);setNotes({});setView('overview');setStatus('Fictional code demo loaded. Checklist is local; no AI findings are pre-filled.') }}>Try code demo</button></div>
      <div className="button-row"><label className="file-button">Choose project folder<input type="file" multiple webkitdirectory="" onChange={handleImport} /></label><label className="file-button">Choose source files<input type="file" multiple accept=".js,.jsx,.ts,.tsx,.mjs,.cjs,.py,.java,.go,.rs,.c,.cpp,.h,.cs,.php,.rb,.swift,.kt,.html,.css,.scss,.json,.md,.txt,.toml,.yaml,.yml,.gitignore" onChange={handleImport} /></label><small>Up to {CODE_LIMITS.files.toLocaleString()} readable files / {CODE_LIMITS.bytes/1024/1024} MB total / {CODE_LIMITS.fileBytes/1024/1024} MB per file. Folder import recommended; ZIP is not supported.</small></div>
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
          <div className="file-workspace"><div className="file-picker"><div className="file-tools"><label>Filter file paths<input value={fileFilter} onChange={e=>{setFileFilter(e.target.value);setFilePage(0)}} placeholder="e.g. src/ or .test." /></label><div className="button-row"><button onClick={()=>save(d=>({ ...d,selectedFileIds:sources.filter(f=>chunksByFile.get(f.id).length).map(f=>f.id) }))}>Select all source</button><button onClick={()=>save(d=>({ ...d,selectedFileIds:[] }))}>Clear</button></div></div>
            {visibleFiles.map(file=><div className={`file-row ${currentFile?.id===file.id?'active':''}`} key={file.id}>{isCodeFile(file) && chunksByFile.get(file.id)?.length ? <input type="checkbox" aria-label={`Send ${file.path} to AI review`} checked={selectedIds.includes(file.id)} onChange={e=>save(d=>({ ...d,selectedFileIds:e.target.checked?[...selectedIds,file.id]:selectedIds.filter(id=>id!==file.id) }))} /> : <span className="file-placeholder" />}<button className="file-name" onClick={()=>{setFileId(file.id);setLineFocus(null);setSourcePage(0)}}>{file.path}<small>{file.metadataOnly?'Metadata only':isCodeFile(file)?`${chunksByFile.get(file.id).length} AI chunks`:'Context for local checklist'}</small></button></div>)}
            {!filteredFiles.length && <p className="muted file-no-match">No matching file paths.</p>}
            <div className="list-pagination"><button disabled={activeFilePage===0} onClick={()=>setFilePage(activeFilePage-1)}>Previous</button><span>{activeFilePage+1}/{filePages} · {filteredFiles.length} files</span><button disabled={activeFilePage+1>=filePages} onClick={()=>setFilePage(activeFilePage+1)}>Next</button></div>
          </div><div className="code-source"><div><strong>{currentFile?.path}</strong><span>{lineFocus?`Citation at line ${lineFocus}`:'Imported source · read only'}</span></div><pre ref={sourceRef} tabIndex={0} aria-label={`Source of ${currentFile?.path}`}>{currentFile?.metadataOnly?'Lockfile content was not loaded; only its presence was recorded.':currentLines.slice(sourceStart,sourceStart+500).map((line,i)=><span className={lineFocus===sourceStart+i+1?'source-line focused':'source-line'} key={sourceStart+i}><span className="line-number">{sourceStart+i+1}</span>{line || ' '}</span>)}</pre>{!currentFile?.metadataOnly && <div className="list-pagination"><button disabled={activeSourcePage===0} onClick={()=>{setSourcePage(activeSourcePage-1);setLineFocus(null)}}>Previous lines</button><span>Lines {sourceStart+1}–{Math.min(sourceStart+500,currentLines.length)} of {currentLines.length.toLocaleString()}</span><button disabled={activeSourcePage+1>=sourcePages} onClick={()=>{setSourcePage(activeSourcePage+1);setLineFocus(null)}}>Next lines</button></div>}</div></div>
          <div className="source-actions"><small>{selectedIds.length.toLocaleString()} files selected · {selectedChunks.length.toLocaleString()} chunks · {batch.pending.toLocaleString()} pending</small><button className="primary" disabled={!canSend || !batch.chunks.length} onClick={runReview}>{batch.repeating ? `Re-review first ${batch.chunks.length} chunk${batch.chunks.length === 1 ? '' : 's'}` : `Review next ${batch.chunks.length} chunk${batch.chunks.length === 1 ? '' : 's'}`}</button></div>
          {selectedChunks.length>CODE_LIMITS.batch && <p className="action-hint">Each click reviews up to {CODE_LIMITS.batch} pending chunks. Results are saved after each chunk; completed chunks are skipped on the next click, including after refresh. Failed chunks remain pending. Source is not sent automatically in the background.</p>}
          {!canSend && <p className="action-hint">Choose Device only, or allow cloud processing above, before sending selected code.</p>}
          <p className="report-note">Replacing the import clears all old AI results and reviewer decisions. Re-reviewing a chunk replaces that chunk's findings and decisions. Zero findings does not mean the file is correct or secure.</p>
        </section>
        <section className="panel ai-findings"><div className="section-heading"><div><h2>AI findings</h2><p>Suggestions grounded in exact source excerpts. Review each before acting.</p></div><label>Parameter<select value={category} onChange={e=>{setCategory(e.target.value);setFindingPage(0)}}><option value="all">All parameters</option>{['reliability','security','maintainability','performance','tests'].map(c=><option value={c} key={c}>{c}</option>)}</select></label></div>
          {!results.length && <p className="empty-state">No AI review has run. Choose source files above, then start a review.</p>}
          {results.length>0 && !visibleFindings.length && <p className="empty-state">No suggestions in this view. This does not establish that the code is issue-free.</p>}
          {visibleFindings.map(f=><article className="code-finding" key={f.id}><div className="finding-heading"><span className={`severity severity-${f.severity}`}>{f.severity} · {f.category}</span><span className="inference-source">{actualSource(f.result.inferenceSource)}</span></div><h3>{f.title}</h3><button className="text-button" onClick={()=>selectFile(f.result.fileId,f.lineStart)}>{f.result.path}:{f.lineStart}–{f.lineEnd}</button><pre>{f.excerpt}</pre><dl><div><dt>Why it matters</dt><dd>{f.reason}</dd></div><div><dt>Suggested fix</dt><dd>{f.fix}</dd></div><div><dt>Next test — not executed</dt><dd>{f.nextTest}</dd></div></dl>{f.decision && <div className="human-decision"><strong>Reviewer marked: {f.decision.status}</strong><p>{f.decision.note}</p></div>}<label>Reviewer note<textarea rows={2} maxLength={1000} value={notes[f.id] || ''} onChange={e=>setNotes(n=>({ ...n,[f.id]:e.target.value }))} placeholder="Record why this issue is actionable or a false positive." /></label><div className="button-row"><button disabled={!notes[f.id]?.trim()} onClick={()=>decide(f,'actionable')}>Mark actionable</button><button disabled={!notes[f.id]?.trim()} onClick={()=>decide(f,'dismissed')}>Dismiss with note</button></div></article>)}
          {filteredFindings.length>20 && <div className="list-pagination"><button disabled={activeFindingPage===0} onClick={()=>setFindingPage(activeFindingPage-1)}>Previous findings</button><span>{activeFindingPage+1}/{findingPages} · {filteredFindings.length} findings</span><button disabled={activeFindingPage+1>=findingPages} onClick={()=>setFindingPage(activeFindingPage+1)}>Next findings</button></div>}
          {Boolean(results.length) && <details className="result-summaries"><summary>Review scope and summaries ({results.length} chunks)</summary>{results.map(r=><div key={r.chunkId}><strong>{r.path}:{r.startLine}–{r.endLine}</strong><p>{r.summary}</p><small>{actualSource(r.inferenceSource)}</small></div>)}</details>}
        </section>
      </>}

      {view==='report' && <section className="panel"><h2>Codebase review report</h2><p>Includes the rubric formula, parameter gaps, cited AI findings, actual processing sources, human notes and skipped-file inventory.</p><div className="export-actions"><button className="primary" onClick={()=>download(codebaseReport(data),'proofpack-code-review.md','text/markdown')}>Export Markdown</button><button onClick={()=>download(JSON.stringify({format:'proofpack-code-review-v1',rubric,codebase:data},null,2),'proofpack-code-review.json','application/json')}>Export JSON backup</button></div><p className="report-note">The JSON backup includes imported source code. Store it appropriately.</p><details className="report-preview"><summary>Preview report</summary><pre>{codebaseReport(data)}</pre></details></section>}
      <details className="skipped-files panel"><summary>Import scope and skipped files ({data.skipped.length})</summary><p className="muted">No dependency installation, code execution, vulnerability database lookup, test execution or AI-authorship detection was performed.</p>{data.skipped.length ? <ul>{data.skipped.slice(0,100).map((f,i)=><li key={i}><strong>{f.path}</strong> — {f.reason}</li>)}{data.skipped.length>100 && <li>Showing the first 100 entries. The full skipped-file inventory is included in report exports.</li>}</ul>:<p>No files were skipped from the supplied selection. This does not prove the selection is the entire repository.</p>}</details>
    </>}
  </fieldset>
}
