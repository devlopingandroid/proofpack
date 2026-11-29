import test from 'node:test'
import assert from 'node:assert/strict'
import { InferenceSource } from 'firebase/ai'
import { normalizeInferenceSource, parseResponse } from '../src/ai-contract.js'

test('source reporting maps the installed SDK enum and preserves the raw source', () => {
  assert.equal(normalizeInferenceSource(InferenceSource.IN_CLOUD), 'IN_CLOUD')
  assert.equal(normalizeInferenceSource(InferenceSource.ON_DEVICE), 'ON_DEVICE')
  for (const unknown of [undefined, null, '', 'cloud', 'IN_CLOUD']) assert.equal(normalizeInferenceSource(unknown), null)
  const parsed = parseResponse({ text: () => '{"claims":[]}', inferenceSource: InferenceSource.IN_CLOUD })
  assert.equal(parsed.rawInferenceSource, 'in_cloud')
  assert.equal(parsed.inferenceSource, 'IN_CLOUD')
})
test('malformed live response fails without a synthetic result', () => {
  assert.throws(() => parseResponse({ text: () => 'not JSON' }), /malformed JSON/)
})
