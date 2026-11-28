const DB = 'proofpack-v1'
export async function openStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('documents')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
export async function loadWorkspace() {
  const db = await openStore()
  try { return await new Promise((resolve, reject) => {
    const req = db.transaction('documents').objectStore('documents').get('workspace')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }) } finally { db.close() }
}
export async function saveWorkspace(workspace) {
  const db = await openStore()
  try { await new Promise((resolve, reject) => {
    const tx = db.transaction('documents', 'readwrite')
    tx.objectStore('documents').put(workspace, 'workspace')
    tx.oncomplete = resolve
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  }) } finally { db.close() }
}
