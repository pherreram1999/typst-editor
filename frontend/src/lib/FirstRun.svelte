<script>
  // Primera vez en este equipo: pantalla de carga mientras el service worker
  // guarda todos los archivos de la app (incluido el compilador de Typst de
  // ~30 MB) para que funcione sin conexión. Se puede continuar sin esperar:
  // el guardado sigue en segundo plano (AppNotices muestra el avance).
  import { fade } from 'svelte/transition'
  import Logo from './Logo.svelte'
  import { pwa, skipFirstRun } from './offline/pwa.svelte.js'
  import { network } from './offline/network.svelte.js'

  const o = $derived(pwa.offline)
  const pct = $derived(o.total ? Math.min(100, Math.round((o.done / o.total) * 100)) : 0)
  const mb = (n) => (n / 1e6).toLocaleString('es-MX', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

  // Al terminar se muestra «Lista» un momento y se cierra.
  let closing = $state(false)
  $effect(() => {
    if (!o.ready || closing) return
    closing = true
    setTimeout(() => (pwa.firstRun = false), 900)
  })
</script>

{#if pwa.firstRun}
  <div class="fixed inset-0 z-[100] flex items-center justify-center bg-slate-50 px-6" out:fade={{ duration: 250 }} role="dialog" aria-modal="true" aria-labelledby="firstrun-title">
    <div class="flex w-full max-w-md flex-col items-center text-center">
      <Logo size="lg" />
      <h1 id="firstrun-title" class="mt-8 text-lg font-semibold text-slate-900">
        {o.ready ? 'Todo listo' : 'Preparando la app'}
      </h1>
      <p class="mt-2 text-sm text-slate-600">
        {#if o.ready}
          La app quedó guardada en este equipo: funciona aunque se caiga la conexión.
        {:else}
          Estamos guardando los archivos de la app en este equipo para que puedas seguir escribiendo aunque se caiga la conexión. Solo pasa la primera vez.
        {/if}
      </p>

      <div class="mt-6 w-full">
        <div
          class="h-2 w-full overflow-hidden rounded-full bg-slate-200"
          role="progressbar"
          aria-label="Archivos de la app guardados"
          aria-valuemin="0"
          aria-valuemax="100"
          aria-valuenow={o.total ? pct : undefined}
        >
          {#if o.total}
            <div class="h-full rounded-full bg-primary transition-[width] duration-300" style="width: {pct}%"></div>
          {:else}
            <div class="indeterminate h-full w-1/3 rounded-full bg-primary"></div>
          {/if}
        </div>
        <div class="mt-2 flex justify-between text-xs text-slate-500 tabular-nums">
          {#if o.total}
            <span>{mb(o.done)} de {mb(o.total)} MB</span>
            <span>{pct} %</span>
          {:else}
            <span>Iniciando…</span>
          {/if}
        </div>
      </div>

      {#if !network.online}
        <p class="mt-4 text-xs text-amber-700">Sin conexión: la descarga seguirá cuando vuelva la red.</p>
      {/if}

      {#if !o.ready}
        <button type="button" class="btn-secondary btn-sm mt-8" onclick={skipFirstRun}>Continuar sin esperar</button>
        <p class="mt-2 text-xs text-slate-400">La descarga seguirá en segundo plano.</p>
      {/if}
    </div>
  </div>
{/if}

<style>
  .indeterminate {
    animation: slide 1.2s ease-in-out infinite;
  }
  @keyframes slide {
    from {
      transform: translateX(-100%);
    }
    to {
      transform: translateX(300%);
    }
  }
</style>
