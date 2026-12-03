<script>
  // Avisos globales de la app: sugerencia de instalarla (PWA), versión nueva
  // disponible y estado sin conexión (fuera del editor, que muestra el suyo).
  import { fly } from 'svelte/transition'
  import { pwa, install, dismissInstall } from './offline/pwa.svelte.js'
  import { network } from './offline/network.svelte.js'
  import { session } from './session.svelte.js'

  let { path = '/' } = $props()

  const inProject = $derived(/^\/(p|r|i)\//.test(path))
  // La sugerencia aparece tras unos segundos de uso, no al abrir.
  let ripe = $state(false)
  setTimeout(() => (ripe = true), 8000)
  const showInstall = $derived(
    ripe && !!session.user && !session.guest && !inProject && !pwa.installed && !pwa.dismissed && (pwa.canInstall || pwa.iosHint),
  )
</script>

{#if showInstall}
  <div
    class="fixed right-4 bottom-4 z-40 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-slate-200 bg-surface p-4 shadow-xl"
    role="dialog"
    aria-label="Instalar la aplicación"
    transition:fly={{ y: 16, duration: 200 }}
  >
    <div class="flex gap-3">
      <img src="/icons/icon-192.png" alt="" class="size-10 shrink-0 rounded-lg" />
      <div class="min-w-0 text-sm">
        <p class="font-semibold text-slate-900">Instala nullpointer writer</p>
        {#if pwa.canInstall}
          <p class="mt-0.5 text-slate-600">Ábrelo como una app, en su propia ventana, y sigue escribiendo aunque te quedes sin internet.</p>
        {:else}
          <p class="mt-0.5 text-slate-600">
            En Safari, toca <strong>Compartir</strong> y luego <strong>Añadir a pantalla de inicio</strong> para usarlo como una app, también sin internet.
          </p>
        {/if}
      </div>
    </div>
    <div class="mt-3 flex justify-end gap-2">
      <button type="button" class="btn-secondary btn-sm" onclick={dismissInstall}>Ahora no</button>
      {#if pwa.canInstall}
        <button type="button" class="btn-primary btn-sm" onclick={install}>Instalar</button>
      {/if}
    </div>
  </div>
{/if}

{#if !pwa.firstRun && pwa.offline.total && !pwa.offline.ready && network.online && !/^\/(p|r|i)\//.test(path)}
  <!-- Tras «Continuar sin esperar»: la app se sigue guardando en segundo plano. -->
  <div class="fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-full bg-surface px-3 py-1.5 text-xs text-slate-600 shadow ring-1 ring-slate-200" role="status">
    <span class="size-2 animate-pulse rounded-full bg-primary"></span>
    Guardando la app para usarla sin conexión… {Math.round((pwa.offline.done / pwa.offline.total) * 100)} %
  </div>
{/if}

{#if pwa.updated}
  <div
    class="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-lg bg-nav px-4 py-2.5 text-sm text-white shadow-lg"
    role="status"
    transition:fly={{ y: 16, duration: 200 }}
  >
    Hay una versión nueva de la app.
    <button type="button" class="cursor-pointer font-semibold text-sky-300 hover:underline" onclick={() => location.reload()}>Recargar</button>
  </div>
{/if}

{#if !network.online && !/^\/p\//.test(path)}
  <div
    class="fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-full bg-amber-100 px-3 py-1.5 text-xs font-medium text-amber-900 shadow"
    role="status"
    transition:fly={{ y: 16, duration: 200 }}
  >
    <span class="size-2 rounded-full bg-amber-500"></span>
    Sin conexión: se muestra lo último guardado en este equipo
  </div>
{/if}
