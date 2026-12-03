<script>
  // Tamaño de letra del editor (preferencia de la cuenta): − tamaño + y, al
  // tocar el número, vuelve al tamaño por defecto. Se usa en «Más» de la barra
  // del editor y en el menú ⋮ del celular (`touch`: botones más grandes).
  import { prefs, setEditorFontSize, FONT_MIN, FONT_MAX, FONT_DEFAULT } from '../preferences.svelte.js'

  let { touch = false } = $props()

  const size = $derived(prefs.editorFontSize)
  const btn = $derived(
    touch
      ? 'size-11 rounded-xl text-lg active:bg-slate-200'
      : 'size-7 rounded-md text-sm hover:bg-slate-100',
  )
</script>

<div class="flex items-center gap-1" role="group" aria-label="Tamaño de letra del editor">
  <button
    type="button"
    class="flex {btn} cursor-pointer items-center justify-center font-semibold text-slate-700 disabled:cursor-default disabled:opacity-40"
    aria-label="Letra más chica"
    title="Letra más chica"
    disabled={size <= FONT_MIN}
    onclick={() => setEditorFontSize(size - 1)}>A−</button
  >
  <button
    type="button"
    class="min-w-12 cursor-pointer rounded-md px-1 text-center text-xs font-semibold text-slate-800 tabular-nums hover:bg-slate-100 {touch ? 'h-11 text-sm' : 'h-7'}"
    title="Volver a {FONT_DEFAULT} px"
    aria-label="{size} píxeles; volver a {FONT_DEFAULT}"
    onclick={() => setEditorFontSize(FONT_DEFAULT)}>{size} px</button
  >
  <button
    type="button"
    class="flex {btn} cursor-pointer items-center justify-center font-semibold text-slate-700 disabled:cursor-default disabled:opacity-40"
    aria-label="Letra más grande"
    title="Letra más grande"
    disabled={size >= FONT_MAX}
    onclick={() => setEditorFontSize(size + 1)}>A+</button
  >
</div>
