import test from 'node:test'
import assert from 'node:assert/strict'
import { runPreparedBatch } from '../src/review-batch.js'

test('all variants prepare during the initiating gesture; prompts run sequentially', async () => {
  const events = []
  let inFlight = 0
  const result = await runPreparedBatch([{ id: 'A' }, { id: 'B' }], item => {
    events.push(`prepare ${item.id}`)
    return async () => {
      assert.equal(inFlight, 0); inFlight++
      events.push(`run ${item.id}`)
      await Promise.resolve(); inFlight--
      return { claimId: item.id }
    }
  }, value => events.push(`save ${value.claimId}`))
  assert.deepEqual(events, ['prepare A','prepare B','run A','save A','run B','save B'])
  assert.deepEqual(result.map(r => r.id), ['A','B'])
})
test('prepare and inference failures retain correct IDs and do not suppress successful work', async () => {
  const result = await runPreparedBatch([{id:'bad-prepare'},{id:'bad-run'},{id:'ok'}], item => {
    if(item.id === 'bad-prepare') throw new Error('Too many images')
    return async () => { if(item.id === 'bad-run') throw new Error('Quota'); return {claimId:item.id} }
  })
  assert.deepEqual(result.map(r => [r.id,r.status]), [['bad-prepare','rejected'],['bad-run','rejected'],['ok','fulfilled']])
})
