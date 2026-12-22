<template>
  <view class="wallet-page">
    <view class="wallet-head">
      <text class="wallet-head__title">我的卡券</text>
      <text class="wallet-head__hint">卡券不可转让，核销时请出示动态券码</text>
    </view>
    <view class="wallet-tabs">
      <button
        v-for="tab in tabs"
        :key="tab.value"
        class="wallet-tab"
        :class="{ 'wallet-tab--active': activeStatus === tab.value }"
        @tap="setStatus(tab.value)"
      >
        {{ tab.label }}
      </button>
    </view>
    <view v-if="loading" class="wallet-state">正在加载卡券…</view>
    <view v-else-if="errorMessage" class="wallet-state wallet-state--error">
      <text>{{ errorMessage }}</text>
      <button @tap="reload">重新加载</button>
    </view>
    <view v-else-if="!visibleCoupons.length" class="wallet-state">这里还没有卡券</view>
    <view v-else class="wallet-list">
      <view
        v-for="coupon in visibleCoupons"
        :key="coupon.id"
        class="wallet-card"
        :class="`wallet-card--${coupon.status}`"
        @tap="openCoupon(coupon.id)"
      >
        <view class="wallet-card__top">
          <text class="wallet-card__title">{{ coupon.title }}</text>
          <text class="wallet-card__status">{{ statusLabel(coupon.status) }}</text>
        </view>
        <text class="wallet-card__description">{{ coupon.description }}</text>
        <text class="wallet-card__expiry">有效期至 {{ formatDate(coupon.expiresAt) }}</text>
        <text v-if="coupon.status === 'revoked'" class="wallet-card__reason">撤回原因：{{ coupon.revokeReason }}</text>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { listRewardWallet, type WalletCoupon } from '@/api/mini/rewards'

const tabs: Array<{ label: string; value: WalletCoupon['status'] | 'all' }> = [
  { label: '可用', value: 'unused' },
  { label: '已核销', value: 'redeemed' },
  { label: '已失效', value: 'expired' },
  { label: '全部', value: 'all' },
]
const coupons = ref<WalletCoupon[]>([])
const activeStatus = ref<WalletCoupon['status'] | 'all'>('unused')
const loading = ref(true)
const errorMessage = ref('')
const visibleCoupons = computed(() =>
  activeStatus.value === 'all'
    ? coupons.value
    : coupons.value.filter((coupon) =>
        activeStatus.value === 'expired'
          ? coupon.status === 'expired' || coupon.status === 'revoked'
          : activeStatus.value === 'unused'
            ? coupon.status === 'unused' || coupon.status === 'not-started'
            : coupon.status === activeStatus.value,
      ),
)

function setStatus(value: WalletCoupon['status'] | 'all') {
  activeStatus.value = value
}

function statusLabel(status: WalletCoupon['status']): string {
  return { 'not-started': '尚未生效', unused: '可使用', redeemed: '已核销', expired: '已过期', revoked: '已撤回' }[status]
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString('zh-CN')
}

function openCoupon(id: string) {
  void uni.navigateTo({ url: `/pages/coupons/detail?id=${encodeURIComponent(id)}` })
}

async function reload() {
  loading.value = true
  errorMessage.value = ''
  try {
    coupons.value = await listRewardWallet()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '卡券加载失败'
  } finally {
    loading.value = false
  }
}

onShow(() => {
  void reload()
})
</script>

<style scoped>
.wallet-page { min-height: 100vh; padding: 56px 18px 32px; background: #f6f2e9; color: #203047; box-sizing: border-box; }
.wallet-head { margin: 8px 4px 20px; }
.wallet-head__title, .wallet-head__hint, .wallet-card text { display: block; }
.wallet-head__title { font-size: 28px; font-weight: 800; }
.wallet-head__hint { margin-top: 6px; color: #7b7468; font-size: 13px; }
.wallet-tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.wallet-tab { flex: 1; padding: 8px 4px; border-radius: 20px; border: 0; background: #e9e3d8; color: #665f54; font-size: 13px; line-height: 1.4; }
.wallet-tab::after { border: 0; }
.wallet-tab--active { background: #203047; color: white; }
.wallet-list { display: flex; flex-direction: column; gap: 12px; }
.wallet-card { padding: 18px; border-radius: 18px; background: white; box-shadow: 0 8px 28px rgb(45 34 16 / 8%); }
.wallet-card--redeemed, .wallet-card--expired, .wallet-card--revoked { opacity: 0.62; }
.wallet-card__top { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; }
.wallet-card__title { font-size: 17px; font-weight: 750; color: #78420d; }
.wallet-card__status { flex: none; padding: 3px 8px; border-radius: 10px; background: #fff1d8; color: #9a5911; font-size: 12px; }
.wallet-card__description { margin-top: 8px; color: #465365; font-size: 14px; line-height: 1.55; }
.wallet-card__expiry, .wallet-card__reason { margin-top: 12px; color: #8b8376; font-size: 12px; }
.wallet-state { padding: 72px 20px; text-align: center; color: #7b7468; }
.wallet-state--error { color: #a23b32; }
.wallet-state button { margin-top: 16px; }
</style>
