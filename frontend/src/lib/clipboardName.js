// Nombre único para las imágenes que vienen del portapapeles.
//
// Los navegadores llaman igual a toda imagen pegada («image.png» en Chrome,
// «Pasted Graphic.png» en Safari…): subirlas con ese nombre sobrescribiría la
// anterior. Se les pone un sello Unix en milisegundos:
//   captura-1764280000123.png
// estrictamente creciente en esta pestaña (dos imágenes del mismo pegado o del
// mismo milisegundo nunca coinciden).
let last = 0

export function uniqueStamp() {
  last = Math.max(Date.now(), last + 1)
  return last
}

const EXT = { jpeg: 'jpg', 'svg+xml': 'svg', 'x-icon': 'ico' }

export function clipboardName(name, type = '') {
  const sub = (type.split('/')[1] || '').toLowerCase()
  const fromName = /\.([a-z0-9]{1,5})$/i.exec(name || '')?.[1]?.toLowerCase()
  const ext = EXT[sub] ?? (sub.replace(/\+.*/, '') || fromName || 'png')
  return `captura-${uniqueStamp()}.${ext === 'jpeg' ? 'jpg' : ext}`
}

// El mismo archivo con el nombre único.
export function clipboardFile(f) {
  return new File([f], clipboardName(f.name, f.type), { type: f.type, lastModified: Date.now() })
}
