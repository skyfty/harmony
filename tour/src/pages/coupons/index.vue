<template>
  <view class="page">
    <MiniAuthRecovery />
    <PageHeader title="卡券中心" :show-back="false" />
    <view class="content">
      <view class="wallet-summary">
        <view>
          <text class="wallet-summary__title">我的卡券</text>
          <text class="wallet-summary__hint">出示动态券码即可由其他玩家协助核销</text>
        </view>
        <text class="wallet-summary__count">{{ visibleCoupons.length }}</text>
      </view>
      <view class="wallet-tabs">
        <view
          v-for="tab in tabs"
          :key="tab.value"
          class="wallet-tab"
          :class="{ 'wallet-tab--active': activeStatus === tab.value }"
          @tap="setStatus(tab.value)"
        >
          {{ tab.label }}
        </view>
      </view>
      <view v-if="loading" class="wallet-state">正在加载卡券…</view>
      <view v-else-if="errorMessage" class="wallet-state wallet-state--error">
        <text>{{ errorMessage }}</text>
        <button class="retry-button" @tap="reload">重新加载</button>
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
            <view class="wallet-card__heading">
              <text class="wallet-card__type">{{ coupon.type?.name || '卡券' }}</text>
              <text class="wallet-card__title">{{ coupon.title }}</text>
            </view>
            <text class="wallet-card__status">{{ statusLabel(coupon.status) }}</text>
          </view>
          <text class="wallet-card__description">{{ coupon.description }}</text>
          <view class="wallet-card__footer">
            <text>有效期至 {{ formatDate(coupon.expiresAt) }}</text>
            <text class="wallet-card__action">{{ coupon.status === 'unused' ? '查看券码 ›' : '查看详情 ›' }}</text>
          </view>
        </view>
      </view>
    </view>
    <BottomNav active="coupon" @navigate="handleNavigate" />
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { listRewardWallet, type WalletCoupon } from '@/api/mini/rewards'
import BottomNav from '@/components/BottomNav.vue'
import MiniAuthRecovery from '@/components/MiniAuthRecovery.vue'
import PageHeader from '@/components/PageHeader.vue'
import { redirectToNav, type NavKey } from '@/utils/navKey'

const tabs: Array<{ label: string; value: WalletCoupon['status'] | 'all' }> = [
  { label: '可用', value: 'unused' },
  { label: '已核销', value: 'used' },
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
          ? coupon.status === 'expired'
          : coupon.status === activeStatus.value,
      ),
)

function setStatus(value: WalletCoupon['status'] | 'all') {
  activeStatus.value = value
}

function statusLabel(status: WalletCoupon['status']): string {
  return { unused: '可使用', used: '已核销', expired: '已过期' }[status]
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString('zh-CN')
}

function openCoupon(id: string) {
  void uni.navigateTo({ url: `/pages/coupons/detail?id=${encodeURIComponent(id)}` })
}

function handleNavigate(key: NavKey) {
  redirectToNav(key)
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

<style scoped lang="scss">
.page {
  min-height: 100vh;
  box-sizing: border-box;
  padding-bottom: 65px;
  padding-bottom: calc(65px + constant(safe-area-inset-bottom));
  padding-bottom: calc(65px + env(safe-area-inset-bottom));
  background: linear-gradient(180deg, #f6f9ff 0%, #ffffff 100%);
}
.content { padding: 14px 16px 20px; }
.wallet-summary { display: flex; align-items: center; justify-content: space-between; padding: 16px; border: 1px solid #e6eaf2; border-radius: 18px; background: rgba(255, 255, 255, 0.98); box-shadow: 0 8px 24px rgba(31, 47, 77, 0.05); }
.wallet-summary__title, .wallet-summary__hint, .wallet-card text { display: block; }
.wallet-summary__title { color: #1a1f2e; font-size: 18px; font-weight: 700; }
.wallet-summary__hint { margin-top: 5px; color: #7a8599; font-size: 12px; }
.wallet-summary__count { display: flex; align-items: center; justify-content: center; width: 38px; height: 38px; border-radius: 12px; background: #eef0ff; color: #4f46e5; font-size: 18px; font-weight: 700; }
.wallet-tabs { display: flex; gap: 8px; margin: 12px 0; }
.wallet-tab { padding: 8px 13px; border-radius: 999px; background: rgba(255, 255, 255, 0.95); color: #55617a; font-size: 13px; }
.wallet-tab--active { background: #4f46e5; color: #ffffff; font-weight: 600; }
.wallet-list { display: flex; flex-direction: column; gap: 12px; }
.wallet-card { padding: 16px; border: 1px solid #e6eaf2; border-radius: 18px; background: rgba(255, 255, 255, 0.98); box-shadow: 0 8px 24px rgba(31, 47, 77, 0.06); }
.wallet-card--used, .wallet-card--expired { opacity: 0.62; }
.wallet-card__top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.wallet-card__heading { min-width: 0; }
.wallet-card__type { margin-bottom: 5px; color: #4f46e5; font-size: 11px; font-weight: 600; }
.wallet-card__title { color: #1a1f2e; font-size: 17px; font-weight: 700; }
.wallet-card__status { flex: none; padding: 4px 9px; border-radius: 999px; background: #eef0ff; color: #4f46e5; font-size: 12px; }
.wallet-card__description { display: -webkit-box; margin-top: 9px; overflow: hidden; color: #5f6b80; font-size: 13px; line-height: 1.55; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.wallet-card__footer { display: flex; align-items: center; justify-content: space-between; margin-top: 13px; padding-top: 11px; border-top: 1px solid #eef0f4; color: #8a94a6; font-size: 12px; }
.wallet-card__action { color: #4f46e5; font-weight: 600; }
.wallet-state { padding: 64px 20px; text-align: center; color: #8a94a6; font-size: 13px; }
.wallet-state--error { color: #d14343; }
.retry-button { width: auto; margin: 14px auto 0; padding: 0 18px; border: 1px solid #d9deea; border-radius: 999px; background: #ffffff; color: #4f46e5; font-size: 13px; }
</style>
