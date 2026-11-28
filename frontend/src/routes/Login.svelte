<script>
  import Logo from '../lib/Logo.svelte'
  import { onMount } from 'svelte'
  import { api, authConfig, forgotPassword } from '../lib/api.js'

  let username = $state('')
  let password = $state('')
  let showPassword = $state(false)
  let error = $state('')
  let loading = $state(false)
  // «¿Olvidaste tu contraseña?»: solo si el servidor puede enviar correos.
  let mailEnabled = $state(false)
  let forgot = $state(false)
  let forgotSent = $state('')

  onMount(() => {
    authConfig().then((c) => (mailEnabled = c.mail_enabled), () => {})
  })

  async function sendForgot(e) {
    e.preventDefault()
    error = ''
    loading = true
    try {
      await forgotPassword(username.trim())
      forgotSent = 'Si existe una cuenta con ese usuario o correo, te enviamos un enlace para elegir tu contraseña. Revisa tu bandeja de entrada (y el correo no deseado).'
    } catch (err) {
      error = err.message
    } finally {
      loading = false
    }
  }

  function toggleForgot() {
    forgot = !forgot
    forgotSent = ''
    error = ''
  }

  // Efecto del panel: el movimiento solo cambia variables CSS (a lo sumo una vez
  // por cuadro), sin estado de Svelte ni layout; las transiciones CSS suavizan.
  let panel
  let frame = 0
  let last = null

  function move(e) {
    if (e.pointerType !== 'mouse') return
    last = e
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      const r = panel.getBoundingClientRect()
      const x = last.clientX - r.left
      const y = last.clientY - r.top
      const s = panel.style
      s.setProperty('--mx', `${x}px`)
      s.setProperty('--my', `${y}px`)
      s.setProperty('--dx', ((x / r.width) * 2 - 1).toFixed(3))
      s.setProperty('--dy', ((y / r.height) * 2 - 1).toFixed(3))
      s.setProperty('--o', '1')
    })
  }

  function leave() {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    const s = panel.style
    s.setProperty('--o', '0')
    s.setProperty('--dx', '0')
    s.setProperty('--dy', '0')
  }

  onMount(() => () => frame && cancelAnimationFrame(frame))

  async function submit(e) {
    e.preventDefault()
    error = ''
    loading = true
    try {
      // La guarda de rutas de App.svelte lleva a #/ o a donde se estaba (p. ej.
      // la autorización de una aplicación).
      await api.login(username, password)
    } catch (err) {
      error = err.message
    } finally {
      loading = false
    }
  }
</script>

<!--
  Celular: franja de color compacta arriba y el formulario como una hoja que
  sube sobre ella, visible sin desplazarse y con controles táctiles grandes.
  Desde md: dos columnas (panel de bienvenida | tarjeta). En el panel, una
  retícula de puntos se ilumina bajo el cursor, la tarjeta de código se desplaza
  un poco en sentido contrario y el asterisco del logotipo lo sigue.
