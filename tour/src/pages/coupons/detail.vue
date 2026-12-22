<template>
  <view class="coupon-detail">
    <view class="coupon-detail__head">
      <button class="back-button" @tap="goBack">‹</button>
      <text class="coupon-detail__heading">卡券详情</text>
    </view>
    <view v-if="errorMessage" class="coupon-state coupon-state--error">
      <text>{{ errorMessage }}</text>
      <button @tap="load">重新加载</button>
    </view>
    <view v-else-if="!coupon" class="coupon-state">正在加载…</view>
    <template v-else>
      <view class="coupon-hero" :class="`coupon-hero--${coupon.status}`">
        <text class="coupon-hero__status">{{ statusLabel(coupon.status) }}</text>
        <text class="coupon-hero__title">{{ coupon.title }}</text>
        <text class="coupon-hero__description">{{ coupon.description }}</text>
      </view>
      <view v-if="coupon.status === 'unused'" class="code-card">
        <text class="code-card__label">向其他玩家出示动态券码</text>
        <image v-if="codeImage" class="code-card__image" :src="codeImage" mode="aspectFit" />
        <view v-else class="code-card__placeholder">{{ codeError || '正在生成安全券码…' }}</view>
        <text class="code-card__countdown">券码每 30 秒更新，截图不能长期使用</text>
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
</template>

<script setup lang="ts">
import { computed, getCurrentInstance, ref } from 'vue'
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import QRCode from 'qrcode'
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

function goBack() {
  void uni.navigateBack()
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

<style scoped>
.coupon-detail { min-height: 100vh; padding: 44px 18px 40px; box-sizing: border-box; background: #f4efe5; color: #233144; }
.coupon-detail__head { display: flex; align-items: center; margin-bottom: 18px; }
.coupon-detail__heading { margin: 0 auto; padding-right: 50px; font-size: 18px; font-weight: 750; }
.back-button { width: 40px; height: 40px; margin: 0; padding: 0; border-radius: 50%; border: 0; background: #ffffff; font-size: 28px; line-height: 36px; }
.coupon-hero { padding: 24px; border-radius: 22px 22px 12px 12px; background: linear-gradient(140deg, #263b56, #16273d); color: white; }
.coupon-hero--redeemed, .coupon-hero--expired, .coupon-hero--revoked { filter: grayscale(.55); }
.coupon-hero text { display: block; }
.coupon-hero__status { font-size: 12px; opacity: .78; }
.coupon-hero__title { margin-top: 8px; font-size: 23px; font-weight: 800; }
.coupon-hero__description { margin-top: 10px; font-size: 14px; line-height: 1.6; opacity: .88; }
.code-card { margin-top: -2px; padding: 24px 18px; text-align: center; border-radius: 12px 12px 22px 22px; background: white; box-shadow: 0 12px 34px rgb(49 39 23 / 9%); }
.code-card__label, .code-card__countdown, .code-card__seconds { display: block; }
.code-card__label { font-weight: 750; font-size: 16px; }
.code-card__image, .code-card__placeholder { width: 250px; height: 250px; margin: 16px auto 8px; }
.code-card__placeholder { display: flex; align-items: center; justify-content: center; border-radius: 12px; background: #f4f4f4; color: #888; }
.code-card__countdown { color: #7b7469; font-size: 12px; }
.code-card__seconds { margin-top: 8px; color: #b36a17; font-size: 12px; }
.coupon-facts { margin-top: 16px; padding: 8px 18px; border-radius: 18px; background: white; }
.coupon-facts view { padding: 13px 0; border-bottom: 1px solid #eee9df; font-size: 14px; line-height: 1.55; }
.coupon-facts view:last-child { border-bottom: 0; }
.fact-label { display: block; margin-bottom: 4px; color: #8b8376; font-size: 12px; }
.coupon-state { padding: 80px 20px; text-align: center; }
.coupon-state--error { color: #a23b32; }
.code-canvas { position: fixed; left: -9999px; top: -9999px; }
</style>
