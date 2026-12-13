import { fileURLToPath, URL } from 'node:url';
import { createRequire } from 'node:module';
import { defineConfig, type PluginOption } from 'vite';
import uni from '@dcloudio/vite-plugin-uni';
import bundleOptimizer from '@uni-ku/bundle-optimizer';
import threePlatformAdapter from '@minisheep/three-platform-adapter/plugin';
import { emitMpWorkerAssetPlugin, emitMpWorkerBundlePlugin, toCustomChunkPlugin } from '@harmony/tools/vite';
import glsl from 'vite-plugin-glsl';
import { visualizer } from 'rollup-plugin-visualizer';
import {
  createScenerySchemaRuntimeVitePlugin,
  isScenerySchemaAggregatorVirtualId,
  isScenerySchemaRuntimeVirtualId,
} from '../scripts/scenery-schema-runtime-vite';

// https://vitejs.dev/config/
const uniPlatform = process.env.UNI_PLATFORM;
const isMp = uniPlatform?.startsWith('mp-');
const useWorkspaceSourceForH5 = !isMp;
const buildTarget = isMp ? 'es2018' : 'es2020';
// mp-weixin caps preview / real-device-debug packages at 4 MB (`bigPackageSizeSupport`).
// The scenery subpackage carries three.js plus the schema runtime, which is ~6.4 MB when
// the development build is left unminified; the devtools upload then fails with
// "代码包大小超过限制,subpackage /pages/scenery/ ... exceed max limit 4096KB". Minifying the
// dev build keeps that subpackage around 3.4 MB. Set HARMONY_MP_DEV_MINIFY=0 to opt back
// into readable (but oversized) development output.
const minifyMpDev =
  isMp && process.env.NODE_ENV !== 'production' && process.env.HARMONY_MP_DEV_MINIFY !== '0';
const isMpProduction = isMp && process.env.NODE_ENV === 'production';
const enableSceneryCannonDebugger = process.env.NODE_ENV !== 'production';
const sceneOptimizerExcludes = [
  '@harmony/schema',
  '@harmony/schema/',
  '@harmony/schema-source',
  '@harmony/schema-source/',
  'three',
  'three/examples',
  'three-mesh-bvh',
  'polygon-clipping',
  '@msgpack/msgpack',
  'robust-predicates',
  'splaytree',
  'fflate',
  'cannon-es',
  '@vladkrutenyuk/cannon-es-debugger-pro',
  '@minisheep/three-platform-adapter',
];

const rawVueRuntimeAlias = isMp
  ? '@dcloudio/uni-mp-vue/dist-x/vue.runtime.esm.js'
  : '@dcloudio/uni-h5-vue/dist-x/vue.runtime.esm.js';
