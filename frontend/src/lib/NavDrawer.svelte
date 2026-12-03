<script>
  // Menú de navegación del celular (debajo de lg): panel lateral que entra desde
  // la izquierda con el usuario, las secciones, el tema y las acciones de la
  // cuenta. Esc, el fondo, la × o elegir una sección lo cierran; el foco queda
  // dentro mientras está abierto y vuelve al botón ☰ al cerrar.
  import { fade } from 'svelte/transition'
  import Logo from './Logo.svelte'
  import { session } from './session.svelte.js'
  import { theme, setTheme, THEMES } from './theme.svelte.js'
  import { pwa, install } from './offline/pwa.svelte.js'
  import { d, navIn, navOut, navItem } from './motion.js'

  let { open = false, links = [], initials = '', onclose, onpassword, onlogout } = $props()

  let panel = $state()

  const ICONS = {
    '#/': 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    '#/github': 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9',
    '#/mcp': 'M9 3v2M15 3v2M9 19v2M15 19v2M3 9h2M3 15h2M19 9h2M19 15h2M6 5h12v14H6zM10 10h4v4h-4z',
    '#/usuarios': 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  }

  function onkeydown(e) {
    if (!open) return
    if (e.key === 'Escape') {
      e.preventDefault()
      onclose?.()
    } else if (e.key === 'Tab' && panel) {
      const items = panel.querySelectorAll('button:not([disabled]), a[href]')
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
  }

  $effect(() => {
    if (!open) return
    const previous = document.activeElement
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    queueMicrotask(() => panel?.querySelector('[data-autofocus]')?.focus())
    // Al pasar a escritorio el menú deja de tener sentido.
    const wide = matchMedia('(min-width: 64rem)')
    const onwide = () => wide.matches && onclose?.()
    wide.addEventListener('change', onwide)
    return () => {
      wide.removeEventListener('change', onwide)
      document.body.style.overflow = overflow
      previous?.focus?.()
    }
  })
</script>

<svelte:window {onkeydown} />

{#if open}
  <div class="fixed inset-0 z-50 lg:hidden">
    <div
      class="absolute inset-0 bg-black/50"
      transition:fade={{ duration: d(260) }}
      onclick={() => onclose?.()}
      aria-hidden="true"
    ></div>

    <div
      bind:this={panel}
      id="menu-movil"
      role="dialog"
      aria-modal="true"
      aria-label="Menú de navegación"
      class="absolute inset-y-0 left-0 flex w-[min(19.25rem,86vw)] flex-col overflow-y-auto overscroll-contain rounded-r-2xl bg-surface shadow-2xl ring-1 ring-slate-200 pb-[env(safe-area-inset-bottom)]"
      in:navIn
      out:navOut
    >
      <div class="flex flex-col gap-3.5 rounded-tr-2xl bg-nav pt-[max(0.5rem,env(safe-area-inset-top))] pr-2 pb-5 pl-5 text-white">
        <div class="flex items-center justify-between">
          <Logo on="dark" />
          <button
            type="button"
            data-autofocus
            onclick={() => onclose?.()}
            class="flex size-11 cursor-pointer items-center justify-center rounded-xl text-white hover:bg-white/15"
            aria-label="Cerrar menú"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <div class="flex items-center gap-3" in:navItem|global={{ i: 0 }}>
          <span class="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[15px] font-bold text-primary" aria-hidden="true">{initials}</span>
          <div class="flex min-w-0 flex-col gap-0.5">
            <span class="truncate text-[15px] font-semibold">{session.user?.name}</span>
            <span class="truncate text-[13px] text-white/80">@{session.user?.username}{session.user?.email ? ` · ${session.user.email}` : ''}</span>
          </div>
        </div>
      </div>

      <nav aria-label="Secciones" class="flex flex-col gap-0.5 px-2.5 pt-3 pb-1">
        {#each links as l, i (l.href)}
          <a
            href={l.href}
            onclick={() => onclose?.()}
            aria-current={l.active ? 'page' : undefined}
            class="flex h-12 items-center gap-3.5 rounded-xl px-3.5 text-[15px] no-underline {l.active
              ? 'bg-primary-soft font-semibold text-primary hover:text-primary'
              : 'font-medium text-slate-800 hover:bg-primary-tint hover:text-slate-900'}"
            in:navItem|global={{ i: i + 1 }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={ICONS[l.href]} /></svg>
            <span class="flex-1">{l.label}</span>
            {#if l.href === '#/usuarios'}
              <span class="rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary">Admin</span>
            {/if}
          </a>
        {/each}
      </nav>

      <div class="mx-5 my-2 h-px shrink-0 bg-slate-200"></div>

      <section class="flex flex-col gap-2.5 px-5 py-2" in:navItem|global={{ i: links.length + 1 }}>
        <span id="menu-tema" class="text-xs font-semibold tracking-wide text-slate-500 uppercase">Apariencia</span>
        <div role="radiogroup" aria-labelledby="menu-tema" class="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
          {#each THEMES as t (t.key)}
            <button
              type="button"
              role="radio"
              aria-checked={theme.current === t.key}
              onclick={() => setTheme(t.key)}
              class="flex h-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-[9px] text-xs font-semibold transition-colors {theme.current === t.key
                ? 'bg-surface text-primary shadow-sm ring-1 ring-slate-200'
                : 'text-slate-500 hover:text-slate-800'}"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                {#if t.key === 'light'}
                  <circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                {:else if t.key === 'dark'}
                  <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
                {:else}
                  <circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" />
                {/if}
              </svg>
              {t.label}
            </button>
          {/each}
        </div>
      </section>

      <div class="flex-1"></div>

      <div class="flex flex-col gap-0.5 border-t border-slate-200 px-2.5 pt-2 pb-5" in:navItem|global={{ i: links.length + 2 }}>
        {#if pwa.canInstall && !pwa.installed}
          <button
            type="button"
            onclick={() => (onclose?.(), install())}
            class="flex h-12 cursor-pointer items-center gap-3.5 rounded-xl px-3.5 text-left text-[15px] font-medium text-slate-800 hover:bg-primary-tint"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></svg>
            <span class="flex-1">Instalar app</span>
            <span class="text-xs text-slate-500">sin internet</span>
          </button>
        {/if}
        <button
          type="button"
          onclick={() => onpassword?.()}
          class="flex h-12 cursor-pointer items-center gap-3.5 rounded-xl px-3.5 text-left text-[15px] font-medium text-slate-800 hover:bg-primary-tint"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z" /></svg>
          Cambiar contraseña
        </button>
        <button
          type="button"
          onclick={() => onlogout?.()}
          class="flex h-12 cursor-pointer items-center gap-3.5 rounded-xl px-3.5 text-left text-[15px] font-semibold text-red-700 hover:bg-red-50"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" /></svg>
          Cerrar sesión
        </button>
      </div>
    </div>
  </div>
{/if}
