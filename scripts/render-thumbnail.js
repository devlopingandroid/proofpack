import sharp from 'sharp'
await sharp(new URL('../submission/thumbnail.svg', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')).png().toFile(new URL('../submission/thumbnail.png', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
console.log('Rendered submission/thumbnail.png (1200 × 800).')
