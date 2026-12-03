import { cubicOut } from 'svelte/easing'

// Respeta la preferencia del sistema "reducir movimiento".
const reduced =
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

export const d = (ms) => (reduced ? 0 : ms)

// Entrada de página: sube ligeramente y aparece.
export function pageIn(node, { delay = 0 } = {}) {
  return {
    delay: d(delay),
    duration: d(260),
    easing: cubicOut,
    css: (t, u) => `opacity:${t}; transform: translateY(${u * 12}px)`,
  }
}

// Salida de página: solo se desvanece, rápido.
export function pageOut() {
  return { duration: d(140), css: (t) => `opacity:${t}` }
}

// Panel del modal: escala desde 96% y sube.
export function modalIn() {
  return {
    duration: d(220),
    easing: cubicOut,
    css: (t, u) => `opacity:${t}; transform: translateY(${u * 16}px) scale(${0.96 + 0.04 * t})`,
  }
}

export function modalOut() {
  return {
    duration: d(150),
    css: (t) => `opacity:${t}; transform: scale(${0.98 + 0.02 * t})`,
  }
}

// Panel lateral (drawer): entra y sale deslizándose desde la derecha.
export function drawerIn() {
  return {
    duration: d(260),
    easing: cubicOut,
    css: (t, u) => `transform: translateX(${u * 100}%)`,
  }
}

export function drawerOut() {
  return { duration: d(180), css: (t, u) => `transform: translateX(${u * 100}%)` }
}

// Hoja inferior (celular): sube desde el borde de abajo.
export function sheetIn() {
  return {
    duration: d(240),
    easing: cubicOut,
    css: (t, u) => `transform: translateY(${u * 100}%)`,
  }
}

export function sheetOut() {
  return { duration: d(160), css: (t, u) => `transform: translateY(${u * 100}%)` }
}

// Menú de navegación del celular: entra desde la izquierda con una curva que
// frena al final y sale más rápido, sin rebote. Con movimiento reducido, solo
// un fundido corto.
const settle = (t) => 1 - Math.pow(1 - t, 4)

export function navIn() {
  if (reduced) return { duration: 150, css: (t) => `opacity:${t}` }
  return { duration: 380, easing: settle, css: (t, u) => `transform: translateX(${-u * 104}%)` }
}

export function navOut() {
  if (reduced) return { duration: 120, css: (t) => `opacity:${t}` }
  return { duration: 240, easing: (t) => t * t * t, css: (t, u) => `transform: translateX(${-u * 104}%)` }
}

// Elementos del menú: aparecen escalonados al abrir (40 ms entre cada uno).
export function navItem(node, { i = 0 } = {}) {
  return {
    delay: d(90 + i * 40),
    duration: d(300),
    easing: settle,
    css: (t, u) => `opacity:${t}; transform: translateX(${-u * 14}px)`,
  }
}