const repoRootPath = fileURLToPath(new URL('..', import.meta.url)).replaceAll('\\', '/');
const scenerySourcePath = fileURLToPath(new URL('../scenery', import.meta.url)).replaceAll('\\', '/');
const schemaSourcePath = fileURLToPath(new URL('../schema', import.meta.url)).replaceAll('\\', '/');
const physicsCoreSourcePath = fileURLToPath(new URL('../physics-core/src', import.meta.url)).replaceAll('\\', '/');
const physicsCannonSourcePath = fileURLToPath(new URL('../physics-cannon/src', import.meta.url)).replaceAll('\\', '/');
const sceneryPhysicsBridgeSourcePath = fileURLToPath(new URL('../physics-bridge/src', import.meta.url)).replaceAll('\\', '/');
const utilsSrcPath = fileURLToPath(new URL('../utils/src', import.meta.url)).replaceAll('\\', '/');
const appThreeRootPath = fileURLToPath(new URL('./node_modules/three', import.meta.url)).replaceAll('\\', '/');
const appThreeExamplesPath = fileURLToPath(new URL('./node_modules/three/examples', import.meta.url)).replaceAll('\\', '/');
const appThreeMeshBvhPath = fileURLToPath(new URL('./node_modules/three-mesh-bvh', import.meta.url)).replaceAll('\\', '/');
const eventTargetShimPath = fileURLToPath(new URL('./node_modules/event-target-shim/index.mjs', import.meta.url)).replaceAll('\\', '/');
// The linked scenery package's nested node_modules is not addressable through
// Vite with preserveSymlinks enabled, so resolve its browser ESM entry here.
const fflatePath = fileURLToPath(new URL('./node_modules/fflate/esm/browser.js', import.meta.url)).replaceAll('\\', '/');
const webStreamsPolyfillPath = fileURLToPath(new URL('./node_modules/web-streams-polyfill/dist/polyfill.mjs', import.meta.url)).replaceAll('\\', '/');
const schemaMirrorPath = fileURLToPath(new URL('./src/pages/scenery/schema', import.meta.url)).replaceAll('\\', '/');
const physicsCoreMirrorPath = fileURLToPath(new URL('./src/pages/scenery/physics-core', import.meta.url)).replaceAll('\\', '/');
const sceneryPhysicsBridgeMirrorPath = fileURLToPath(new URL('./src/pages/scenery/physics-bridge', import.meta.url)).replaceAll('\\', '/');
const scenerySchemaSubpackage = 'pages/scenery-schema';
const scenerySchemaChunk = `${scenerySchemaSubpackage}/chunks/schema`;
const scenerySchemaRuntimeChunk = 'pages/scenery/common/schemaRuntimeFacade';
const sceneryThreeChunk = 'common/vendor-three';
const sceneryThreeExamplesChunk = 'common/vendor-three-examples';
const sceneryThreeAdapterChunk = 'common/vendor-three-adapter';
const sharedPhysicsCoreChunk = 'common/physics-core';
const _require = createRequire(import.meta.url);
let vueRuntimeAlias: string;
try {
  vueRuntimeAlias = _require.resolve(rawVueRuntimeAlias);
} catch {
  vueRuntimeAlias = 'vue';
}

const isWsl = Boolean(process.env.WSL_DISTRO_NAME || process.env.WSL_INTEROP);
const shouldUsePolling =
  process.env.CHOKIDAR_USEPOLLING != null
    ? process.env.CHOKIDAR_USEPOLLING !== '0'
    : process.platform === 'win32' || isWsl;
const parsedPollingInterval = Number.parseInt(process.env.CHOKIDAR_INTERVAL ?? '300', 10);
const pollingInterval =
  Number.isFinite(parsedPollingInterval) && parsedPollingInterval > 0
    ? parsedPollingInterval
    : 300;

function resolveAssetFileName(assetInfo: { name?: string }): string | undefined {
  if (!isMp) {
    return undefined;
  }
  const normalizedName = assetInfo.name?.replaceAll('\\', '/') ?? '';
  if (normalizedName.includes('ammo.wasm')) {
    return 'pages/physics-ammo/vendor/[name].[hash][extname]';
  }
  return undefined;
}

function resolveSceneryChunkGroup(normalizedId: string): string | undefined {
  // Keep the core three runtime and the adapter/runtime overrides in distinct chunks.
  // Only the platform-specific entry points should land in the adapter chunk.
  if (normalizedId.includes('/node_modules/three/build/')) {
    return sceneryThreeChunk;
  }
  if (normalizedId.includes('/node_modules/three/examples/jsm/')) {
    return sceneryThreeExamplesChunk;
  }
  if (normalizedId.includes('/node_modules/three-mesh-bvh/')) {
    return sceneryThreeChunk;
  }
  if (normalizedId.includes('/node_modules/@minisheep/three-platform-adapter/')) {
    return sceneryThreeAdapterChunk;
  }
  if (normalizedId.includes('/src/pages/scenery/schema/')) {
    return scenerySchemaChunk;
  }
  if (
    normalizedId.includes('/schema/')
    && !normalizedId.includes('/schema/dist/physicsBackendBridge.js')
    && !normalizedId.includes('/schema/dist/physicsBackendTypes.js')
    && !normalizedId.includes('/schema/dist/physicsBodySync.js')
    && !normalizedId.includes('/schema/dist/physicsBridgeVehicleInputSync.js')
    && !normalizedId.includes('/schema/dist/physicsRuntimeBridge.js')
    && !normalizedId.includes('/schema/dist/physicsEngine.js')
    && !normalizedId.includes('/schema/dist/physicsShapeResolvers.js')
  ) {
    return scenerySchemaChunk;
  }
  return undefined;
}

