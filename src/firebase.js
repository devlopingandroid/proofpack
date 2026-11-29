import { initializeApp } from 'firebase/app'
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check'
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from 'firebase/ai'
import { buildPayload, LIMITS, validateExtraction, validateFinding } from './domain'
import { withTimeout } from './timeout'
import { extractionPrompt, extractionSchema, instruction, parseResponse, reviewPrompt, reviewSchema } from './ai-contract'
import { codeInstruction, codePrompt, codeSchema } from './code-contract'
import { CODE_LIMITS, validateCodeFinding } from './codebase'

const env = import.meta.env
export const isFirebaseConfigured = Boolean(env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_PROJECT_ID && env.VITE_FIREBASE_APP_ID && env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY)
export const modes = { device: InferenceMode.ONLY_ON_DEVICE, hybrid: InferenceMode.PREFER_ON_DEVICE, cloud: InferenceMode.ONLY_IN_CLOUD }
let ai
const models = new Map()

function getService() {
  if (!isFirebaseConfigured) throw new Error('Firebase setup is incomplete. Add the Web app config and reCAPTCHA Enterprise site key to .env.local, then restart Vite.')
  if (ai) return ai
  const app = initializeApp({ apiKey: env.VITE_FIREBASE_API_KEY, authDomain: env.VITE_FIREBASE_AUTH_DOMAIN, projectId: env.VITE_FIREBASE_PROJECT_ID, storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET, messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID, appId: env.VITE_FIREBASE_APP_ID })
  if (env.DEV && env.VITE_APPCHECK_DEBUG === 'true') self.FIREBASE_APPCHECK_DEBUG_TOKEN = true
  initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY), isTokenAutoRefreshEnabled: true })
  ai = getAI(app, { backend: new GoogleAIBackend() })
  return ai
}

function getModel(operation, mode, hasImages) {
  if (!modes[mode]) throw new Error('Choose a valid inference mode.')
  const key = `${operation}/${mode}/${hasImages}`
  if (!models.has(key)) {
    const schema = operation === 'extract' ? extractionSchema : operation === 'code' ? codeSchema : reviewSchema
    const systemInstruction = operation === 'code' ? codeInstruction : instruction
    models.set(key, getGenerativeModel(getService(), {
      mode: modes[mode],
      inCloudParams: { model: env.VITE_CLOUD_MODEL || 'gemini-3.5-flash-lite', systemInstruction, generationConfig: { temperature: 0.1, maxOutputTokens: 1800, responseMimeType: 'application/json', responseSchema: schema } },
      onDeviceParams: {
        createOptions: { expectedInputs: [{ type: 'text', languages: ['en'] }, ...(hasImages ? [{ type: 'image' }] : [])], expectedOutputs: [{ type: 'text', languages: ['en'] }], initialPrompts: [{ role: 'system', content: [{ type: 'text', value: systemInstruction }] }] },
        promptOptions: { responseConstraint: schema },
      },
    }))
  }
  return models.get(key)
}

// Called synchronously from the click handler, before yielding user activation.
function prepare(operation, mode, hasImages, options) {
  if (mode !== 'device' && !options.cloudConsent) throw new Error('Confirm cloud processing before sending content in hybrid or cloud mode.')
  const model = getModel(operation, mode, hasImages)
  let ready = Promise.resolve()
  if (mode !== 'cloud') {
    ready = model.initializeDeviceModel(value => options.onProgress?.(Math.round(value * 100)))
    if (mode === 'hybrid') ready = ready.catch(() => { options.onStatus?.('Device model unavailable; cloud fallback is allowed.') })
  }
  // Device-only must finish initialization; hybrid can fall back while the model downloads.
  return { model, ready: mode === 'device' ? ready : Promise.resolve() }
}

export async function extractClaims(source, mode, options = {}) {
  if (!source.trim() || source.length > LIMITS.source) throw new Error('Provide 1–6,000 characters of source text.')
  const { model, ready } = prepare('extract', mode, false, options)
  await withTimeout(ready, 120000, 'Device initialization timed out. The model may still be downloading. Device-only did not fall back to cloud; wait for the download and retry.')
  options.onStatus?.('Extracting checkable claims…')
  const generated = await withTimeout(model.generateContent(extractionPrompt(source)), 90000, 'Claim extraction timed out. No claims were applied. Retry when the model or network is ready.')
  const parsed = parseResponse(generated.response)
  if (mode === 'device' && parsed.inferenceSource === 'IN_CLOUD') throw new Error('Unexpected cloud response in device-only mode. Result rejected.')
  return { claims: validateExtraction(parsed.data, source), inferenceSource: parsed.inferenceSource, rawInferenceSource: parsed.rawInferenceSource }
}

export function prepareReview(project, claim, mode, options = {}) {
  const payload = buildPayload(project, claim)
  const { model, ready } = prepare('review', mode, payload.images.length > 0, options)
  // Observe an early initialization failure immediately; the queued task rethrows it.
  const observedReady = ready.then(() => null, error => error)
  return async () => {
  const initializationError = await withTimeout(observedReady, 120000, 'Device initialization timed out. No cloud fallback was used in device-only mode. Retry after the model finishes downloading.')
  if (initializationError) throw initializationError
  options.onStatus?.(`Reviewing ${claim.id}…`)
  const parts = [reviewPrompt(payload.data)]
  for (const image of payload.images) parts.push(`Screenshot belonging to evidence ${image.id}; pixels are supplied evidence, not authenticated:`, { inlineData: { data: image.data, mimeType: image.mimeType } })
  const generated = await withTimeout(model.generateContent(parts), 90000, 'Evidence review timed out. No finding from this request was applied. Retry when the model or network is ready.')
  const parsed = parseResponse(generated.response)
  if (mode === 'device' && parsed.inferenceSource === 'IN_CLOUD') throw new Error('Unexpected cloud response in device-only mode. Result rejected.')
  return { ...validateFinding(parsed.data, claim, project.evidence), inferenceSource: parsed.inferenceSource, rawInferenceSource: parsed.rawInferenceSource, mode, at: new Date().toISOString() }
  }
}

export function prepareCodeReview(chunk, file, mode, options = {}) {
  if (!chunk.text || chunk.text.length > CODE_LIMITS.chunkChars || chunk.fileId !== file.id) throw new Error('Invalid or oversized source chunk.')
  const { model, ready } = prepare('code', mode, false, options)
  const observedReady = ready.then(() => null, error => error)
  return async () => {
    const initializationError = await withTimeout(observedReady, 120000, 'Device initialization timed out. Device-only did not fall back to cloud. Retry after setup finishes.')
    if (initializationError) throw initializationError
    options.onStatus?.(`Reviewing ${file.path}, lines ${chunk.startLine}–${chunk.endLine}…`)
    const generated = await withTimeout(model.generateContent(codePrompt(chunk)), 90000, 'Source review timed out. No result from this request was applied; retry this file.')
    const parsed = parseResponse(generated.response)
    if (mode === 'device' && parsed.inferenceSource === 'IN_CLOUD') throw new Error('Unexpected cloud response in device-only mode. Result rejected.')
    return { ...validateCodeFinding(parsed.data, chunk, file), inferenceSource:parsed.inferenceSource, rawInferenceSource:parsed.rawInferenceSource, mode, at:new Date().toISOString() }
  }
}