-->
<div class="flex min-h-dvh flex-col bg-primary md:flex-row md:bg-slate-50">
  <aside
    bind:this={panel}
    onpointermove={move}
    onpointerleave={leave}
    class="panel relative flex shrink-0 flex-col gap-7 overflow-hidden px-6 pt-[calc(env(safe-area-inset-top)+1.75rem)] pb-12 text-white
      md:flex-[1_1_480px] md:justify-between md:gap-8 md:p-12"
  >
    <div class="dots" aria-hidden="true"></div>
    <div class="dots lit" aria-hidden="true"></div>
    <div class="glow" aria-hidden="true"></div>

    <div class="relative flex items-center gap-3">
      <Logo on="dark" size="lg" />
    </div>

    <div class="relative hidden justify-center py-6 md:flex" aria-hidden="true">
      <div class="drift w-full max-w-[440px] overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04]">
        <div class="flex items-center gap-2 border-b border-white/[0.08] px-4 py-3 font-mono text-xs text-white/60">
          <span class="size-2 rounded-full bg-[var(--lg-lit)]"></span>
          <span>capitulos/intro.typ</span>
          <span class="ml-auto flex gap-1.5">
            <span class="avatar bg-[var(--lg-peer)]">A</span>
            <span class="avatar bg-[var(--lg-peer2)]">L</span>
          </span>
        </div>
        <div class="flex flex-col px-[22px] pt-5 pb-6 font-mono text-[13.5px] leading-[1.85] text-white/75">
          <div><span class="kw">#set</span> <span class="fn">text</span>(lang: <span class="str">"es"</span>)</div>
          <div class="h-2.5"></div>
          <div class="font-medium text-white"><span class="fn">=</span> Introducción</div>
          <div class="relative">Este capítulo presenta el<span class="peer"><span class="peer-caret"></span><span class="peer-name">Ana</span></span></div>
          <div>problema y la *pregunta* de</div>
          <div>investigación <span class="ref">@tesis2025</span>.<span class="caret"></span></div>
        </div>
      </div>
    </div>

    <div class="relative flex max-w-md flex-col gap-2 md:gap-3">
      <p class="text-[28px] leading-tight font-bold tracking-tight md:text-[32px] md:font-semibold">Escribe en Typst, en equipo.</p>
      <p class="text-[15px] leading-relaxed text-white/75 md:text-base">
        Edición en tiempo real, vista previa al instante y el PDF listo cuando lo necesites.
      </p>
      <span class="mt-4 hidden text-[13px] text-white/50 md:block">© {new Date().getFullYear()} nullpointer</span>
    </div>
  </aside>

  <main
    class="-mt-6 flex flex-1 flex-col rounded-t-3xl bg-slate-50 px-6 pt-8 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]
      md:mt-0 md:flex-[999_1_480px] md:items-center md:justify-center md:rounded-none md:px-4 md:py-12"
  >
    <form
      onsubmit={forgot ? sendForgot : submit}
      class="mx-auto flex w-full max-w-sm flex-col gap-5 md:mx-0 md:rounded-xl md:border md:border-slate-200
        md:bg-surface md:p-8 md:shadow-sm"
    >
      <div class="flex flex-col gap-1">
        <h1 class="text-[22px] font-bold">{forgot ? 'Recuperar el acceso' : 'Iniciar sesión'}</h1>
        <p class="text-sm text-slate-600">
          {forgot
            ? 'Te enviaremos un enlace para elegir una contraseña nueva (o definirla, si aún no lo has hecho).'
            : 'Ingresa tu usuario o correo y tu contraseña.'}
        </p>
      </div>

      {#if error}
        <div class="alert-error" role="alert">{error}</div>
      {/if}

      <div class="flex flex-col gap-1.5">
        <label for="lg-user" class="label">Usuario o correo</label>
        <input id="lg-user" class="input max-md:h-12" type="text" autocomplete="username" autocapitalize="none"
          autocorrect="off" spellcheck="false" enterkeyhint="next" required bind:value={username} />
      </div>
      {#if forgot}
        {#if forgotSent}<div class="alert-info" role="status">{forgotSent}</div>{/if}
        <button type="submit" class="btn-primary mt-1 max-md:h-12 max-md:text-base" disabled={loading}>
          {loading ? 'Enviando…' : 'Enviarme el enlace'}
        </button>
        <button type="button" class="cursor-pointer text-sm text-primary hover:underline" onclick={toggleForgot}>Volver a iniciar sesión</button>
      {:else}
      <div class="flex flex-col gap-1.5">
        <div class="flex items-baseline justify-between gap-2">
          <label for="lg-pass" class="label">Contraseña</label>
          {#if mailEnabled}
            <button type="button" class="cursor-pointer text-xs text-primary hover:underline" onclick={toggleForgot}>¿Olvidaste tu contraseña?</button>
          {/if}
        </div>
        <div class="relative">
          <input id="lg-pass" class="input pr-12 max-md:h-12" type={showPassword ? 'text' : 'password'}
            autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false"
            enterkeyhint="go" required bind:value={password} />
          <button
            type="button"
            class="absolute inset-y-0 right-0 flex w-12 cursor-pointer items-center justify-center rounded-r-lg
              text-slate-500 hover:text-slate-900 focus-visible:text-primary focus-visible:outline-none"
            aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
            aria-pressed={showPassword}
            onclick={() => (showPassword = !showPassword)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
              stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              {#if showPassword}
                <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                <path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                <path d="M2 2l20 20" />
              {:else}
                <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                <circle cx="12" cy="12" r="3" />
              {/if}
            </svg>
          </button>
        </div>
      </div>
      <button type="submit" class="btn-primary mt-1 max-md:h-12 max-md:text-base" disabled={loading}>
        {loading ? 'Entrando…' : 'Entrar'}
      </button>
      <p class="text-center text-xs text-slate-500">
        ¿Te crearon una cuenta? Define tu contraseña con el enlace que recibiste por correo{mailEnabled ? ' o pídelo de nuevo con «¿Olvidaste tu contraseña?»' : ''}.
      </p>
      {/if}
    </form>

    <span class="mt-auto pt-10 text-center text-[13px] text-slate-500 md:hidden">
      © {new Date().getFullYear()} nullpointer
    </span>
  </main>
</div>

<style>
  /* Colores del panel por tema (el panel siempre es oscuro: texto blanco). */
  .panel {
    --mx: 50%;
    --my: 50%;
    --dx: 0;
    --dy: 0;
    --o: 0;
    --lg-ink: #0d1838;
    --lg-dot: rgb(255 255 255 / 0.09);
    --lg-lit: #93c5fd;
    --lg-glow: rgb(96 140 247 / 0.16);
    --lg-kw: #f0abfc;
    --lg-fn: #93c5fd;
    --lg-str: #86efac;
    --lg-ref: #fcd34d;
    --lg-peer: #f59e0b;
    --lg-peer2: #34d399;
    background: var(--lg-ink);
  }
  :global(html[data-theme='dark']) .panel {
    --lg-ink: #0b1220;
    --lg-dot: rgb(255 255 255 / 0.07);
    --lg-lit: #8fb8ff;
    --lg-glow: rgb(79 143 247 / 0.14);
  }
  :global(html[data-theme='solarized']) .panel {
    --lg-ink: #002b36;
    --lg-dot: rgb(147 161 161 / 0.16);
    --lg-lit: #2aa198;
    --lg-glow: rgb(38 139 210 / 0.16);
    --lg-kw: #d33682;
    --lg-fn: #268bd2;
    --lg-str: #859900;
    --lg-ref: #b58900;
    --lg-peer: #cb4b16;
    --lg-peer2: #2aa198;
  }

  .dots {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background-image: radial-gradient(var(--lg-dot) 1px, transparent 1.5px);
    background-size: 22px 22px;
  }
  .lit {
    background-image: radial-gradient(var(--lg-lit) 1.1px, transparent 1.7px);
    mask-image: radial-gradient(260px circle at var(--mx) var(--my), #000, rgb(0 0 0 / 0.35) 45%, transparent 72%);
    opacity: var(--o);
    transition: opacity 0.6s ease;
  }
  .glow {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: radial-gradient(420px circle at var(--mx) var(--my), var(--lg-glow), transparent 70%);
    opacity: var(--o);
    transition: opacity 0.6s ease;
  }
  .drift {
    box-shadow: 0 30px 60px -30px rgb(0 0 0 / 0.6);
    transform: translate3d(calc(var(--dx) * -14px), calc(var(--dy) * -10px), 0) rotate(calc(var(--dx) * -1.2deg));
    transition: transform 0.9s cubic-bezier(0.2, 0.7, 0.2, 1);
  }
  .panel :global(.mark) {
    transform-box: fill-box;
    transform-origin: center;
    transform: rotate(calc(var(--dx) * 40deg + var(--dy) * 15deg));
    transition: transform 0.9s cubic-bezier(0.2, 0.7, 0.2, 1);
  }

  .kw { color: var(--lg-kw); }
  .fn { color: var(--lg-fn); }
  .str { color: var(--lg-str); }
  .ref { color: var(--lg-ref); }
  .avatar {
    display: inline-flex;
    width: 18px;
    height: 18px;
    align-items: center;
    justify-content: center;
    border-radius: 9999px;
    font-family: var(--font-sans);
    font-size: 10px;
    font-weight: 600;
    color: #111;
  }
  .caret {
    display: inline-block;
    width: 2px;
    height: 17px;
    margin-left: 1px;
    vertical-align: -3px;
    background: var(--lg-lit);
    animation: blink 1.1s steps(1) infinite;
  }
  .peer {
    position: absolute;
    top: 3px;
    left: 0;
    display: inline-flex;
    flex-direction: column;
    animation: peer 9s ease-in-out infinite;
  }
  .peer-caret {
    width: 2px;
    height: 18px;
    background: var(--lg-peer);
  }
  .peer-name {
    margin-top: -30px;
    margin-left: 2px;
    padding: 1px 5px;
    border-radius: 3px 3px 3px 0;
    background: var(--lg-peer);
    font-family: var(--font-sans);
    font-size: 10px;
    font-weight: 600;
    color: #111;
  }
  @keyframes blink {
    50% { opacity: 0; }
  }
  @keyframes peer {
    0%, 100% { transform: translateX(0); }
    45%, 60% { transform: translateX(118px); }
  }

  @media (prefers-reduced-motion: reduce) {
    .drift,
    .panel :global(.mark) {
      transition: none;
      transform: none;
    }
    .caret,
    .peer {
      animation: none;
    }
    .lit,
    .glow {
      display: none;
    }
  }
  @media (hover: none) {
    .lit,
    .glow {
      display: none;
    }
  }
</style>
