<template>
  <view class="page">
    <MiniAuthRecovery />
    <PageHeader title="卡券详情" />
    <view class="content">
      <view v-if="errorMessage" class="coupon-state coupon-state--error">
        <text>{{ errorMessage }}</text>
        <button class="retry-button" @tap="load">重新加载</button>
      </view>
      <view v-else-if="!coupon" class="coupon-state">正在加载…</view>
      <template v-else>
        <view class="coupon-hero" :class="`coupon-hero--${coupon.status}`">
          <view class="coupon-hero__top">
            <text class="coupon-hero__type">{{ coupon.type?.name || '卡券' }}</text>
            <text class="coupon-hero__status">{{ statusLabel(coupon.status) }}</text>
          </view>
          <text class="coupon-hero__title">{{ coupon.title }}</text>
          <text class="coupon-hero__description">{{ coupon.description }}</text>
        </view>
        <view v-if="coupon.status === 'unused'" class="code-card">
          <text class="code-card__label">动态券码</text>
          <image v-if="codeImage" class="code-card__image" :src="codeImage" mode="aspectFit" />
          <view v-else class="code-card__placeholder">{{ codeError || '正在生成安全券码…' }}</view>
          <text class="code-card__countdown">每 30 秒更新，截图不能长期使用</text>
          <text v-if="secondsLeft > 0" class="code-card__seconds">{{ secondsLeft }} 秒后刷新</text>
        </view>
        <view class="coupon-facts">
          <view><text class="fact-label">使用期限</text><text>{{ formatDateTime(coupon.expiresAt) }}</text></view>
          <view><text class="fact-label">领取时间</text><text>{{ formatDateTime(coupon.claimedAt) }}</text></view>
          <view v-if="usageRuleText"><text class="fact-label">使用规则</text><text>{{ usageRuleText }}</text></view>
          <view v-if="coupon.status === 'used'"><text class="fact-label">核销时间</text><text>{{ formatDateTime(coupon.usedAt) }}</text></view>
        </view>
      </template>
      <canvas
        canvas-id="reward-code-canvas"
        class="code-canvas"
        :style="{ width: `${canvasSize}px`, height: `${canvasSize}px` }"
      />
    </view>
    <BottomNav active="coupon" @navigate="handleNavigate" />
  </view>
</template>

<script setup lang="ts">
import { computed, getCurrentInstance, ref } from 'vue'
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import QRCode from 'qrcode'
import BottomNav from '@/components/BottomNav.vue'
import MiniAuthRecovery from '@/components/MiniAuthRecovery.vue'
import PageHeader from '@/components/PageHeader.vue'
import { redirectToNav, type NavKey } from '@/utils/navKey'
import {
  closeRewardCode,
  getRewardWalletCoupon,
  presentRewardCode,
  type WalletCoupon,
} from '@/api/mini/rewards'

const canvasId = 'reward-code-canvas'
const canvasSize = 280
const instance = getCurrentInstance()
const couponId = ref('')
const coupon = ref<WalletCoupon | null>(null)
const codeImage = ref('')
const codeError = ref('')
const errorMessage = ref('')
const secondsLeft = ref(0)
let displaySessionId = ''
let refreshTimer: ReturnType<typeof setTimeout> | null = null
let countdownTimer: ReturnType<typeof setInterval> | null = null
let refreshing = false
let pageActive = false
let displayGeneration = 0

function statusLabel(status: WalletCoupon['status']): string {
  return { unused: '可使用', used: '已核销', expired: '已过期' }[status]
}

function formatDateTime(value: string | null): string {
  return value ? new Date(value).toLocaleString('zh-CN') : '—'
}

function handleNavigate(key: NavKey) {
  redirectToNav(key)
}

const usageRuleText = computed(() => {
  const rules = coupon.value?.usageRules
  if (!rules || typeof rules !== 'object') return ''
  return Object.entries(rules).map(([key, value]) => `${key}: ${String(value)}`).join('；')
})

function clearTimers() {
  if (refreshTimer) clearTimeout(refreshTimer)
  if (countdownTimer) clearInterval(countdownTimer)
  refreshTimer = null
  countdownTimer = null
}

async function renderQr(scanUrl: string): Promise<void> {
  const proxy = instance?.proxy
  if (!proxy) throw new Error('页面尚未准备好')
  const data = QRCode.create(scanUrl, { errorCorrectionLevel: 'M', margin: 1 })
  const padding = 18
  const modules = data.modules.size
  const moduleSize = Math.max(3, Math.floor((canvasSize - padding * 2) / modules))
  const size = moduleSize * modules
  const offset = Math.floor((canvasSize - size) / 2)
  const context = uni.createCanvasContext(canvasId, proxy)
  context.setFillStyle('#ffffff')
  context.fillRect(0, 0, canvasSize, canvasSize)
  context.setFillStyle('#172133')
  for (let row = 0; row < modules; row += 1) {
    for (let column = 0; column < modules; column += 1) {
      if (data.modules.get(row, column)) {
        context.fillRect(offset + column * moduleSize, offset + row * moduleSize, moduleSize, moduleSize)
      }
    }
  }
  await new Promise<void>((resolve, reject) => {
    context.draw(false, () => {
      uni.canvasToTempFilePath({
        canvasId,
        width: canvasSize,
        height: canvasSize,
        destWidth: canvasSize * 2,
        destHeight: canvasSize * 2,
        fileType: 'png',
        success: (result) => {
          codeImage.value = result.tempFilePath
          resolve()
        },
        fail: reject,
      }, proxy)
    })
  })
}

