import * as harmonyUtils from '@harmony/utils'
import { getAccessToken, setAccessToken } from '@/api/mini/token'
import {
  isMiniProfileIncomplete,
  normalizeMiniProfileText,
  setAnonymousDisplayEnabled,
} from '@/utils/miniProfile'
import { getMiniPlatformAdapter } from '@/platform/adapter'
import { ensureMiniRuntimeConfig, getMiniAppKey } from '@/platform/runtime'
import { syncMiniProfileDraft } from './profileSync'
import { requestMiniAuthRecovery } from './recoveryPresenter'
import type { MiniAuthLoginResponse, MiniAuthUser } from './types'

const { MiniApiError, miniRequest } = harmonyUtils

export { getAccessToken, setAccessToken }

let pendingAuthPromise: Promise<string> | null = null
let miniAuthInitialized = false

const MINI_AUTH_LOG_PREFIX = '[mini-auth]'
const MINI_AUTH_SESSION_STORAGE_KEYS = [
  'tour:selectedVehicleId',
  'tour:selectedVehicle',
]

function warnMiniAuth(message: string, details?: unknown): void {
  if (details === undefined) {
    console.warn(`${MINI_AUTH_LOG_PREFIX} ${message}`)
    return
  }
  console.warn(`${MINI_AUTH_LOG_PREFIX} ${message}`, details)
}

function errorMiniAuth(message: string, details?: unknown): void {
  if (details === undefined) {
    console.error(`${MINI_AUTH_LOG_PREFIX} ${message}`)
    return
  }
  console.error(`${MINI_AUTH_LOG_PREFIX} ${message}`, details)
}

function clearMiniAuthSessionStorage(): void {
  if (typeof uni === 'undefined' || typeof uni.removeStorageSync !== 'function') {
    return
  }

  MINI_AUTH_SESSION_STORAGE_KEYS.forEach((key) => {
    try {
      uni.removeStorageSync(key)
    } catch {
      // ignore storage cleanup errors
    }
  })
}

function clearMiniAuthLocalState(reason: string): void {
  setAccessToken('')
  clearMiniAuthSessionStorage()
  if (reason === 'manual-reset' || reason === 'perform-auth-failed') {
    setAnonymousDisplayEnabled(false)
  }
}

function shouldUseTestLogin(): boolean {
  const raw = String(import.meta.env.VITE_MINI_USE_TEST_LOGIN ?? '').trim().toLowerCase()
  return raw === '1' || raw === 'true' || raw === 'yes'
}

function shouldAutoLogin(): boolean {
  const raw = String(import.meta.env.VITE_MINI_AUTO_LOGIN ?? '').trim().toLowerCase()
  if (!raw) {
    return true
  }
  return !(raw === '0' || raw === 'false' || raw === 'no')
}

function getTestLoginCredentials(): { username: string; password: string } {
  const username = String(import.meta.env.VITE_MINI_TEST_USERNAME ?? '').trim()
  const password = String(import.meta.env.VITE_MINI_TEST_PASSWORD ?? '')

  if (!username || !password) {
    throw new Error('Test login is enabled but VITE_MINI_TEST_USERNAME or VITE_MINI_TEST_PASSWORD is missing')
  }

  return { username, password }
}

function readTokenFromResponse(data: MiniAuthLoginResponse): string {
  return typeof data.accessToken === 'string' ? data.accessToken : typeof data.token === 'string' ? data.token : ''
}

async function fetchMiniAuthProfile(): Promise<MiniAuthUser> {
  const response = await miniRequest<{ user?: MiniAuthUser }>('/mini-auth/profile', {
    method: 'GET',
  })
  return response.user || {}
}

async function getPlatformLoginCode(): Promise<string> {
  try {
    return await getMiniPlatformAdapter().getLoginCode()
  } catch (error) {
    errorMiniAuth('adapter login failed', error)
    throw new Error('Platform login failed')
  }
}

async function promptForIncompleteProfile(currentUsername?: string): Promise<void> {
  try {
    const result = await requestMiniAuthRecovery({
      title: '完善微信资料',
      description: '检测到当前账号缺少微信头像或昵称。你可以现在同步，也可以先匿名使用。',
      confirmText: '同步资料',
      skipText: '暂时匿名使用',
      initialDisplayName: currentUsername,
    })

    if (result.action === 'submit') {
      await syncMiniProfileDraft({
        displayName: normalizeMiniProfileText(result.displayName),
        avatarFilePath: result.avatarFilePath,
      })
      return
    }

    setAnonymousDisplayEnabled(true)
  } catch (error) {
    warnMiniAuth('profile recovery prompt unavailable, fallback to anonymous mode', error)
    setAnonymousDisplayEnabled(true)
  }
}

type MiniAuthFlowOptions = {
  allowProfilePrompt?: boolean
}

async function ensureProfileCompleteness(
  profile: MiniAuthUser | null | undefined,
  options: MiniAuthFlowOptions = {},
): Promise<void> {
  if (isMiniProfileIncomplete(profile)) {
    if (options.allowProfilePrompt) {
      await promptForIncompleteProfile(profile?.username)
      return
    }

    return
  }

  setAnonymousDisplayEnabled(false)
}

