<script>
  import { tick } from 'svelte'
  import { fileText } from '../bib/library.js'
  import { fold } from '../bib/bibtex.js'
  import { buildOutline, nest, parseCached } from '../outline/headings.js'

  // Índice del documento: los títulos de Typst del archivo principal y de los
  // que incluye, en el orden del documento, para saltar a ellos. Se recalcula
  // (con 300 ms de retraso) al cambiar el texto del archivo abierto, al llegar
  // cambios de otros archivos o al cambiar el archivo principal. La sección
  // actual (según el cursor) se resalta y se mantiene a la vista. Las
  // secciones plegadas se guardan por proyecto en localStorage
  // (`typsteditor.outline.<id>`, claves «archivo:línea»). El filtro ignora
  // mayúsculas y acentos y muestra una lista plana. Si el archivo abierto no
  // forma parte del documento, sus títulos van en un grupo aparte.
  let { projectId, files, mainFile, currentPath, live, version, refresh, cursorLine = 1, onjump } = $props()

  const KEY = $derived(`typsteditor.outline.${projectId}`)
  function loadCollapsed(key) {
    try {
      return new Set(JSON.parse(localStorage.getItem(key)) ?? [])
    } catch {
      return new Set()
    }
  }
  let collapsed = $state(new Set())
  $effect.pre(() => {
    collapsed = loadCollapsed(KEY)
  })
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify([...collapsed]))
    } catch {
      /* sin almacenamiento */
    }
  }

  let query = $state('')
  let result = $state(null) // { items, missing, orphan, orphanFile }
  let listEl = $state()
  let focusKey = $state('')

  // ---------- cálculo ----------
  let generation = 0
  let computed = false
  $effect(() => {
    // Dependencias: cualquier cambio que pueda alterar los títulos.
    void [version, refresh, files, mainFile, currentPath, projectId]
    const gen = ++generation
    const getText = (p) => fileText(projectId, p, live)
    const t = setTimeout(
      async () => {
        let out
        try {
          const r = await buildOutline({ mainFile, files, getText })
          out = { items: r.items, missing: r.missing, orphan: [], orphanFile: '' }
          if (/\.typ$/i.test(currentPath ?? '') && !r.reached.has(currentPath) && files.some((f) => f.path === currentPath)) {
            try {
              const { heads } = parseCached(currentPath, await getText(currentPath))
              out.orphanFile = currentPath
              out.orphan = heads.map((h, i) => ({ file: currentPath, line: h.line, level: h.level, title: h.title, idx: i }))
            } catch {
              out.missing.push(currentPath)
            }
          }
        } catch {
          out = { items: [], missing: [], orphan: [], orphanFile: '' }
        }
        if (gen !== generation) return
        computed = true
        result = out
      },
      computed ? 300 : 0,
    )
    return () => clearTimeout(t)
  })

  const mainOk = $derived(files.some((f) => f.path === mainFile && /\.typ$/i.test(f.path)))
  const keyOf = (it) => `${it.file}:${it.line}`

  // ---------- sección actual ----------
  const all = $derived([...(result?.items ?? []), ...(result?.orphan ?? [])])
  const currentKey = $derived.by(() => {
    let cur = null
    for (const it of all) if (it.file === currentPath && it.line <= cursorLine) cur = it
    return cur ? keyOf(cur) : ''
  })

  // ---------- filas visibles ----------
  const q = $derived(fold(query.trim()))
  const rows = $derived.by(() => {
    if (!result) return []
    const out = []
    if (q) {
      for (const it of all) if (fold(it.title).includes(q)) out.push({ it, key: keyOf(it), depth: 0, kids: false, open: false })
    } else {
      const walk = (nodes, depth) => {
        for (const n of nodes) {
          const key = keyOf(n)
          const open = !collapsed.has(key)
          out.push({ it: n, key, depth, kids: n.children.length > 0, open })
          if (open) walk(n.children, depth + 1)
        }
      }
      walk(nest(result.items), 0)
      if (result.orphan.length) {
        const start = out.length
        walk(nest(result.orphan), 0)
        if (out.length > start) out[start].group = `Fuera del documento: ${result.orphanFile}`
      }
    }
    // Archivo al que pertenece cada título cuando cambia respecto al anterior.
    for (let i = 0; i < out.length; i++) {
      const prev = out[i - 1]?.it.file ?? (q ? null : mainFile)
      out[i].file = out[i].it.file !== prev || (q && out[i].it.file !== mainFile) ? out[i].it.file.split('/').pop() : ''
    }
    return out
  })
  const parents = $derived.by(() => {
    const set = new Set()
    const walk = (nodes) => {
      for (const n of nodes) {
        if (n.children.length) set.add(keyOf(n))
        walk(n.children)
      }
    }
    if (result) {
      walk(nest(result.items))
      walk(nest(result.orphan))
    }
    return set
  })

  function toggle(key) {
    const next = new Set(collapsed)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    collapsed = next
    save()
  }
  function collapseAll() {
    collapsed = new Set(parents)
    save()
  }
  function expandAll() {
    collapsed = new Set()
    save()
  }

  // ---------- foco y teclado ----------
  const tabKey = $derived(rows.some((r) => r.key === focusKey) ? focusKey : (rows[0]?.key ?? ''))
  async function focusRow(key) {
    focusKey = key
    await tick()
    listEl?.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus()
  }
  function onRowKey(e, i) {
    const r = rows[i]
    let to = null
    if (e.key === 'ArrowDown') to = rows[Math.min(i + 1, rows.length - 1)]
    else if (e.key === 'ArrowUp') to = rows[Math.max(i - 1, 0)]
    else if (e.key === 'Home') to = rows[0]
    else if (e.key === 'End') to = rows[rows.length - 1]
    else if (e.key === 'ArrowLeft' && !q) {
      if (r.kids && r.open) toggle(r.key)
      else for (let j = i - 1; j >= 0; j--) if (rows[j].depth < r.depth) return (e.preventDefault(), focusRow(rows[j].key))
      e.preventDefault()
      return
    } else if (e.key === 'ArrowRight' && !q) {
      if (r.kids && !r.open) toggle(r.key)
      else if (r.kids && rows[i + 1]) to = rows[i + 1]
      e.preventDefault()
      return to && focusRow(to.key)
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      return onjump?.(r.it)
    } else return
    e.preventDefault()
    if (to) focusRow(to.key)
  }
  function onSearchKey(e) {
    if (e.key === 'Escape') query = ''
    else if (e.key === 'Enter' && rows.length) onjump?.(rows[0].it)
    else if (e.key === 'ArrowDown' && rows.length) {
      e.preventDefault()
      focusRow(rows[0].key)
    }
  }

  // La sección actual se mantiene a la vista.
  $effect(() => {
    const key = currentKey
    if (!key || !listEl) return
    tick().then(() => listEl?.querySelector(`[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest' }))
  })
</script>

<div class="relative flex min-h-0 flex-1 flex-col">
  <div class="flex items-center gap-1 px-2 pb-2">
    <div class="relative min-w-0 flex-1">
      <svg class="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input
        type="search"
        bind:value={query}
        onkeydown={onSearchKey}
        placeholder="Filtrar títulos…"
        aria-label="Filtrar títulos"
        class="h-7 w-full rounded-md border pointer-coarse:h-10 pointer-coarse:text-base border-slate-200 bg-surface pr-2 pl-7 text-[13px] outline-none placeholder:text-slate-400 focus:border-primary focus:ring-2 focus:ring-primary/20"
      />
    </div>
    {#if parents.size && !q}
      {@const some = collapsed.size > 0}
      <button
        type="button"
        class="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-500 pointer-coarse:size-10 hover:bg-slate-200 hover:text-slate-900"
        onclick={() => (some ? expandAll() : collapseAll())}
        title={some ? 'Desplegar todo' : 'Plegar todo'}
        aria-label={some ? 'Desplegar todo' : 'Plegar todo'}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          {#if some}<path d="m7 15 5 5 5-5M7 9l5-5 5 5" />{:else}<path d="m7 20 5-5 5 5M7 4l5 5 5-5" />{/if}
        </svg>
      </button>
    {/if}
  </div>

  <div bind:this={listEl} class="min-h-0 flex-1 overflow-y-auto px-1.5 pb-3">
    {#if !mainOk && !rows.length}
      <p class="px-3 py-2 text-[13px] text-slate-500">No se encontró el archivo principal.</p>
    {/if}
    <div role="tree" aria-label="Títulos del documento">
      {#each rows as r, i (r.key)}
        {#if r.group}
          <p class="mt-2 truncate px-2 pb-1 text-[11px] font-semibold tracking-wide text-slate-500 uppercase" title={r.group}>{r.group}</p>
        {/if}
        <div
          role="treeitem"
          tabindex={r.key === tabKey ? 0 : -1}
          aria-level={r.depth + 1}
          aria-selected={r.key === currentKey}
          aria-expanded={r.kids ? r.open : undefined}
          aria-current={r.key === currentKey ? 'location' : undefined}
          data-key={r.key}
          title="{r.it.file}:{r.it.line}"
          class="flex cursor-pointer items-center gap-1 rounded-md py-1 pr-2 pointer-coarse:py-2.5 pointer-coarse:text-[15px] text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-primary/40 {r.key === currentKey
            ? 'bg-primary/10 text-primary'
            : 'text-slate-700 hover:bg-slate-200/70'} {r.it.level === 1 ? 'font-medium' : ''}"
          style="padding-left: {r.depth * 12 + 4}px"
          onclick={() => {
            focusKey = r.key
            onjump?.(r.it)
          }}
          onkeydown={(e) => onRowKey(e, i)}
        >
          {#if r.kids}
            <button
              type="button"
              tabindex="-1"
              class="flex size-4 shrink-0 cursor-pointer items-center justify-center rounded text-slate-400 pointer-coarse:size-6 hover:text-slate-700"
              aria-label={r.open ? 'Plegar sección' : 'Desplegar sección'}
              onclick={(e) => {
                e.stopPropagation()
                toggle(r.key)
              }}
            >
              <svg class="size-3 transition-transform {r.open ? 'rotate-90' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
            </button>
          {:else}
            <span class="size-4 shrink-0 pointer-coarse:size-6" aria-hidden="true"></span>
          {/if}
          <span class="min-w-0 flex-1 truncate">{r.it.title}</span>
          {#if r.file}
            <span class="max-w-[40%] shrink-0 truncate text-[10px] font-normal text-slate-400">{r.file}</span>
          {/if}
        </div>
      {/each}
    </div>
    {#if result && mainOk && !rows.length}
      <p class="px-3 py-2 text-[13px] text-slate-500">
        {q ? `Sin resultados para «${query.trim()}».` : 'El documento no tiene títulos.'}
      </p>
    {/if}
    {#each result?.missing ?? [] as m (m)}
      <p class="px-3 py-1 text-[12px] text-amber-700">No se pudo leer {m}</p>
    {/each}
  </div>
</div>
