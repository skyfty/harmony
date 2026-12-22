<template>
  <view class="merchant-page">
    <view class="merchant-head">
      <text class="merchant-head__eyebrow">商家工作台</text>
      <text class="merchant-head__title">卡券核销</text>
      <text class="merchant-head__hint">扫码只取得核销资格，确认后才真正使用卡券</text>
    </view>
    <view v-if="loading" class="merchant-state">正在确认员工权限…</view>
    <view v-else-if="!staff.eligible" class="merchant-panel">
      <text class="merchant-panel__title">绑定员工邀请</text>
      <text class="merchant-panel__desc">请向平台管理员获取一次性邀请令牌。绑定后只获得所分配门店的核销权限。</text>
      <input v-model="inviteToken" class="merchant-input" placeholder="输入员工邀请令牌" />
      <button class="merchant-primary" :disabled="!inviteToken.trim() || binding" @tap="bind">绑定并继续</button>
    </view>
    <template v-else>
      <view v-if="!preview" class="merchant-panel">
        <text class="merchant-panel__staff">{{ staff.name }} · {{ staff.stores.length }} 家授权门店</text>
        <button class="merchant-primary" @tap="scanCustomerCode">扫描顾客动态券码</button>
        <view v-if="isDev" class="dev-scan">
          <text>本地调试扫码</text>
          <input v-model="manualCode" class="merchant-input" placeholder="粘贴券码 URL 或 token" />
          <button class="merchant-secondary" :disabled="!manualCode.trim()" @tap="consumeScanned(manualCode)">模拟扫码</button>
        </view>
      </view>
      <view v-else-if="!result" class="merchant-panel">
        <text class="merchant-panel__title">{{ preview.coupon.title }}</text>
        <text class="merchant-panel__desc">{{ preview.coupon.description }}</text>
        <text class="merchant-panel__fact">使用条件：{{ preview.coupon.conditions || '无额外说明' }}</text>
        <text class="merchant-panel__fact">有效期至：{{ formatDateTime(preview.coupon.expiresAt) }}</text>
        <text class="merchant-panel__label">核销门店</text>
        <picker :range="preview.allowedStores" range-key="name" :value="storeIndex" @change="selectStore">
          <view class="merchant-picker">{{ selectedStore?.name || '请选择门店' }} ›</view>
        </picker>
        <text class="merchant-panel__countdown">请在 {{ secondsLeft }} 秒内确认，超时后需重新扫码</text>
        <button class="merchant-primary" :disabled="!selectedStore || confirming" @tap="confirmRedemption">
          {{ confirming ? '正在核销…' : '确认核销' }}
        </button>
        <button class="merchant-secondary" @tap="reset">取消</button>
      </view>
      <view v-else class="merchant-success">
        <text class="merchant-success__mark">✓</text>
        <text class="merchant-success__title">核销成功</text>
        <text>{{ result.storeName }} · {{ formatDateTime(result.redeemedAt) }}</text>
        <button class="merchant-primary" @tap="reset">继续扫码</button>
      </view>
    </template>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import {
  bindRewardStaff,
  exchangeRewardScanToken,
  getRewardStaffContext,
  redeemRewardCoupon,
  resolveRewardScan,
  type RedemptionPreview,
  type RedemptionResult,
  type StaffContext,
} from '@/api/mini/rewards'

const loading = ref(true)
const binding = ref(false)
const confirming = ref(false)
const staff = ref<StaffContext>({ eligible: false, stores: [] })
const inviteToken = ref('')
const manualCode = ref('')
const preview = ref<RedemptionPreview | null>(null)
const result = ref<RedemptionResult | null>(null)
const storeIndex = ref(0)
const secondsLeft = ref(0)
const isDev = import.meta.env.DEV
const selectedStore = computed(() => preview.value?.allowedStores[storeIndex.value] ?? null)
let nativeToken = ''
let countdown: ReturnType<typeof setInterval> | null = null
let operationId = ''

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString('zh-CN')
}

function newOperationId(): string {
  return `rd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`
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
  storeIndex.value = 0
  operationId = ''
  manualCode.value = ''
}

