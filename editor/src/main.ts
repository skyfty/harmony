import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import vuetify from './utils/vuetify'
import { createPersistedStatePlugin } from './utils/piniaPersist'
import { useAuthStore } from '@/stores/authStore'
import { useSceneStore } from '@/stores/sceneStore'
import { configureGaussianSplatRuntimeFetch } from '@schema/gaussianSplatRuntime'
import { createEditorGaussianSplatRuntimeFetch } from '@/utils/gaussianSplatRuntimeFetch'
import './style.css'
import VueViewer from 'v-viewer'
import 'viewerjs/dist/viewer.css'
import { configureScenerySharedWorkers } from './workers/sceneryWorkerBootstrap'

async function preloadRuntimeConfig() {
	try {
		const resp = await fetch('/config/app-config.json', { cache: 'no-cache' })
		if (resp.ok) {
			const cfg = await resp.json().catch(() => null)
			if (cfg && typeof cfg === 'object') {
				;(window as any).__HARMONY_RUNTIME_CONFIG__ = cfg
			}
		}
	} catch (err) {
		console.warn('[editor] runtime config not found, fallback to env', err)
	}
}


configureScenerySharedWorkers()


;(async () => {
	try {
		await preloadRuntimeConfig()
	} catch (err) {
		console.warn('[editor] runtime config preload failed', err)
	}

	const app = createApp(App)
	const pinia = createPinia()
	pinia.use(createPersistedStatePlugin({ keyPrefix: 'harmony' }))

	app.use(pinia)
	app.use(router)
	app.use(vuetify)
	app.use(VueViewer)

	const authStore = useAuthStore(pinia)
	const sceneStore = useSceneStore(pinia)
	await authStore.initialize()
	configureGaussianSplatRuntimeFetch(
		createEditorGaussianSplatRuntimeFetch({}),
		{ resolvePublicConfigUrl: (assetId) => sceneStore.getAsset(assetId)?.downloadUrl },
	)


	// Disable browser right-click context menu everywhere inside the editor
	// but allow it on inputs, textareas, selects, contenteditable, or elements
	// explicitly opt-in via `data-allow-contextmenu`.
	document.addEventListener('contextmenu', (e: Event) => {
		const ev = e as MouseEvent
		const composedPath = (ev.composedPath && ev.composedPath()) || []
		const nodes: any[] = composedPath.length ? composedPath : [ev.target]

		for (const node of nodes) {
			if (!(node instanceof Element)) continue
			if (node.matches && node.matches('input, textarea, select')) return
			const ce = node.getAttribute && node.getAttribute('contenteditable')
			if (ce === '' || ce === 'true') return
			if (node.closest && node.closest('[data-allow-contextmenu]')) return
		}

		e.preventDefault()
	})

	app.mount('#app')

})()