function isThreePlatformAdapterDep(normalizedId: string): boolean {
  return normalizedId.includes('@minisheep/three-platform-adapter');
}

function resolveManualChunk(id: string): string | undefined {
  if (!isMp) {
    return undefined;
  }

  const normalizedId = id.replaceAll('\\', '/');
  if (isScenerySchemaAggregatorVirtualId(normalizedId)) {
    return scenerySchemaChunk;
  }
  if (isScenerySchemaRuntimeVirtualId(normalizedId)) {
    return scenerySchemaRuntimeChunk;
  }
  if (normalizedId.includes('/.vite/deps/')) {
    if (
      normalizedId.includes('schema')
      || normalizedId.includes('three')
      || normalizedId.includes('physics-bridge')
      || normalizedId.includes('three-mesh-bvh')
      || normalizedId.includes('polygon-clipping')
      || normalizedId.includes('@msgpack/msgpack')
      || normalizedId.includes('robust-predicates')
      || normalizedId.includes('splaytree')
      || normalizedId.includes('fflate')
      || normalizedId.includes('@minisheep/three-platform-adapter')
      || normalizedId.includes('physics-ammo/vendor')
      || normalizedId.includes('cannon-es')
      || (enableSceneryCannonDebugger && normalizedId.includes('@vladkrutenyuk/cannon-es-debugger-pro'))
    ) {
      if (normalizedId.includes('physics-ammo/vendor')) {
        return 'pages/physics-ammo/common/vendor';
      }
      if (normalizedId.includes('cannon-es')) {
        return 'pages/physics-cannon/common/vendor';
      }
      if (normalizedId.includes('schema')) {
        return scenerySchemaChunk;
      }
      if (
        normalizedId.includes('three/examples/jsm')
        || normalizedId.includes('three-mesh-bvh')
        || isThreePlatformAdapterDep(normalizedId)
        || normalizedId.includes('three')
        || (enableSceneryCannonDebugger && normalizedId.includes('@vladkrutenyuk/cannon-es-debugger-pro'))
      ) {
        return resolveSceneryChunkGroup(normalizedId) ?? (
          isThreePlatformAdapterDep(normalizedId) ? sceneryThreeAdapterChunk : sceneryThreeChunk
        );
      }
      return resolveSceneryChunkGroup(normalizedId) ?? 'pages/scenery/common/vendor';
    }
  }

  if (
    normalizedId.includes('/node_modules/vue/')
    || normalizedId.includes('/node_modules/@vue/')
    || normalizedId.includes('/node_modules/@dcloudio/')
    || normalizedId.includes('/node_modules/@minisheep/mini-program-polyfill-core/')
    || normalizedId.includes('/node_modules/@minisheep/mini-program-polyfill/')
    || normalizedId.includes('/node_modules/event-target-shim/')
  ) {
    return 'common/vendor';
  }

  const sceneryChunkGroup = resolveSceneryChunkGroup(normalizedId);
  if (sceneryChunkGroup) {
    return sceneryChunkGroup;
  }

  if (normalizedId.includes('/src/pages/scenery/physics-core/')) {
    return sharedPhysicsCoreChunk;
  }
  if (normalizedId.includes('/src/pages/scenery/physics-bridge/')) {
    return 'common/physics-bridge';
  }

  if (
    normalizedId.includes('/src/pages/scenery/three/')
    || normalizedId.includes('/src/pages/scenery/three-mesh-bvh/')
    || normalizedId.includes('/src/pages/scenery/three-platform-adapter/')
    || normalizedId.includes('/node_modules/three/')
    || normalizedId.includes('/node_modules/three/examples/jsm/')
    || normalizedId.includes('/node_modules/three-mesh-bvh/')
    || normalizedId.includes('/node_modules/@minisheep/three-platform-adapter/')
  ) {
    return normalizedId.includes('/src/pages/scenery/three-platform-adapter/')
      || normalizedId.includes('/node_modules/@minisheep/three-platform-adapter/')
      ? sceneryThreeAdapterChunk
      : sceneryThreeChunk;
  }

  if (
    normalizedId.includes('/src/pages/scenery/')
    || normalizedId.includes('/src/pages/scenery/schema/')
    || normalizedId.includes('/src/pages/scenery/physics-core/')
    || normalizedId.includes('/src/pages/scenery/utils/')
    || normalizedId.includes('/src/pages/scenery/physics-bridge/')
    || (
      normalizedId.includes('/schema/')
      && !normalizedId.includes('/schema/dist/physicsBackendBridge.js')
      && !normalizedId.includes('/schema/dist/physicsBackendTypes.js')
      && !normalizedId.includes('/schema/dist/physicsBodySync.js')
      && !normalizedId.includes('/schema/dist/physicsBridgeVehicleInputSync.js')
      && !normalizedId.includes('/schema/dist/physicsRuntimeBridge.js')
      && !normalizedId.includes('/schema/dist/physicsEngine.js')
      && !normalizedId.includes('/schema/dist/physicsShapeResolvers.js')
    )
    || normalizedId.includes('/node_modules/three/')
    || normalizedId.includes('/node_modules/three/examples/jsm/')
    || normalizedId.includes('/node_modules/three-mesh-bvh/')
    || normalizedId.includes('/node_modules/polygon-clipping/')
    || normalizedId.includes('/node_modules/@msgpack/msgpack/')
    || normalizedId.includes('/node_modules/robust-predicates/')
    || normalizedId.includes('/node_modules/splaytree/')
    || normalizedId.includes('/node_modules/fflate/')
    || normalizedId.includes('/node_modules/web-streams-polyfill/')
  ) {
    return sceneryChunkGroup ?? 'pages/scenery/common/vendor';
  }

  if (
    normalizedId.includes('/physics-ammo/src/')
    || normalizedId.includes('/src/pages/physics-ammo/engine/')
    || normalizedId.includes('/src/pages/physics-ammo/vendor/')
  ) {
    return 'pages/physics-ammo/common/vendor';
  }

  if (
    normalizedId.includes('/physics-cannon/src/')
    || normalizedId.includes('/src/pages/physics-cannon/')
    || normalizedId.includes('/src/pages/physics-cannon/runtime.ts')
    || normalizedId.includes('/src/pages/physics-cannon/engine/')
    || normalizedId.includes('/src/pages/physics-cannon/cannon-es/')
    || (enableSceneryCannonDebugger && normalizedId.includes('/node_modules/@vladkrutenyuk/cannon-es-debugger-pro/'))
  ) {
    return 'pages/physics-cannon/common/vendor';
  }

  return undefined;
}