async function refreshCode() {
  if (refreshing || !pageActive || !couponId.value) return
  refreshing = true
  const generation = displayGeneration
  clearTimers()
  try {
    const presented = await presentRewardCode(couponId.value, displaySessionId || undefined)
    if (!pageActive || generation !== displayGeneration) {
      void closeRewardCode(couponId.value)
      return
    }
    displaySessionId = presented.sessionId || displaySessionId
    codeError.value = ''
    if (presented.status !== 'unused') {
      coupon.value = await getRewardWalletCoupon(couponId.value)
      codeImage.value = ''
      return
    }
    if (presented.scanUrl) await renderQr(presented.scanUrl)
    const expiresAt = new Date(presented.expiresAt).getTime()
    secondsLeft.value = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000))
    countdownTimer = setInterval(() => {
      secondsLeft.value = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000))
    }, 1000)
    // Polling doubles as the foreground status check. The server keeps the
    // current code until its short lease expires, then returns a new one.
    refreshTimer = setTimeout(() => void refreshCode(), Math.min(5000, Math.max(1000, expiresAt - Date.now() - 1000)))
  } catch (error) {
    codeError.value = error instanceof Error ? error.message : '动态券码生成失败'
    refreshTimer = setTimeout(() => void refreshCode(), 5000)
  } finally {
    refreshing = false
  }
}

async function load() {
  errorMessage.value = ''
  try {
    coupon.value = await getRewardWalletCoupon(couponId.value)
    if (coupon.value.status === 'unused' && pageActive) void refreshCode()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '卡券加载失败'
  }
}

onLoad((query) => {
  couponId.value = typeof query?.id === 'string' ? decodeURIComponent(query.id) : ''
  if (!couponId.value) errorMessage.value = '缺少卡券编号'
})

onShow(() => {
  pageActive = true
  void load()
})

onHide(() => {
  pageActive = false
  displayGeneration += 1
  clearTimers()
  if (couponId.value) void closeRewardCode(couponId.value)
})

onUnload(() => {
  pageActive = false
  displayGeneration += 1
  clearTimers()
  if (couponId.value) void closeRewardCode(couponId.value)
})
</script>

<style scoped lang="scss">
.page { min-height: 100vh; box-sizing: border-box; padding-bottom: 65px; padding-bottom: calc(65px + constant(safe-area-inset-bottom)); padding-bottom: calc(65px + env(safe-area-inset-bottom)); background: linear-gradient(180deg, #f6f9ff 0%, #ffffff 100%); }
.content { padding: 14px 16px 20px; }
.coupon-hero { padding: 20px; border-radius: 18px; background: linear-gradient(135deg, #4f46e5, #6d67ee); color: #ffffff; box-shadow: 0 10px 26px rgba(79, 70, 229, 0.2); }
.coupon-hero--used, .coupon-hero--expired { filter: grayscale(0.55); }
.coupon-hero text { display: block; }
.coupon-hero__top { display: flex; align-items: center; justify-content: space-between; }
.coupon-hero__type { font-size: 12px; opacity: 0.82; }
.coupon-hero__status { padding: 3px 9px; border-radius: 999px; background: rgba(255, 255, 255, 0.18); font-size: 12px; }
.coupon-hero__title { margin-top: 12px; font-size: 22px; font-weight: 700; }
.coupon-hero__description { margin-top: 8px; font-size: 13px; line-height: 1.6; opacity: 0.9; }
.code-card { margin-top: 12px; padding: 20px 16px; text-align: center; border: 1px solid #e6eaf2; border-radius: 18px; background: rgba(255, 255, 255, 0.98); box-shadow: 0 8px 24px rgba(31, 47, 77, 0.06); }
.code-card__label, .code-card__countdown, .code-card__seconds { display: block; }
.code-card__label { color: #1a1f2e; font-size: 15px; font-weight: 700; }
.code-card__image, .code-card__placeholder { width: 240px; height: 240px; margin: 14px auto 8px; }
.code-card__placeholder { display: flex; align-items: center; justify-content: center; border-radius: 12px; background: #f5f7fb; color: #8a94a6; font-size: 13px; }
.code-card__countdown { color: #8a94a6; font-size: 12px; }
.code-card__seconds { margin-top: 7px; color: #4f46e5; font-size: 12px; font-weight: 600; }
.coupon-facts { margin-top: 12px; padding: 4px 16px; border: 1px solid #e6eaf2; border-radius: 18px; background: rgba(255, 255, 255, 0.98); }
.coupon-facts view { padding: 12px 0; border-bottom: 1px solid #eef0f4; color: #30384a; font-size: 13px; line-height: 1.55; }
.coupon-facts view:last-child { border-bottom: 0; }
.fact-label { display: block; margin-bottom: 4px; color: #8a94a6; font-size: 12px; }
.coupon-state { padding: 64px 20px; text-align: center; color: #8a94a6; font-size: 13px; }
.coupon-state--error { color: #d14343; }
.retry-button { width: auto; margin: 14px auto 0; padding: 0 18px; border: 1px solid #d9deea; border-radius: 999px; background: #ffffff; color: #4f46e5; font-size: 13px; }
.code-canvas { position: fixed; left: -9999px; top: -9999px; }
</style>
