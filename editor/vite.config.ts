import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vuetify from 'vite-plugin-vuetify'
import replace from '@rollup/plugin-replace'

const resolveDir = (relativePath: string) => fileURLToPath(new URL(relativePath, import.meta.url))
const workspaceRoot = resolveDir('..')
const withTrailingSlash = (value: string) => (value.endsWith('/') || value.endsWith('\\') ? value : `${value}/`)
const isWsl = Boolean(process.env.WSL_DISTRO_NAME || process.env.WSL_INTEROP)
const shouldUsePolling =
  process.env.CHOKIDAR_USEPOLLING != null
    ? process.env.CHOKIDAR_USEPOLLING !== '0'
    : process.platform === 'win32' || isWsl
const parsedPollingInterval = Number.parseInt(process.env.CHOKIDAR_INTERVAL ?? '300', 10)
const pollingInterval = Number.isFinite(parsedPollingInterval) && parsedPollingInterval > 0 ? parsedPollingInterval : 300

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue(), vuetify({ autoImport: true })],
  optimizeDeps: {
    // The preview imports the Cannon backend lazily after the scene snapshot arrives.
    // Pre-bundle it so late discovery cannot invalidate the URL already loaded by the page.
    include: ['cannon-es'],
  },
  worker: {
    format: 'es',
  },
  resolve: {
    alias: [
      {
        find: '@',
        replacement: resolveDir('./src'),
      },
      {
        find: '@schema',
        replacement: resolveDir('../schema'),
      },
      {
        find: /^@harmony\/utils$/,
        replacement: resolveDir('../utils/src/index.ts'),
      },
      {
        find: /^@harmony\/utils\/(.*)$/,
        replacement: `${resolveDir('../utils/src')}/$1`,
      },
      {
        find: '@harmony/physics-core',
        replacement: resolveDir('../physics-core/src'),
      },
      {
        find: '@harmony/physics-ammo',
        replacement: resolveDir('../physics-ammo/src'),
      },
      {
        find: '@harmony/physics-cannon',
        replacement: resolveDir('../physics-cannon/src'),
      },
      {
        find: '@harmony/physics-bridge',
        replacement: resolveDir('../physics-bridge/src'),
      },
      {
        find: '@harmony/physics-bridge/physicsBackendBridge',
        replacement: resolveDir('../physics-bridge/src/physicsBackendBridge.ts'),
      },
      {
        find: '@harmony/physics-bridge/web',
        replacement: resolveDir('../physics-bridge/src/web.ts'),
      },
      {
        find: '@harmony/physics-bridge/wechat',
        replacement: resolveDir('../physics-bridge/src/wechat.ts'),
      },
      {
        find: '@three-examples',
        replacement: withTrailingSlash(resolveDir('./node_modules/three/examples/jsm/')),
      },
      {
        find: /^three\/examples\/jsm\//,
        replacement: withTrailingSlash(resolveDir('./node_modules/three/examples/jsm/')),
      },
      {
        find: /^three\/addons\//,
        replacement: withTrailingSlash(resolveDir('./node_modules/three/examples/jsm/')),
      },
      {
        find: /^three$/,
        replacement: resolveDir('./node_modules/three'),
      },
    ],
  },
  build: {
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('/node_modules/three/examples') || id.includes('/node_modules/three/examples/')) return 'vendor_three_examples'
            if (id.includes('/node_modules/three') || id.includes('/node_modules/three/')) return 'vendor_three'
            if (id.includes('/schema/') || id.includes('/home/sky/harmony/schema')) return 'vendor_schema'
            if (id.includes('/node_modules/vuetify') || id.includes('/node_modules/@vuetify')) return 'vendor_vuetify'
            if (id.includes('/node_modules/@harmony') || id.includes('/node_modules/../schema')) return 'vendor_schema'
            if (id.includes('/physics-ammo/vendor/') || id.includes('/node_modules/@harmony/physics-ammo')) return 'vendor_physics_ammo'
            if (id.includes('/node_modules/cannon-es')) return 'vendor_physics_cannon'
            return 'vendor'
          }
        },
      },
      plugins: [
        replace({
          include: ['**/node_modules/three-mesh-bvh/**'],
          preventAssignment: true,
          values: { '/* @__PURE__ */': '' },
          delimiters: ['', ''],
        }),
      ],
    },
  },
  server: {
    port: 8088,
    fs: {
      // Vite aliases editor dependencies to sibling workspace packages.
      allow: [workspaceRoot],
    },
    watch: {
      usePolling: shouldUsePolling,
      interval: pollingInterval,
    },
    sourcemapIgnoreList: false,
  },
})