async function performMiniAuth(force = false, options: MiniAuthFlowOptions = {}): Promise<string> {
  if (!force) {
    const token = getAccessToken()
    if (token) {
      try {
        const currentProfile = await fetchMiniAuthProfile()
        await ensureProfileCompleteness(currentProfile)
        return token
      } catch (err: any) {
        const msg = err && err.message ? String(err.message) : ''
        if (
          msg.includes('User not found') ||
          msg.includes('401') ||
          msg.includes('token') ||
          msg.includes('未登录')
        ) {
          warnMiniAuth('token invalid, clear and re-auth', msg)
          clearMiniAuthLocalState('token-invalid')
          return await performMiniAuth(true, options)
        }
        throw err
      }
    }
  } else {
    clearMiniAuthLocalState('force-re-auth')
  }

  if (!pendingAuthPromise) {
    pendingAuthPromise = (async () => {
      if (shouldUseTestLogin()) {
        const { username, password } = getTestLoginCredentials()
        const token = await loginWithCredentials(username, password)
        const currentUser = await fetchMiniAuthProfile()
        await ensureProfileCompleteness(currentUser, {
          allowProfilePrompt: false,
        })
        return token
      }

      const code = await getPlatformLoginCode()
      const response = await loginWithMiniCode(code)
      const token = readTokenFromResponse(response)
      if (!token) {
        throw new Error('Wechat login succeeded but no token returned')
      }

      const currentUser = await fetchMiniAuthProfile().catch((error) => {
        warnMiniAuth('failed to fetch canonical profile after login, fallback to login response user', error)
        return response.user || {}
      })
      await ensureProfileCompleteness(currentUser, {
        allowProfilePrompt: Boolean(options.allowProfilePrompt) && Boolean(response.shouldPromptProfileCompletion),
      })

      return token
    })()
      .catch((error) => {
        errorMiniAuth('performMiniAuth failed, token cleared', error)
        clearMiniAuthLocalState('perform-auth-failed')
        throw error
      })
      .finally(() => {
        pendingAuthPromise = null
      })
  }

  return await pendingAuthPromise
}

export async function loginWithCredentials(username: string, password: string): Promise<string> {
  const data = await miniRequest<MiniAuthLoginResponse>('/mini-auth/login', {
    method: 'POST',
    body: { username, password },
    auth: false,
  })

  const token = readTokenFromResponse(data)
  if (!token) {
    throw new Error('Login succeeded but no token returned')
  }

  setAccessToken(token)
  return token
}

export async function loginWithMiniCode(code: string, displayName?: string): Promise<MiniAuthLoginResponse> {
  await ensureMiniRuntimeConfig()
  const appKey = getMiniAppKey()
  const adapter = getMiniPlatformAdapter()
  const data = await adapter.login({
    code,
    appKey,
    ...(typeof displayName === 'string' && displayName ? { displayName } : {}),
  }) as MiniAuthLoginResponse

  const token = readTokenFromResponse(data)
  if (!token) {
    errorMiniAuth('wechat-login succeeded but token missing')
    throw new Error('Wechat login succeeded but no token returned')
  }

  setAccessToken(token)
  return data
}

export const loginWithWechatCode = loginWithMiniCode

export async function ensureMiniAuth(force = false, options: MiniAuthFlowOptions = {}): Promise<string> {
  return await performMiniAuth(force, options)
}

export async function recoverMiniAuthSession(): Promise<boolean> {
  try {
    const token = await performMiniAuth(true, { allowProfilePrompt: false })
    return Boolean(token)
  } catch (error) {
    errorMiniAuth('recoverMiniAuthSession failed', error)
    clearMiniAuthLocalState('recover-failed')
    return false
  }
}

export async function prewarmMiniAuth(): Promise<string> {
  const autoLoginEnabled = shouldAutoLogin()
  if (!autoLoginEnabled) {
    warnMiniAuth('auto login disabled by VITE_MINI_AUTO_LOGIN')
    return ''
  }

  try {
    const token = await ensureMiniAuth()
    return token
  } catch (error) {
    errorMiniAuth('prewarmMiniAuth failed', error)
    return ''
  }
}

export function resetMiniAuthSession(): void {
  clearMiniAuthLocalState('manual-reset')
}

export function initializeMiniAuth(): void {
  if (miniAuthInitialized) {
    return
  }

  miniAuthInitialized = true

  if (!shouldAutoLogin()) {
    warnMiniAuth('auto login disabled, initialize will not prewarm')
    return
  }

  if (!getAccessToken()) {
    return
  }

  void prewarmMiniAuth()
}

export async function ensureDevLogin(): Promise<string> {
  return await ensureMiniAuth()
}

export function isMiniAuthError(error: unknown): boolean {
  const candidate = error as { kind?: unknown }
  return error instanceof MiniApiError && candidate.kind === 'auth'
}
