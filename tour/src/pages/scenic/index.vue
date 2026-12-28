<template>
  <view class="page">
    <MiniAuthRecovery />
    <RouteLoadingOverlay
      v-if="isInitialLoading"
      title="景点列表加载中"
      subtitle="正在为你准备全量景点"
      hint="马上就能开始探索"
      compact
    />
    <PageHeader :title="headerTitle" />

    <view class="content">
      <view class="search-box">
        <input
          v-model="keyword"
          class="search-input"
          type="text"
          placeholder="请输入景点名称"
          confirm-type="search"
          @input="handleKeywordInput"
          @confirm="handleSearch"
        />
        <view class="search-button" @tap="handleSearch" role="button" aria-label="搜索">
          <image class="search-icon" src="/static/images/fangdajing.png" mode="aspectFit" aria-hidden="true" />
        </view>
      </view>

      <view class="filter-tabs">
        <view :class="['tab', { active: activeFilter === 'all' }]" @tap="setFilter('all')">全部景区</view>
        <view :class="['tab', { active: activeFilter === 'hot' }]" @tap="setFilter('hot')">热门景区</view>
        <view :class="['tab', { active: activeFilter === 'featured' }]" @tap="setFilter('featured')">精选景区</view>
      </view>

      <view class="section-title">
        <text class="section-text">{{ headerTitle }}</text>
      </view>

      <view class="grid">
        <view
          v-for="scenic in filtered"
          :key="scenic.id"
          class="card-item"
        >
          <ScenicCard
            :name="scenic.title"
              :distance="scenic.distance"
              :rating-count="scenic.ratingCount"
              :address="scenic.address"
            :summary="null"
            :cover-url="scenic.coverImage || ''"
            :rating="scenic.averageRating"
            :is-featured="scenic.isFeatured"
            :is-hot="scenic.isHot"
            :real-scene-checked-in="scenic.realSceneCheckedIn"
            :show-status-icons="true"
            :available-coupon-types="scenic.availableCouponTypes"
            variant="list"
            :progress-percent="resolveScenicProgress(scenic.id).percent"
            :progress-text="resolveScenicProgress(scenic.id).description"
            @tap="openDetail(scenic.id)"
          />
        </view>
      </view>

      <view v-if="!filtered.length" class="empty">
        <text>没有找到景区</text>
      </view>
    </view>

    <BottomNav active="scenic" @navigate="handleNavigate" />
  </view>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { guardedNavigateTo } from '@/utils/navigationGuard'

import BottomNav from '@/components/BottomNav.vue'
import MiniAuthRecovery from '@/components/MiniAuthRecovery.vue'
import PageHeader from '@/components/PageHeader.vue'
import RouteLoadingOverlay from '@/components/RouteLoadingOverlay.vue'
import ScenicCard from '@/components/ScenicCard.vue'
import { listScenics } from '@/api/mini'
import { listAchievements } from '@/api/mini/achievements'
import { redirectToNav, type NavKey } from '@/utils/navKey'
import type { ScenicCheckinProgressItem } from '@/types/achievement'
import type { ScenicSummary } from '@/types/scenic'
import { REAL_SCENE_CHECKIN_UPDATED_EVENT } from '@/services/realSceneCheckin'

type ScenicListItem = ScenicSummary & {
  isFeatured?: boolean
  isHot?: boolean
}

const keyword = ref('')
const scenics = ref<ScenicListItem[]>([])
const scenicCheckinProgresses = ref<ScenicCheckinProgressItem[]>([])
const isInitialLoading = ref(true)
const listScenicsSafe = listScenics as (query?: { featured?: boolean; q?: string }) => Promise<ScenicListItem[]>
type ScenicFilter = 'all' | 'hot' | 'featured'

const activeFilter = ref<ScenicFilter>('all')

const headerTitle = computed(() => {
  if (activeFilter.value === 'hot') return '热门景区'
  if (activeFilter.value === 'featured') return '精选景区'
  return '全部景区'
})

onLoad((query) => {
  const nextKeyword = typeof query?.q === 'string' ? query.q.trim() : ''
  const nextFilter = query?.filter === 'hot' || query?.filter === 'featured' ? query.filter : 'all'

  keyword.value = nextKeyword
  activeFilter.value = nextFilter
})

function setFilter(f: ScenicFilter) {
  activeFilter.value = f
}
let debounceTimer: ReturnType<typeof setTimeout> | null = null

async function reload(searchKeyword?: string) {
  const q = searchKeyword?.trim()
  const all = await listScenicsSafe(q ? { q } : undefined)
  scenics.value = Array.isArray(all) ? all : []
}

async function loadInitialData() {
  try {
    await reload(keyword.value)
  } catch {
    void uni.showToast({ title: '加载失败', icon: 'none' })
  } finally {
    isInitialLoading.value = false
  }
}

onMounted(() => {
  void loadInitialData()
  void loadScenicCheckinProgresses()
})

