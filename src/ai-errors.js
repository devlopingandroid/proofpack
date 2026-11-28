export function friendlyError(error) {
  const message = String(error?.message || error)
  if (/app.?check|attestation|401|403|permission.denied/i.test(message)) return 'App Check or API access was rejected. Check the registered site/domain and debug-token safelist in Firebase Console, then retry.'
  if (/429|quota|resource.exhausted/i.test(message)) return 'AI quota is currently exhausted. Wait before retrying, or use device-only if a local model is available.'
  if (/offline|network|failed to fetch/i.test(message)) return 'The network request failed. Reconnect and retry, or use device-only with an already downloaded local model.'
  if (/context|token.*limit|input.*large/i.test(message)) return 'The local context is full. Shorten the source or unlink some evidence and retry.'
  if (/unavailable|not.support|not.available|LanguageModel|device model/i.test(message)) return 'The device model is unavailable. Use compatible Chrome desktop with the Prompt API enabled and enough disk space. Device-only has not sent your content to the cloud.'
  return message
}
