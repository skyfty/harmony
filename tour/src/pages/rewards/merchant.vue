<template>
  <view class="redeem-page">
    <view class="redeem-head">
      <text class="redeem-head__eyebrow">卡券核销</text>
      <text class="redeem-head__title">扫描他人的动态券码</text>
      <text class="redeem-head__hint">任何已登录玩家都可以帮助核销，不能核销自己的卡券</text>
    </view>
    <view v-if="!preview && !result" class="redeem-panel">
      <button class="primary" @tap="scanCustomerCode">打开扫一扫</button>
      <view v-if="isDev" class="dev-scan">
        <text>本地 H5 调试</text>
        <input v-model="manualCode" class="redeem-input" placeholder="粘贴顾客动态券码 URL" />
        <button class="secondary" :disabled="!manualCode.trim()" @tap="consumeScanned(manualCode)">模拟扫码</button>
      </view>
    </view>
    <view v-else-if="preview && !result" class="redeem-panel">
      <text class="redeem-panel__title">{{ preview.coupon.title }}</text>
      <text class="redeem-panel__description">{{ preview.coupon.description }}</text>
      <text v-if="preview.coupon.typeName" class="redeem-panel__fact">类型：{{ preview.coupon.typeName }}</text>
      <text class="redeem-panel__fact">有效期至：{{ formatDateTime(preview.coupon.expiresAt) }}</text>
      <text class="redeem-panel__countdown">请在 {{ secondsLeft }} 秒内确认，超时后重新扫码</text>
      <button class="primary" :disabled="confirming || secondsLeft <= 0" @tap="confirmRedemption">
        {{ confirming ? '正在核销…' : '确认核销' }}
      </button>
      <button class="secondary" @tap="reset">取消</button>
    </view>
    <view v-else class="redeem-success">
      <text class="redeem-success__mark">✓</text>
      <text class="redeem-success__title">核销成功</text>
      <text>{{ formatDateTime(result!.redeemedAt) }}</text>
      <button class="primary" @tap="reset">继续扫码</button>
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { onLoad, onUnload } from '@dcloudio/uni-app'
import {
  exchangeRewardScanToken,
  redeemRewardCoupon,
  resolveRewardScan,
  type RedemptionPreview,
  type RedemptionResult,
} from '@/api/mini/rewards'

const preview = ref<RedemptionPreview | null>(null)
const result = ref<RedemptionResult | null>(null)
const manualCode = ref('')
const confirming = ref(false)
const secondsLeft = ref(0)
const isDev = import.meta.env.DEV
let nativeToken = ''
let countdown: ReturnType<typeof setInterval> | null = null
let operationId = ''

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString('zh-CN')
}

function createOperationId(): string {
  return `rd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`
}

function extractToken(value: string): string {
  const text = value.trim()
  try {
    const url = new URL(text)
    const direct = url.searchParams.get('code')
    if (direct) return direct
    const hashQuery = url.hash.includes('?') ? url.hash.slice(url.hash.indexOf('?') + 1) : ''
    return new URLSearchParams(hashQuery).get('code') || text
  } catch {
    return text
  }
}

function startCountdown(expiresAt: string) {
  if (countdown) clearInterval(countdown)
  const deadline = new Date(expiresAt).getTime()
  const update = () => {
    secondsLeft.value = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
    if (secondsLeft.value <= 0 && countdown) {
      clearInterval(countdown)
      countdown = null
    }
  }
  update()
  countdown = setInterval(update, 1000)
}

function reset() {
  if (countdown) clearInterval(countdown)
  countdown = null
  preview.value = null
  result.value = null
  manualCode.value = ''
  operationId = ''
}

async function consumeScanned(raw: string) {
  try {
    const exchanged = await exchangeRewardScanToken(extractToken(raw))
    preview.value = await resolveRewardScan(exchanged.proofCode)
    operationId = createOperationId()
    startCountdown(preview.value.expiresAt)
  } catch (error) {
    reset()
    void uni.showToast({ title: error instanceof Error ? error.message : '无法识别该券码', icon: 'none' })
  }
}

function scanCustomerCode() {
  uni.scanCode({
    onlyFromCamera: true,
    scanType: ['qrCode'],
    success: (response) => void consumeScanned(response.result),
    fail: (error) => {
      if (!String(error?.errMsg || '').includes('cancel')) {
        void uni.showToast({ title: '扫码失败，请重试', icon: 'none' })
      }
    },
  })
}

async function confirmRedemption() {
  if (!preview.value || secondsLeft.value <= 0) return
  confirming.value = true
  try {
    result.value = await redeemRewardCoupon({
      operationId,
      proofCode: preview.value.proofCode,
    })
    if (countdown) clearInterval(countdown)
  } catch (error) {
    void uni.showToast({ title: error instanceof Error ? error.message : '核销失败', icon: 'none' })
  } finally {
    confirming.value = false
  }
}

onLoad((query) => {
  nativeToken = typeof query?.token === 'string' ? decodeURIComponent(query.token) : ''
})

onLoad(() => {
  if (nativeToken) {
    const token = nativeToken
    nativeToken = ''
    void consumeScanned(token)
  }
})

onUnload(() => {
  if (countdown) clearInterval(countdown)
})
</script>

<style scoped>
.redeem-page { min-height: 100vh; padding: 48px 18px 36px; box-sizing: border-box; background: #111d2d; color: #eaf1f8; }
.redeem-head { margin: 8px 4px 22px; }
.redeem-head text, .redeem-panel text, .redeem-success text { display: block; }
.redeem-head__eyebrow { color: #e7aa52; font-size: 12px; letter-spacing: .12em; }
.redeem-head__title { margin-top: 5px; font-size: 27px; font-weight: 800; }
.redeem-head__hint { margin-top: 6px; color: #a7b4c3; font-size: 13px; line-height: 1.5; }
.redeem-panel, .redeem-success { padding: 22px; border: 1px solid #334357; border-radius: 20px; background: #18283b; }
.redeem-panel__title { font-size: 21px; font-weight: 750; }
.redeem-panel__description { margin-top: 8px; color: #b4c0cd; font-size: 14px; line-height: 1.6; }
.redeem-panel__fact { margin-top: 12px; color: #d4dce5; font-size: 13px; }
.redeem-panel__countdown { margin: 16px 0 10px; color: #e7aa52; font-size: 12px; }
.redeem-input { box-sizing: border-box; width: 100%; margin-top: 10px; padding: 12px; border: 1px solid #405269; border-radius: 10px; background: #101c2b; color: white; }
.primary, .secondary { margin-top: 12px; border-radius: 11px; }
.primary { border: 0; background: #e18a20; color: #172235; font-weight: 750; }
.secondary { border: 1px solid #50637a; background: transparent; color: #dfe8f0; }
.dev-scan { margin-top: 22px; padding-top: 16px; border-top: 1px dashed #3d5066; color: #9dacbd; font-size: 12px; }
.redeem-success { text-align: center; }
.redeem-success__mark { width: 62px; height: 62px; margin: 6px auto 14px; border-radius: 50%; background: #1d7c58; font-size: 36px; line-height: 62px; }
.redeem-success__title { margin-bottom: 8px; font-size: 23px; font-weight: 800; }
</style>
