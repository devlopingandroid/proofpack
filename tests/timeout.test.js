import test from 'node:test'
import assert from 'node:assert/strict'
import { withTimeout } from '../src/timeout.js'

test('bounded requests reject stalled work and preserve underlying errors', async () => {
  await assert.rejects(withTimeout(new Promise(() => {}), 10, 'Timed out safely'), /Timed out safely/)
  await assert.rejects(withTimeout(Promise.reject(new Error('App Check')), 100, 'timeout'), /App Check/)
  assert.equal(await withTimeout(Promise.resolve('real result'), 100, 'timeout'), 'real result')
})
