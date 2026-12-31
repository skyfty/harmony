import '@/utils/cjsCompat'
import Koa from 'koa'
import cors from '@koa/cors'
import logger from 'koa-logger'
import jsonError from 'koa-json-error'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import type { DefaultContext, DefaultState } from 'koa'
import type Router from 'koa-router'
import { appConfig } from '@/config/env'
import { connectDatabase, disconnectDatabase } from '@/config/database'
import { errorHandler } from '@/middleware/errorHandler'
import { responseEnvelope } from '@/middleware/responseEnvelope'
import routes from '@/routes'
import { createInitialAdminV2 } from '@/services/adminAuthService'
import { ensureAppUserWechatIndexes } from '@/services/appUserIndexService'
import { ensureMiniProgramTestUserV2 } from '@/services/miniAuthService'
import { ensureEditorAuthBootstrap } from '@/services/authService'
import { koaBody } from '@/utils/bodyParser'
import { MultiuserService, setActiveMultiuserService } from '@/services/multiuserService'
import { ensureCouponProductCategory, ensureSkinProductCategory, ensureTransportProductCategory } from '@/services/productCategoryService'
import { ensureDefaultSkinCategories } from '@/services/skinCategoryService'
import { serveFileWithRange } from '@/utils/httpRange'
import {
  authorizeGaussianSplatBlobRequest,
  cleanupExpiredGaussianSplatUploads,
} from '@/controllers/gaussianSplatController'

type HarmonyKoa = Koa<DefaultState, DefaultContext>

function registerRoutes(app: HarmonyKoa): void {
  routes.forEach((router: Router) => {
    app.use(router.routes())
    app.use(router.allowedMethods())
  })
}

async function bootstrap(): Promise<void> {
  await connectDatabase()
  await ensureAppUserWechatIndexes()
  await createInitialAdminV2()
  await ensureMiniProgramTestUserV2()
  await ensureEditorAuthBootstrap()
  await ensureTransportProductCategory()
  await ensureCouponProductCategory()
  await ensureSkinProductCategory()
  await ensureDefaultSkinCategories()
  await cleanupExpiredGaussianSplatUploads()

  const app: HarmonyKoa = new Koa()
  // Trust the reverse proxy so ctx.origin reflects X-Forwarded-* headers.
  app.proxy = true

  app.use(logger())
  app.use(
    cors({
      origin: (ctx) => ctx.get('Origin') || appConfig.editorPublicUrl,
      credentials: true,
      exposeHeaders: ['Accept-Ranges', 'Content-Range', 'Content-Length', 'ETag', 'Cache-Control'],
    }),
  )
  app.use(
    jsonError({
      postFormat: (_error: unknown, obj: Record<string, unknown>) => {
        if (appConfig.isDevelopment) {
          return obj
        }
        const message = typeof obj.message === 'string' ? obj.message : 'Internal Server Error'
        return { message }
      },
    }),
  )
  app.use(errorHandler)
  app.use(responseEnvelope)
  const globalBodyParser = koaBody({
    json: true,
    urlencoded: true,
    multipart: false,
    text: false,
  })
  app.use(async (ctx, next) => {
    if (ctx.path.startsWith('/wechat/pay/notify')) {
      await next()
      return
    }
    if (ctx.is('multipart')) {
      await next()
      return
    }
    await globalBodyParser(ctx, next)
  })

  const uploadsPrefix = (() => {
    try {
      const url = new URL(appConfig.assetPublicUrl)
      return url.pathname.endsWith('/') ? url.pathname.slice(0, -1) : url.pathname
    } catch {
      return appConfig.assetPublicUrl.startsWith('/') ? appConfig.assetPublicUrl : '/uploads'
    }
  })()
  const uploadsRoot = path.resolve(appConfig.assetStoragePath)

  app.use(async (ctx, next) => {
    if (ctx.method !== 'GET' && ctx.method !== 'HEAD') {
      return next()
    }
    if (!ctx.path.startsWith(uploadsPrefix)) {
      return next()
    }

    const relativePath = ctx.path.slice(uploadsPrefix.length).replace(/^\/+/, '')
    if (!relativePath) {
      ctx.status = 404
      return
    }

    let decodedPath = relativePath
    try {
      decodedPath = decodeURIComponent(relativePath)
    } catch (error) {
      console.warn('Failed to decode asset path, falling back to raw path:', error)
    }

    const filePath = path.resolve(uploadsRoot, decodedPath)
    const relativeToUploads = path.relative(uploadsRoot, filePath)
    if (relativeToUploads.startsWith('..') || path.isAbsolute(relativeToUploads)) {
      ctx.status = 403
      return
    }

    if (decodedPath.replace(/\\/g, '/').startsWith('splats/')) {
      let query: URLSearchParams
      try {
        query = new URL(ctx.url, 'http://harmony.local').searchParams
      } catch {
        ctx.status = 400
        return
      }
      const authorized = await authorizeGaussianSplatBlobRequest(decodedPath, query)
        .catch(() => false)
      if (!authorized) {
        ctx.status = 403
        return
      }
    }

    try {
      const fileStat = await stat(filePath)
      if (!fileStat.isFile()) {
        ctx.status = 404
        return
      }

      const cacheControl = relativePath === 'asset-manifest.json'
        ? 'no-store'
        : appConfig.isDevelopment
          ? 'no-store'
          : 'public, max-age=604800'
      serveFileWithRange(ctx, filePath, fileStat, {
        contentType: path.extname(filePath).toLowerCase() === '.rad'
          ? 'application/vnd.sparkjs.rad'
          : path.extname(filePath),
        cacheControl: relativePath.includes('/revisions/')
          ? 'private, max-age=31536000, immutable'
          : cacheControl,
      })
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
        ctx.status = 404
      } else {
        console.error('Failed to serve uploaded asset:', error)
        ctx.status = 500
      }
    }
  })

  registerRoutes(app)

  const multiuserService = new MultiuserService(appConfig.multiuserPort)
  setActiveMultiuserService(multiuserService)
  multiuserService.start()

  const server = app.listen(appConfig.port, () => {
    console.log(`Server listening on http://localhost:${appConfig.port}`)
  })

  const shutdown = async () => {
    server.close()
    await disconnectDatabase().catch(() => undefined)
    await multiuserService.stop().catch(() => undefined)
    setActiveMultiuserService(null)
    process.exit(0)
  }

  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

bootstrap().catch((error) => {
  console.error('Failed to start server:', error)
  process.exit(1)
})
