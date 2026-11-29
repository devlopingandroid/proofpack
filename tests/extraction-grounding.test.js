import test from 'node:test'
import assert from 'node:assert/strict'
import { validateExtraction } from '../src/domain.js'

test('live extraction requires a source excerpt that actually occurs in the supplied text', () => {
  const source = '# Notes\nThe app always works offline.\nNotes survive refresh.'
  const claims = validateExtraction({ claims: [{ text: 'The app always works offline.', sourceQuote: 'The app always works offline.' }] }, source)
  assert.equal(claims[0].sourceQuote, 'The app always works offline.')
  assert.equal(claims[0].selected, true)
  assert.throws(() => validateExtraction({ claims: [{ text: 'Supports Android.', sourceQuote: 'Supports Android.' }] }, source), /source quote/)
  assert.throws(() => validateExtraction({ claims: [{ text: 'Always works offline.' }] }, source), /source quote/)
})

test('grounding accepts whitespace differences and empty extraction without inventing claims', () => {
  assert.equal(validateExtraction({ claims: [{ text: 'Notes survive refresh.', sourceQuote: 'Notes\nsurvive refresh.' }] }, 'Notes survive refresh.').length, 1)
  assert.deepEqual(validateExtraction({ claims: [] }, 'Hello.'), [])
})
