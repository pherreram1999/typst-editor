import { mount } from 'svelte'
import './app.css'
import App from './App.svelte'
import './lib/preferences.svelte.js' // tamaño de letra del editor y demás preferencias de la cuenta
import { setupPWA } from './lib/offline/pwa.svelte.js'

setupPWA()

export default mount(App, { target: document.getElementById('app') })
