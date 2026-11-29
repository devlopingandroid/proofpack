import test from 'node:test'
import assert from 'node:assert/strict'
import 'fake-indexeddb/auto'
import { loadWorkspace, saveWorkspace } from '../src/storage.js'
import { CODE_LIMITS, codebaseReport, codeChunks, demoCodebase, importCodebase, nextCodeBatch, repositoryChecklist, validateCodeFinding } from '../src/codebase.js'

const file = (path,text,extra={}) => ({name:path.split('/').at(-1),webkitRelativePath:path,size:new TextEncoder().encode(text).length,text:async()=>text,...extra})
test('folder import filters generated and environment files before reading; source IDs remain stable within an import', async()=>{
  const failRead=async()=>{throw Error('Must not be read')}
  const imported=await importCodebase([file('demo/src/main.js','export const x = 1'),file('demo/.env','', {text:failRead}),file('demo/node_modules/lib/a.js','',{text:failRead}),file('demo/package-lock.json','',{text:failRead}),file('demo/.gitignore','.env\nnode_modules/\n')])
  assert.equal(imported.name,'demo');assert.equal(imported.files.length,3);assert.equal(imported.skipped.length,2)
  assert.ok(imported.files.every(f=>!f.path.startsWith('demo/')))
  assert.equal(imported.files.find(f=>f.path==='package-lock.json').metadataOnly,true)
  assert.equal(new Set(imported.files.map(f=>f.id)).size,3)
})
test('credential-like content is excluded without retaining the matching value',async()=>{
  const value='ghp_'+'a'.repeat(30)
  const imported=await importCodebase([file('repo/src/main.js','export const x = 1'),file('repo/settings.js',`const token = "${value}"`),file('repo/binary.js','x\0y')])
  assert.equal(imported.files.length,1);assert.equal(imported.partial,true)
  assert.ok(!JSON.stringify(imported).includes(value))
  assert.match(imported.skipped[0].reason,/credential/)
})
test('source size bounds and path traversal are explicit exclusions, never silent truncation',async()=>{
  const imported=await importCodebase([file('repo/src/main.js','ok'),file('repo/../bad.js','bad'),file('repo/src/large.js','x',{size:CODE_LIMITS.fileBytes+1})])
  assert.equal(imported.files.length,1);assert.equal(imported.partial,true)
  assert.deepEqual(imported.skipped.map(f=>f.reason),['Invalid path','Size limit'])
  await assert.rejects(()=>importCodebase([]),/Choose/)
})
test('sample checklist uses a transparent formula, exact references, and no invented AI results',()=>{
  const data=demoCodebase(), rubric=repositoryChecklist(data)
  assert.equal(Object.keys(data.results).length,0)
  assert.equal(rubric.score,30);assert.equal(rubric.passed,3);assert.equal(rubric.assessed,10)
  assert.equal(rubric.checks.find(c=>c.id==='html').refs[0].line,2)
  assert.equal(rubric.checks.find(c=>c.id==='test-files').state,'gap')
  assert.equal(rubric.checks.find(c=>c.id==='todo').refs[0].line,6)
})
test('partial imports never treat missing evidence as a proven gap or unscanned code as clean',()=>{
  const data={...demoCodebase(),partial:true}
  const rubric=repositoryChecklist(data)
  assert.equal(rubric.checks.find(c=>c.id==='test-files').state,'unknown')
  assert.equal(rubric.checks.find(c=>c.id==='dynamic').state,'unknown')
  assert.equal(rubric.checks.find(c=>c.id==='html').state,'gap')
})
test('unsupported stack has unassessed JS-specific checks; a README in tests is not a test',()=>{
  const data={...demoCodebase(),files:[{id:'F-1',path:'src/main.py',text:'print("hello")'},{id:'F-2',path:'tests/README.md',text:'Not a test'}]}
  const rubric=repositoryChecklist(data)
  assert.equal(rubric.checks.find(c=>c.id==='test-script').state,'unknown')
  assert.equal(rubric.checks.find(c=>c.id==='dynamic').state,'unknown')
  assert.equal(rubric.checks.find(c=>c.id==='test-files').state,'gap')
})
test('line-aware chunks cover source without truncation, preserve IDs and respect prompt bounds',()=>{
  const file={id:'F-1',path:'src/main.js',text:Array.from({length:450},(_,i)=>`const value${i} = ${i};`).join('\n')}
  const chunks=codeChunks(file)
  assert.ok(chunks.length>1);assert.equal(chunks[0].startLine,1);assert.equal(chunks.at(-1).endLine,450)
  assert.ok(chunks.every(c=>c.text.length<=CODE_LIMITS.chunkChars))
  for(let i=1;i<chunks.length;i++) assert.equal(chunks[i].startLine,chunks[i-1].endLine+1)
  assert.deepEqual(codeChunks({...file,text:'x'.repeat(3001)}),[])
})
const source=demoCodebase().files.find(f=>f.path==='src/notes.js'), chunk=codeChunks(source)[0]
const response=()=>({chunkId:chunk.id,summary:'Review of supplied excerpt only.',findings:[{title:'HTML sink',category:'security',severity:'medium',lineStart:2,lineEnd:2,excerpt:'container.innerHTML = userText;',reason:'Untrusted text may become HTML.',fix:'Use textContent for plain text.',nextTest:'Try a harmless HTML string and confirm it stays text.'}]})
test('AI code findings require matching chunk ID, exact source excerpts, valid lines and categories',()=>{
  const valid=validateCodeFinding(response(),chunk,source)
  assert.equal(valid.findings[0].lineStart,2)
  let bad=response();bad.chunkId='different';assert.throws(()=>validateCodeFinding(bad,chunk,source),/chunk ID/)
  bad=response();bad.findings[0].excerpt='invented();';assert.throws(()=>validateCodeFinding(bad,chunk,source),/citation/)
  bad=response();bad.findings[0].lineStart=999;assert.throws(()=>validateCodeFinding(bad,chunk,source),/line reference/)
  bad=response();bad.findings[0].severity='critical';assert.throws(()=>validateCodeFinding(bad,chunk,source),/severity/)
})
test('empty AI findings are valid but exports disclose scope and never imply tests passed',()=>{
  const result=validateCodeFinding({chunkId:chunk.id,summary:'No actionable issues identified in this excerpt.',findings:[]},chunk,source)
  const data={...demoCodebase(),results:{[chunk.id]:{...result,inferenceSource:null}}}
  const report=codebaseReport(data)
  assert.match(report,/not a validated/);assert.match(report,/No code or tests were executed/);assert.match(report,/Unknown \(SDK did not report\)/)
  assert.match(report,/FICTIONAL/)
})
test('imported code, real-result shape and reviewer decisions survive an IndexedDB roundtrip',async()=>{
  const data=demoCodebase(),result=validateCodeFinding(response(),chunk,source)
  result.findings[0].decision={status:'actionable',note:'Review fixture only.',at:'2026-11-29T00:00:00Z'}
  data.results[chunk.id]={...result,inferenceSource:null}
  const workspace={version:1,activeId:'test-code',projects:[{id:'test-code',codebase:data}]}
  await saveWorkspace(workspace)
  assert.deepEqual(await loadWorkspace(),workspace)
})
test('larger import accepts 2000 source files, reports progress, and explicitly excludes overflow',async()=>{
  const entries=Array.from({length:2001},(_,i)=>file(`large/src/file-${i}.js`,'export const value = 1;'))
  const progress=[]
  const imported=await importCodebase(entries,p=>progress.push(p))
  assert.equal(imported.files.length,2000)
  assert.equal(imported.skipped.length,1)
  assert.equal(imported.skipped[0].reason,'File count limit')
  assert.equal(imported.partial,true)
  assert.equal(new Set(imported.files.map(f=>f.id)).size,2000)
  assert.ok(progress.length>2)
  assert.equal(progress.at(-1).processed,2001)
  assert.equal(progress.at(-1).imported,2000)
})
test('1 MB files fill the 25 MB aggregate bound; the next file is excluded without truncating source',async()=>{
  const text=('x'.repeat(1023)+'\n').repeat(1024)
  const entries=Array.from({length:26},(_,i)=>file(`large/source-${i}.js`,text))
  const imported=await importCodebase(entries)
  assert.equal(imported.bytes,25*1024*1024)
  assert.equal(imported.files.length,25)
  assert.equal(imported.files[0].text,text)
  assert.equal(imported.skipped[0].reason,'Size limit')
  const wrongSize=await importCodebase([file('repo/a.js','ok'),file('repo/b.js',text+'x',{size:1})])
  assert.equal(wrongSize.files.length,1)
  assert.equal(wrongSize.skipped[0].reason,'Size limit')
})
test('resumable batches skip completed chunks after serialization and leave failed chunks pending',()=>{
  const chunks=Array.from({length:27},(_,i)=>({id:`F-001:P${i+1}`}))
  const first=nextCodeBatch(chunks)
  assert.equal(first.chunks.length,12);assert.equal(first.pending,27);assert.equal(first.repeating,false)
  const results=JSON.parse(JSON.stringify(Object.fromEntries(first.chunks.map(c=>[c.id,{chunkId:c.id}]))))
  const second=nextCodeBatch(chunks,results)
  assert.equal(second.chunks[0].id,'F-001:P13');assert.equal(second.chunks.length,12);assert.equal(second.pending,15)
  delete results['F-001:P2']
  assert.equal(nextCodeBatch(chunks,results).chunks[0].id,'F-001:P2')
  const done=Object.fromEntries(chunks.map(c=>[c.id,{}]))
  const rerun=nextCodeBatch(chunks,done)
  assert.equal(rerun.repeating,true);assert.equal(rerun.chunks.length,12);assert.equal(rerun.pending,0)
  assert.deepEqual(nextCodeBatch([],done).chunks,[])
})
