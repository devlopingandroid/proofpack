import { LIMITS, validateImage, validateTextFile } from './domain'

export async function readSource(file) {
  validateTextFile(file)
  const text = await file.text()
  if (!text.trim() || text.includes('\u0000') || text.length > LIMITS.source) throw new Error('The source must contain readable text, between 1 and 6,000 characters. Shorten it and reimport.')
  return text
}

export async function readScreenshot(file) {
  validateImage(file)
  const bitmap = await createImageBitmap(file)
  try {
    const ratio = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio))
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio))
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return { mimeType: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.8).split(',')[1], originalName: file.name, width: canvas.width, height: canvas.height }
  } finally { bitmap.close() }
}

export function download(content, filename, type) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = document.createElement('a')
  a.href = url; a.download = filename; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