function handleRealSceneCheckinUpdated(payload: { sceneSpotId?: string }) {
  if (!payload?.sceneSpotId) return
  scenics.value = scenics.value.map((scenic) => (
    scenic.id === payload.sceneSpotId
      ? { ...scenic, realSceneCheckedIn: true }
      : scenic
  ))
}

uni.$on(REAL_SCENE_CHECKIN_UPDATED_EVENT, handleRealSceneCheckinUpdated)
onUnmounted(() => {
  uni.$off(REAL_SCENE_CHECKIN_UPDATED_EVENT, handleRealSceneCheckinUpdated)
})

onShow(() => {
  if (!isInitialLoading.value) {
    void reload(keyword.value).catch(() => undefined)
    void loadScenicCheckinProgresses()
  }
})

const filtered = computed(() => {
  const k = keyword.value.trim()
  let list = Array.isArray(scenics.value) ? scenics.value.slice() : []

  if (k) {
    list = list.filter((s) => (s.title || '').includes(k) || (s.description || '').includes(k))
  }

  if (activeFilter.value === 'hot') {
    list = list.filter((s) => !!s.isHot)
  } else if (activeFilter.value === 'featured') {
    list = list.filter((s) => !!s.isFeatured)
  }

  return list
})

function handleKeywordInput() {
  if (debounceTimer) {
    clearTimeout(debounceTimer)
  }

  debounceTimer = setTimeout(() => {
    void reload(keyword.value).catch(() => {
      void uni.showToast({ title: '加载失败', icon: 'none' })
    })
  }, 300)
}

function handleSearch() {
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }

  void reload(keyword.value).catch(() => {
    void uni.showToast({ title: '加载失败', icon: 'none' })
  })
}

function openDetail(id: string) {
  const url = `/pages/scenic/detail?id=${encodeURIComponent(id)}`;
  void guardedNavigateTo(url);
}

function handleNavigate(key: NavKey) {
  redirectToNav(key)
}

function resolveScenicProgress(_scenicId: string): { percent: number; description: string } {
  const progress = scenicCheckinProgresses.value.find((item) => item.scenicId === _scenicId) ?? null
  const checked = getSafeCount(progress?.checkedCount)
  const total = getSafeCount(progress?.totalCount)
  const ratio = total > 0 ? Math.min(checked / total, 1) : 0

  return {
    percent: Math.round(ratio * 100),
    description:
      ratio >= 1 && total > 0
        ? '已完成该景区所有景点打卡'
        : total > 0
          ? `已完成该景区${checked}/${total}个景点打卡`
          : '暂未开始该景区景点打卡',
  }
}

async function loadScenicCheckinProgresses(): Promise<void> {
  try {
    const achievementData = await listAchievements()
    scenicCheckinProgresses.value = achievementData.scenicCheckinProgresses
  } catch {
    scenicCheckinProgresses.value = []
  }
}

function getSafeCount(value: number | undefined): number {
  if (!Number.isFinite(value)) {
    return 0
  }
  return Math.max(Number(value), 0)
}
</script>

<style scoped lang="scss">
.page {
  min-height: 100vh;
  /* 更换为更柔和的渐变背景，提升视觉体验 */
  background: linear-gradient(180deg, #f6f9ff 0%, #ffffff 100%);
  padding-bottom: 65px;
  padding-bottom: calc(65px + constant(safe-area-inset-bottom));
  padding-bottom: calc(65px + env(safe-area-inset-bottom));
}

.header {
  padding: 16px 16px 10px;
}

.search-box {
  margin-top: 12px;
  display: flex;
  align-items: center;
  height: 36px;
  padding: 0 12px;
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.98);
  border: 1px solid #e6eaf2;
}
.search-input {
  flex: 1;
  font-size: 13px;
  color: #55617a;
  background: transparent;
  border: none;
  outline: none;
  padding: 0;
}
.search-button {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border-radius: 0;
  background: transparent;
}
.search-button-text {
  display: none;
}

.search-icon {
  width: 24px;
  height: 24px;
  color: #7b74e7;
  flex-shrink: 0;
}

.filter-tabs {
  display: flex;
  gap: 8px;
  margin: 12px 0;
  background: transparent;
}

.tab {
  padding: 8px 12px;
  background: rgba(255,255,255,0.95);
  border-radius: 999px;
  font-size: 13px;
  color: #55617a;
  box-shadow: 0 6px 14px rgba(23, 43, 77, 0.06);
}

.tab.active {
  background: #7b74e7;
  color: #fff;
  box-shadow: 0 8px 18px rgba(123,116,231,0.16);
}

.clear-icon {
  font-size: 14px;
  color: #a8b0c1;
}

.content {
  padding: 0 16px 18px;
}

.section-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 6px 0 10px;
}

.section-text {
  font-size: 14px;
  font-weight: 600;
  color: #1a1f2e;
}

.grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 12px;
}

.card-item {
  overflow: visible;
}

.empty {
  padding: 40px 0;
  text-align: center;
  color: #8a94a6;
}
</style>
