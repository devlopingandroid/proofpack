// All import and checklist work stays local. Imported code is never executed.
export const CODE_LIMITS = { files: 2000, bytes: 25 * 1024 * 1024, fileBytes: 1024 * 1024, chunkChars: 5200, batch: 12 }
const supported = /\.(?:[cm]?js|jsx|tsx?|py|java|go|rs|[ch](?:pp)?|cs|php|rb|swift|kt|html|css|scss|json|md|txt|toml|ya?ml)$/i
const sourcePattern = /\.(?:[cm]?js|jsx|tsx?|py|java|go|rs|[ch](?:pp)?|cs|php|rb|swift|kt)$/i
const jsPattern = /\.(?:[cm]?js|jsx|tsx?)$/i
const generated = /(?:^|\/)(?:node_modules|\.git|dist|build|coverage|vendor|\.next|\.venv|venv|__pycache__)(?:\/|$)|(?:\.min\.js|\.map)$/i
const secretPath = /(?:^|\/)(?:\.env(?!\.example$|\.sample$)[^/]*|credentials[^/]*|id_rsa|id_ed25519)|\.(?:pem|key|p12|pfx)$/i
const lockPath = /(?:^|\/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|poetry\.lock|Cargo\.lock)$/i
const suspectedSecret = /-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:ghp_[A-Za-z0-9]{25,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[A-Z0-9]{16}|sk-(?:proj-)?[A-Za-z0-9_-]{24,})\b|(?:api[_-]?key|secret|password|access[_-]?token)\s*[:=]\s*["'][A-Za-z0-9_+/-]{16,}["']/i
export const isCodeFile = file => sourcePattern.test(file.path)
export const codeLines = text => text.replace(/\r\n?/g, '\n').split('\n')

export async function importCodebase(input, onProgress) {
  const entries = Array.from(input)
  if (!entries.length) throw new Error('Choose a project folder or source files.')
  if (entries.length > 100000) throw new Error('Too many directory entries. Choose the source folder and exclude dependencies/build output.')
  const paths = entries.map(f => String(f.webkitRelativePath || f.name).replace(/\\/g, '/'))
  const root = paths.every(path => path.includes('/') && path.split('/')[0] === paths[0].split('/')[0]) ? paths[0].split('/')[0] : null
  const files = [], skipped = [], seen = new Set()
  let bytes = 0
  for (const [i, entry] of entries.entries()) {
    if (i % 100 === 0) {
      onProgress?.({ processed:i,total:entries.length,imported:files.length,bytes })
      // Give the browser time to paint progress even when most entries are skipped.
      await new Promise(resolve => setTimeout(resolve,0))
    }
    const path = root ? paths[i].slice(root.length + 1) : paths[i]
    const skip = reason => skipped.push({ path, reason })
    if (!path || path.startsWith('/') || path.split('/').some(p => p === '..' || p === '.')) { skip('Invalid path'); continue }
    if (seen.has(path)) { skip('Duplicate path'); continue }
    seen.add(path)
    if (generated.test(path)) { skip('Dependency or generated output'); continue }
    if (secretPath.test(path)) { skip('Credential/environment file excluded'); continue }
    const metadataOnly = lockPath.test(path)
    if (!metadataOnly && !supported.test(path) && !/(?:^|\/)(?:\.gitignore|Dockerfile|LICENSE)$/i.test(path)) { skip('Unsupported or binary file type'); continue }
    if (files.length >= CODE_LIMITS.files) { skip('File count limit'); continue }
    if (!metadataOnly && (entry.size > CODE_LIMITS.fileBytes || bytes + entry.size > CODE_LIMITS.bytes)) { skip('Size limit'); continue }
    let text = ''
    try { if (!metadataOnly) text = await entry.text() } catch { skip('Unable to read file'); continue }
    if (text.includes('\0') || text.includes('\uFFFD')) { skip('Binary or unsupported encoding'); continue }
    if (suspectedSecret.test(text)) { skip('Possible credential detected; content excluded'); continue }
    const actualBytes = new TextEncoder().encode(text).length
    if (actualBytes > CODE_LIMITS.fileBytes || bytes + actualBytes > CODE_LIMITS.bytes) { skip('Size limit'); continue }
    bytes += actualBytes
    files.push({ path, text: codeLines(text).join('\n'), metadataOnly, bytes: actualBytes })
  }
  onProgress?.({ processed:entries.length,total:entries.length,imported:files.length,bytes })
  if (!files.length) throw new Error('No readable supported files remained. Choose source files without credentials or generated output.')
  files.sort((a,b) => a.path.localeCompare(b.path))
  const partial = skipped.some(s => /limit|Unable|Invalid|Duplicate|encoding|credential detected/.test(s.reason))
  return { version: 1, name: root || 'Selected files', files: files.map((f,i) => ({ ...f, id: `F-${String(i + 1).padStart(3,'0')}` })), skipped, bytes, partial, sample: false, results: {}, importedAt: new Date().toISOString() }
}

const ref = (file, line = 1) => ({ fileId: file.id, path: file.path, line })
export function repositoryChecklist(codebase) {
  const files = codebase.files, sources = files.filter(isCodeFile), js = sources.filter(f => jsPattern.test(f.path))
  const readmes = files.filter(f => /(?:^|\/)README(?:\.md|\.txt)?$/i.test(f.path))
  const pkg = files.find(f => f.path === 'package.json')
  let packageData
  try { packageData = pkg && JSON.parse(pkg.text) } catch { packageData = null }
  const tests = sources.filter(f => /(?:^|\/)(?:__tests__|tests?)\/|(?:\.test|\.spec)\.|(?:^|\/)test_[^/]+\.py$|_test\.go$/i.test(f.path))
  const matches = (scope, re) => scope.flatMap(f => codeLines(f.text).flatMap((line,i) => re.test(line) ? [ref(f,i+1)] : [])).slice(0,8)
  const large = sources.filter(f => codeLines(f.text).length > 400).map(f => ref(f,401))
  const todo = matches(sources, /\b(?:TODO|FIXME)\b/)
  const dynamic = matches(js, /\beval\s*\(|\bnew\s+Function\s*\(/)
  const html = matches(js, /\.innerHTML\s*=|dangerouslySetInnerHTML/)
  const ignore = files.find(f => f.path === '.gitignore')
  const checks = []
  function add(id, category, title, ok, why, fix, refs = [], applicable = true) {
    const state = !applicable || (!ok && codebase.partial && !refs.length) || (ok && codebase.partial && ['module-size','todo','dynamic','html'].includes(id)) ? 'unknown' : ok ? 'pass' : 'gap'
    checks.push({ id, category, title, state, why: state === 'unknown' ? `Not fully assessable in this import. ${why}` : why, fix, refs })
  }
  add('readme','Documentation','Project description',readmes.some(f=>f.text.trim().length >= 80),'A README with at least 80 characters describes the project; existence is not proof that it is accurate.','Add a useful README covering purpose and expected behavior.',readmes.map(f=>ref(f)))
  const setup = matches(readmes, /\b(?:install|setup|getting started|quick start|npm (?:ci|install)|pip install)\b/i)
  add('setup','Documentation','Setup instructions',setup.length > 0,'Looks for an installation or setup section in README files. Commands have not been executed.','Document prerequisites and exact install/run commands.',setup)
  add('test-files','Testing','Test files present',tests.length > 0,'Recognizes common test paths and names. Test correctness, pass rate and coverage are not measured.','Add focused tests for important behavior and failure cases.',tests.slice(0,5).map(f=>ref(f)))
  const testScript = typeof packageData?.scripts?.test === 'string' && !/no test specified|exit 0|echo\s/i.test(packageData.scripts.test)
  add('test-script','Testing','Runnable test command declared',testScript,'Checks the root package.json test script; it does not run that command.','Declare the actual test runner in scripts.test.',pkg ? [ref(pkg, Math.max(1,codeLines(pkg.text).findIndex(l=>/"test"\s*:/.test(l))+1))] : [],Boolean(pkg))
  add('module-size','Maintainability','Modules within 400 lines',!large.length,'Counts physical lines in imported source modules. The 400-line threshold is an explicit heuristic, not a universal quality standard.','Consider separating responsibilities in large modules; confirm whether a split improves clarity.',large,sources.length > 0)
  add('todo','Maintainability','No TODO/FIXME markers',!todo.length,'Text scan for TODO/FIXME markers, including comments. A marker can be intentional and needs review.','Review unfinished work markers and resolve or document each one.',todo,sources.length > 0)
  add('dynamic','Risk patterns','No JS dynamic-execution matches',!dynamic.length,'Text scan for eval(...) and new Function(...). Matches can include comments or safe uses; no match is not a security guarantee.','Check whether untrusted input can reach dynamic code execution. Prefer explicit parsing or dispatch.',dynamic,js.length > 0)
  add('html','Risk patterns','No JS raw-HTML sink matches',!html.length,'Text scan for innerHTML assignments and dangerouslySetInnerHTML. It does not establish exploitability or absence of other risks.','Confirm the source is trusted or sanitized, or render text safely.',html,js.length > 0)
  const locks = files.filter(f=>lockPath.test(f.path))
  add('lockfile','Delivery','Dependency lockfile present',locks.length > 0,'Recognizes common dependency lockfile names. Does not check dependency vulnerabilities or reproducibility.','Commit the appropriate lockfile for the package manager.',locks.map(f=>ref(f)),Boolean(pkg))
  const ignores = Boolean(ignore && /(?:^|\n)\s*\/?node_modules\/?\s*(?:\n|$)/.test(ignore.text) && /(?:^|\n)\s*\.?\/?\.env(?:\*|\.\*)?\s*(?:\n|$)/.test(ignore.text))
  add('ignore','Delivery','Environment/dependency ignore entries',ignores,'Checks root .gitignore entries for .env and node_modules. Does not inspect Git history or guarantee secret removal.','Add .env and node_modules/ ignore entries; separately check tracked files and history.',ignore ? [ref(ignore)] : [],Boolean(pkg))
  const assessed = checks.filter(c=>c.state !== 'unknown'), passed = assessed.filter(c=>c.state === 'pass').length
  const score = assessed.length ? Math.round(100 * passed / assessed.length) : null
  const categories = [...new Set(checks.map(c=>c.category))].map(name => {
    const items = checks.filter(c=>c.category===name), known = items.filter(c=>c.state!=='unknown')
    return { name, assessed: known.length, total: items.length, score: known.length ? Math.round(100 * known.filter(c=>c.state==='pass').length / known.length) : null, checks: items }
  })
  return { version: 'repository-checklist-v1', score, assessed: assessed.length, total: checks.length, passed, checks, categories }
}

export function codeChunks(file) {
  if (!isCodeFile(file) || file.metadataOnly || !file.text.trim()) return []
  const lines = codeLines(file.text)
  if (lines.some(l=>l.length > 3000)) return [] // long/minified lines are not silently truncated
  const chunks = [], flush = (start, end, rows) => chunks.push({ id: `${file.id}:P${chunks.length+1}`, fileId:file.id, path:file.path, startLine:start, endLine:end, text:rows.join('\n') })
  let rows = [], size = 0, start = 1
  for (let i = 0; i < lines.length; i++) {
    const numbered = `${i+1}: ${lines[i]}`
    if (rows.length && size + numbered.length + 1 > CODE_LIMITS.chunkChars) { flush(start,i,rows); rows=[];size=0;start=i+1 }
    rows.push(numbered);size += numbered.length+1
  }
  if (rows.length) flush(start,lines.length,rows)
  return chunks
}

export function nextCodeBatch(chunks, results = {}) {
  const pending = chunks.filter(chunk => !results[chunk.id])
  return { chunks:(pending.length ? pending : chunks).slice(0,CODE_LIMITS.batch), pending:pending.length, repeating:chunks.length>0 && !pending.length }
}
export function validateCodeFinding(data, chunk, file) {
  if (data?.chunkId !== chunk.id || !Array.isArray(data.findings) || data.findings.length > 5) throw new Error('Invalid AI code review: chunk ID or findings array.')
  const text = (s,max=1800) => { if (typeof s !== 'string' || !s.trim() || s.length>max) throw new Error('Invalid AI code review text.'); return s.trim() }
  const summary = text(data.summary), lines=codeLines(file.text)
  const findings = data.findings.map((f,i) => {
    if (!['reliability','security','maintainability','performance','tests'].includes(f.category) || !['low','medium','high'].includes(f.severity)) throw new Error('Invalid AI code review category or severity.')
    if (!Number.isInteger(f.lineStart) || !Number.isInteger(f.lineEnd) || f.lineStart<chunk.startLine || f.lineEnd>chunk.endLine || f.lineEnd<f.lineStart || f.lineEnd-f.lineStart>12) throw new Error('Invalid AI code review line reference.')
    const excerpt=text(f.excerpt,1800)
    if (!lines.slice(f.lineStart-1,f.lineEnd).join('\n').includes(excerpt)) throw new Error('AI citation does not match the imported source. Review rejected; retry.')
    return { id:`${chunk.id}:I${i+1}`, category:f.category,severity:f.severity,lineStart:f.lineStart,lineEnd:f.lineEnd,excerpt,title:text(f.title,160),reason:text(f.reason),fix:text(f.fix),nextTest:text(f.nextTest), decision:null }
  })
  return { chunkId:chunk.id,fileId:file.id,path:file.path,startLine:chunk.startLine,endLine:chunk.endLine,summary,findings }
}

export function codebaseReport(codebase) {
  const rubric=repositoryChecklist(codebase), results=Object.values(codebase.results || {})
  const lines=['# ProofPack codebase review', '', `Project: ${codebase.name}`, ...(codebase.sample ? ['FICTIONAL DEMO SOURCE — intentionally flawed.'] : []), `Imported: ${codebase.files.length} files. Skipped: ${codebase.skipped.length}. Partial import: ${codebase.partial}.`, `Repository checklist: ${rubric.score ?? 'Not assessable'}/100; ${rubric.assessed}/${rubric.total} checks assessed. Formula: passed / assessed × 100, rounded.`, 'This is a heuristic checklist, not a validated code quality, correctness, security, performance, or AI-authorship score. No code or tests were executed.', `AI-reviewed chunks: ${results.length}. Only the cited chunks were reviewed; cross-file runtime behavior was not established.`, '']
  for(const c of rubric.checks) lines.push(`## ${c.category}: ${c.title} — ${c.state}`,c.why,`Next: ${c.fix}`,`References: ${c.refs.map(r=>`${r.path}:${r.line}`).join(', ') || 'Import inventory / no matching source reference'}`,'')
  for(const r of results) {
    lines.push(`## AI review: ${r.path}:${r.startLine}-${r.endLine}`,`Actual inference source: ${r.inferenceSource || 'Unknown (SDK did not report)'}`,r.summary,'')
    for(const f of r.findings) lines.push(`### ${f.title} (${f.severity}, ${f.category})`, `Source: ${r.path}:${f.lineStart}-${f.lineEnd}`, f.excerpt, `Reason: ${f.reason}`, `Suggested fix: ${f.fix}`, `Next test (not executed): ${f.nextTest}`, `Human review: ${f.decision ? `${f.decision.status} — ${f.decision.note}` : 'Pending'}`,'')
  }
  if(codebase.skipped.length) lines.push('## Skipped files',...codebase.skipped.map(s=>`${s.path}: ${s.reason}`))
  return lines.join('\n')
}

export function demoCodebase() {
  const raw=[['README.md','# PocketNotes demo\nA fictional example for code review. Notes can be added in the browser.\nThis source intentionally contains issues. No real project test results are supplied.'],['package.json','{\n  "name": "pocket-notes-demo",\n  "scripts": { "dev": "vite" },\n  "dependencies": { "vite": "*" }\n}'],['src/notes.js','export function renderNote(container, userText) {\n  container.innerHTML = userText;\n}\n\nexport function loadNotes() {\n  // TODO: handle invalid saved data\n  return JSON.parse(localStorage.getItem("notes"));\n}\n'],['.gitignore','dist/\n']]
  return {version:1,name:'PocketNotes — fictional code demo',sample:true,files:raw.map(([path,text],i)=>({id:`F-${String(i+1).padStart(3,'0')}`,path,text,bytes:text.length,metadataOnly:false})),skipped:[],bytes:raw.reduce((n,[,text])=>n+text.length,0),partial:false,results:{},importedAt:new Date().toISOString()}
}
