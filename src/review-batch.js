// Prepare every model variant during the initiating click, then serialize inference
// so a local single-turn model is never asked to handle concurrent prompts.
export async function runPreparedBatch(items, prepare, onResult) {
  const tasks = items.map(item => {
    try { return { item, run: prepare(item) } }
    catch (error) { return { item, error } }
  })
  const outcomes = []
  for (const task of tasks) {
    try {
      if (task.error) throw task.error
      const value = await task.run()
      onResult?.(value)
      outcomes.push({ id: task.item.id, status: 'fulfilled', value })
    } catch (reason) { outcomes.push({ id: task.item.id, status: 'rejected', reason }) }
  }
  return outcomes
}