export default defineConfig({
  define: {
    __HARMONY_SCENERY_CANNON_DEBUGGER_ENABLED__: JSON.stringify(process.env.NODE_ENV !== 'production'),
    'import.meta.env.VITE_SCENERY_ENABLE_GLTF_DRACO': JSON.stringify('true'),
    'import.meta.env.VITE_SCENERY_ENABLE_GLTF_KTX2': JSON.stringify('true'),
  },
  optimizeDeps: {
    exclude: sceneOptimizerExcludes,
    esbuildOptions: {
      target: buildTarget,
    },
  },
  esbuild: {
    target: buildTarget,
  },
  build: {
    target: buildTarget,
    ...(isMpProduction
      ? {
          minify: 'terser' as const,
          terserOptions: {
            ecma: 2018,
            compress: {
              passes: 3,
              ecma: 2018,
              // Production mini-program packages omit diagnostics to stay inside
              // WeChat's 2 MB subpackage upload limit. Development builds keep them.
              drop_console: true,
            },
            mangle: true,
            format: {
              ascii_only: false,
              comments: false,
              ecma: 2018,
              semicolons: false,
            },
          },
        }
      : minifyMpDev
        ? { minify: 'esbuild' as const }
        : {}),
    rollupOptions: {
      output: {
        manualChunks: (id: string) => resolveManualChunk(id),
        assetFileNames: (assetInfo: { name?: string }) => resolveAssetFileName(assetInfo) ?? 'assets/[name].[hash][extname]',
      },
    },
  },
  resolve: {
    dedupe: [
      'three',
      'three/examples/jsm',
      'three-mesh-bvh',
      '@minisheep/three-platform-adapter',
    ],
    alias: [
      { find: /^@harmony\/schema-source$/, replacement: `${schemaSourcePath}/index.ts` },
      { find: /^@harmony\/schema-source\/(.*)$/, replacement: `${schemaSourcePath}/$1` },
      { find: /^@harmony\/schema$/, replacement: 'virtual:harmony-scenery-schema-runtime' },
      { find: /^@harmony\/schema\/(.*)$/, replacement: 'virtual:harmony-scenery-schema-runtime' },
      ...(useWorkspaceSourceForH5
        ? [
            { find: /^@harmony\/scenery$/, replacement: scenerySourcePath },
            { find: /^@harmony\/scenery\/(.*)$/, replacement: `${scenerySourcePath}/$1` },
            { find: /^@harmony\/schema$/, replacement: `${schemaSourcePath}/index.ts` },
            { find: /^@harmony\/schema\/(.*)$/, replacement: `${schemaSourcePath}/$1` },
            { find: /^@harmony\/physics-core$/, replacement: `${physicsCoreSourcePath}/index.ts` },
            { find: /^@harmony\/physics-core\/(.*)$/, replacement: `${physicsCoreSourcePath}/$1` },
            { find: /^@harmony\/physics-cannon$/, replacement: `${physicsCannonSourcePath}/index.ts` },
            { find: /^@harmony\/physics-cannon\/(.*)$/, replacement: `${physicsCannonSourcePath}/$1` },
            { find: /^@harmony\/physics-bridge$/, replacement: `${sceneryPhysicsBridgeSourcePath}/index.ts` },
            { find: /^@harmony\/physics-bridge\/(.*)$/, replacement: `${sceneryPhysicsBridgeSourcePath}/$1` },
            { find: '@harmony/physics-bridge/wechat', replacement: `${sceneryPhysicsBridgeSourcePath}/wechat.ts` },
            { find: '@harmony/utils/http', replacement: `${utilsSrcPath}/http.ts` },
            { find: '@harmony/utils/mini-client', replacement: `${utilsSrcPath}/miniClient.ts` },
            { find: '@harmony/utils/scene-package-storage', replacement: `${utilsSrcPath}/scenePackageStorage.ts` },
            { find: '@harmony/utils/scene-package-fs', replacement: `${utilsSrcPath}/scenePackageFs.ts` },
            { find: '@harmony/utils/query', replacement: `${utilsSrcPath}/query.ts` },
            { find: '@harmony/utils/wechat-shared-worker', replacement: `${utilsSrcPath}/wechatSharedWorker.ts` },
            { find: /^@harmony\/utils$/, replacement: `${utilsSrcPath}/index.ts` },
            { find: /^@harmony\/utils\/(.*)$/, replacement: `${utilsSrcPath}/$1` },
            { find: /^three\/examples\/jsm(\/.*)?$/, replacement: `${appThreeExamplesPath}/jsm$1` },
            { find: /^three\/examples(\/.*)?$/, replacement: `${appThreeExamplesPath}$1` },
            { find: /^three\/addons(\/.*)?$/, replacement: `${appThreeExamplesPath}/jsm$1` },
            { find: /^three-mesh-bvh(\/.*)?$/, replacement: `${appThreeMeshBvhPath}$1` },
            { find: /^three$/, replacement: appThreeRootPath },
          ]
        : [
            { find: /^@harmony\/schema$/, replacement: `${schemaMirrorPath}/index.ts` },
            { find: /^@harmony\/schema\/(.*)$/, replacement: `${schemaMirrorPath}/$1` },
            { find: /^@harmony\/physics-core$/, replacement: `${physicsCoreMirrorPath}/index.ts` },
            { find: /^@harmony\/physics-core\/(.*)$/, replacement: `${physicsCoreMirrorPath}/$1` },
            { find: /^@harmony\/physics-bridge$/, replacement: `${sceneryPhysicsBridgeMirrorPath}/index.ts` },
            { find: /^@harmony\/physics-bridge\/(.*)$/, replacement: `${sceneryPhysicsBridgeMirrorPath}/$1` },
            { find: '@harmony/physics-bridge/wechat', replacement: `${sceneryPhysicsBridgeMirrorPath}/wechat.ts` },
            { find: '@harmony/utils/http', replacement: `${utilsSrcPath}/http.ts` },
            { find: '@harmony/utils/mini-client', replacement: `${utilsSrcPath}/miniClient.ts` },
            { find: '@harmony/utils/scene-package-storage', replacement: `${utilsSrcPath}/scenePackageStorage.ts` },
            { find: '@harmony/utils/scene-package-fs', replacement: `${utilsSrcPath}/scenePackageFs.ts` },
            { find: '@harmony/utils/query', replacement: `${utilsSrcPath}/query.ts` },
            { find: '@harmony/utils/wechat-shared-worker', replacement: `${utilsSrcPath}/wechatSharedWorker.ts` },
            { find: /^@harmony\/utils$/, replacement: `${utilsSrcPath}/index.ts` },
            { find: /^@harmony\/utils\/(.*)$/, replacement: `${utilsSrcPath}/$1` },
            { find: /^three\/examples\/jsm(\/.*)?$/, replacement: `${appThreeExamplesPath}/jsm$1` },
            { find: /^three\/examples(\/.*)?$/, replacement: `${appThreeExamplesPath}$1` },
            { find: /^three\/addons(\/.*)?$/, replacement: `${appThreeExamplesPath}/jsm$1` },
            { find: /^three-mesh-bvh(\/.*)?$/, replacement: `${appThreeMeshBvhPath}$1` },
            { find: /^three$/, replacement: appThreeRootPath },
          ]),
      { find: '@harmony/scenery-storage', replacement: fileURLToPath(new URL('./src/pages/scenery/runtime/sceneStorageProxy.ts', import.meta.url)) },
      { find: /^@harmony\/physics-bridge$/, replacement: `${sceneryPhysicsBridgeMirrorPath}/index.ts` },
      { find: /^@harmony\/physics-bridge\/(.*)$/, replacement: `${sceneryPhysicsBridgeMirrorPath}/$1` },
      { find: '@harmony/physics-bridge/wechat', replacement: `${sceneryPhysicsBridgeMirrorPath}/wechat.ts` },
      { find: '@harmony/utils/http', replacement: `${utilsSrcPath}/http.ts` },
      { find: '@harmony/utils/mini-client', replacement: `${utilsSrcPath}/miniClient.ts` },
      { find: '@harmony/utils/scene-package-storage', replacement: `${utilsSrcPath}/scenePackageStorage.ts` },
      { find: '@harmony/utils/scene-package-fs', replacement: `${utilsSrcPath}/scenePackageFs.ts` },
      { find: '@harmony/utils/query', replacement: `${utilsSrcPath}/query.ts` },
      { find: '@harmony/utils/wechat-shared-worker', replacement: `${utilsSrcPath}/wechatSharedWorker.ts` },
      { find: '@mini-platform/core', replacement: fileURLToPath(new URL('../packages/mini-platform-core/src/index.ts', import.meta.url)) },
      { find: '@mini-platform/adapters', replacement: fileURLToPath(new URL('../packages/mini-platform-adapters/src/index.ts', import.meta.url)) },
      { find: /^@harmony\/utils\/(.*)$/, replacement: `${utilsSrcPath}/$1` },
      { find: '@harmony/physics-ammo', replacement: fileURLToPath(new URL('./src/pages/physics-ammo/runtime.ts', import.meta.url)) },
      { find: /^@harmony\/physics-cannon\/(.*)$/, replacement: fileURLToPath(new URL('./src/pages/physics-cannon/$1', import.meta.url)) },
      { find: '@harmony/physics-cannon', replacement: fileURLToPath(new URL('./src/pages/physics-cannon/runtime.ts', import.meta.url)) },
      { find: 'cannon-es', replacement: fileURLToPath(new URL('../physics-cannon/node_modules/cannon-es', import.meta.url)) },
      { find: 'event-target-shim', replacement: eventTargetShimPath },
      { find: 'fflate', replacement: fflatePath },
      { find: 'web-streams-polyfill', replacement: webStreamsPolyfillPath },
      { find: 'vue', replacement: vueRuntimeAlias },
    ],
  },
  server: {
    port: 8092,
    open: true,
    fs: {
      allow: [repoRootPath],
    },
    watch: {
      usePolling: shouldUsePolling,
      interval: pollingInterval,
    },
    hmr: true,
  },
  plugins: ([
    glsl(),
    getUniPlugin(),
    createScenerySchemaRuntimeVitePlugin({ projectRoot: fileURLToPath(new URL('.', import.meta.url)) }),
    bundleOptimizer({
      enable: isMp
        ? {
            optimization: false,
            'async-import': true,
            'async-component': true,
          }
        : {
          optimization: false,
            'async-import': false,
            'async-component': false,
          },
      optimization: {
        normalizeVueEntityModule: true,
      },
      logger: ['optimization'],
    }),
    toCustomChunkPlugin({
      manualChunks: {
        'common/vendor-three': [
          '**/pages/scenery/three/**',
          '**/pages/scenery/three-mesh-bvh/**',
          '**/three/build/**',
          '**/three-mesh-bvh/**',
        ],
        'common/vendor-three-examples': [
          '**/three/examples/jsm/**',
        ],
        'common/vendor-three-adapter': [
          '**/pages/scenery/three-platform-adapter/**',
          '**/@minisheep/three-platform-adapter/**',
        ],
        'common/physics-core': [
          '**/pages/scenery/physics-core/**',
        ],
        'common/physics-bridge': [
          '**/pages/scenery/physics-bridge/**',
        ],
        'pages/scenery-schema/chunks/schema': [
          '**/pages/scenery/schema/**',
        ],
        'pages/physics-ammo/common/vendor': [
          '**/pages/physics-ammo/vendor/**',
          '**/src/pages/physics-ammo/vendor/**',
        ],
        'pages/physics-cannon/common/vendor': [
          '**/pages/physics-cannon/**',
          '**/src/pages/physics-cannon/**',
          '**/cannon-es/**',
          '**/@vladkrutenyuk/cannon-es-debugger-pro/**',
        ],
        'common/vendor': [
          '**/node_modules/vue/**',
          '**/node_modules/@vue/**',
          '**/node_modules/@dcloudio/**',
          '**/node_modules/@minisheep/mini-program-polyfill-core/**',
          '**/node_modules/@minisheep/mini-program-polyfill/**',
          '**/node_modules/event-target-shim/**',
        ],
      },
    }),
    // rollup-plugin-visualizer emits stats.html into the build output; skip it
    // for mini-program builds where that file is pure dead weight.
    ...(isMp ? [] : [visualizer({ emitFile: true })]),
    // Adapter-generated workers/wasms stay inside the scenery package boundary.
    // The plugin only rewrites supported three example entry points and emits
    // the corresponding runtime assets; the core three runtime remains intact.
    threePlatformAdapter({
      assetsOutput: {
        worker: 'pages/scenery/workers',
        wasm: 'pages/scenery/wasms',
      },
      loaderOptions: {
        meshOptDecoder: {
          useSIMD: false,
        },
      },
    }),
    emitMpWorkerAssetPlugin({
      sourceChunkName: 'instancedLodCulling.worker',
      fileName: 'pages/scenery/workers/instancedLodCulling.worker.js',
    }),
    emitMpWorkerAssetPlugin({
      sourceChunkName: 'assetDownload.worker',
      fileName: 'pages/scenery/workers/assetDownload.worker.js',
    }),
    emitMpWorkerBundlePlugin({
      enabled: isMp,
      entryPath: fileURLToPath(new URL('./src/pages/scenery/workers/physicsCannon.worker.ts', import.meta.url)),
      outputFileName: 'physics-cannon.worker.js',
      aliases: [
        { find: /^@harmony\/physics-core$/, replacement: physicsCoreMirrorPath },
        { find: /^@harmony\/physics-core\/(.*)$/, replacement: `${physicsCoreMirrorPath}/$1` },
        {
          find: 'cannon-es',
          replacement: fileURLToPath(new URL('../physics-cannon/node_modules/cannon-es', import.meta.url)),
        },
      ],
    }),
    {
      name: 'find-dep',
      config: (config: Record<string, unknown>) => {
        const resolve = (config as { resolve?: { preserveSymlinks?: boolean } }).resolve;
        if (resolve) {
          resolve.preserveSymlinks = true;
        } else {
          (config as { resolve: { preserveSymlinks: boolean } }).resolve = { preserveSymlinks: true };
        }
      },
    },
  ] as PluginOption[]),
});

function getUniPlugin() {
  const maybeModule = uni as unknown as { default?: () => unknown };
  return (typeof maybeModule.default === 'function' ? maybeModule.default() : uni) as PluginOption;
}