async function loadStaff() {
  loading.value = true
  try {
    staff.value = await getRewardStaffContext()
  } catch (error) {
    staff.value = { eligible: false, stores: [] }
    void uni.showToast({ title: error instanceof Error ? error.message : '员工权限加载失败', icon: 'none' })
  } finally {
    loading.value = false
  }
}

async function bind() {
  binding.value = true
  try {
    await bindRewardStaff(inviteToken.value.trim())
    inviteToken.value = ''
    await loadStaff()
  } catch (error) {
    void uni.showToast({ title: error instanceof Error ? error.message : '绑定失败', icon: 'none' })
  } finally {
    binding.value = false
  }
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

async function consumeScanned(raw: string) {
  try {
    const exchanged = await exchangeRewardScanToken(extractToken(raw))
    preview.value = await resolveRewardScan(exchanged.proofCode)
    storeIndex.value = preview.value.allowedStores.length === 1 ? 0 : -1
    operationId = newOperationId()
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

function selectStore(event: any) {
  storeIndex.value = Number(event.detail.value)
}

async function confirmRedemption() {
  const store = selectedStore.value
  if (!store || !preview.value || secondsLeft.value <= 0) return
  confirming.value = true
  try {
    result.value = await redeemRewardCoupon({
      operationId,
      proofCode: preview.value.proofCode,
      storeId: store.id,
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

onShow(() => {
  void loadStaff().then(async () => {
    if (staff.value.eligible && nativeToken) {
      const token = nativeToken
      nativeToken = ''
      await consumeScanned(token)
    }
  })
})

onUnload(() => {
  if (countdown) clearInterval(countdown)
})
</script>

<style scoped>
.merchant-page { min-height: 100vh; padding: 48px 18px 36px; box-sizing: border-box; background: #111d2d; color: #eaf1f8; }
.merchant-head { margin: 8px 4px 22px; }
.merchant-head text, .merchant-panel text { display: block; }
.merchant-head__eyebrow { color: #e7aa52; font-size: 12px; letter-spacing: .12em; }
.merchant-head__title { margin-top: 5px; font-size: 28px; font-weight: 800; }
.merchant-head__hint { margin-top: 6px; color: #a7b4c3; font-size: 13px; }
.merchant-panel, .merchant-success { padding: 22px; border: 1px solid #334357; border-radius: 20px; background: #18283b; }
.merchant-panel__staff { margin-bottom: 18px; color: #aebbc8; font-size: 13px; }
.merchant-panel__title { font-size: 21px; font-weight: 750; }
.merchant-panel__desc { margin-top: 8px; color: #b4c0cd; font-size: 14px; line-height: 1.6; }
.merchant-panel__fact { margin-top: 12px; color: #d4dce5; font-size: 13px; }
.merchant-panel__label { margin-top: 20px; font-size: 12px; color: #93a3b5; }
.merchant-panel__countdown { margin: 12px 0; color: #e7aa52; font-size: 12px; }
.merchant-input, .merchant-picker { box-sizing: border-box; width: 100%; margin-top: 10px; padding: 12px; border: 1px solid #405269; border-radius: 10px; background: #101c2b; color: white; }
.merchant-primary, .merchant-secondary { margin-top: 12px; border-radius: 11px; }
.merchant-primary { border: 0; background: #e18a20; color: #172235; font-weight: 750; }
.merchant-secondary { border: 1px solid #50637a; background: transparent; color: #dfe8f0; }
.dev-scan { margin-top: 22px; padding-top: 16px; border-top: 1px dashed #3d5066; color: #9dacbd; font-size: 12px; }
.merchant-success { text-align: center; }
.merchant-success text { display: block; }
.merchant-success__mark { width: 62px; height: 62px; margin: 6px auto 14px; border-radius: 50%; background: #1d7c58; font-size: 36px; line-height: 62px; }
.merchant-success__title { margin-bottom: 8px; font-size: 23px; font-weight: 800; }
.merchant-state { padding: 80px 20px; text-align: center; color: #a9b6c5; }
</style>
