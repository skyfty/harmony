<template>
  <view :class="['status-dock', { 'status-dock--spread': spread }]" @tap.stop>
    <view
      v-if="visibleCouponTypes.length > 0"
      class="status-group coupon-group"
      :aria-label="couponGroupLabel"
      role="img"
    >
      <view
        v-for="couponType in visibleCouponTypes"
        :key="couponType.id"
        class="coupon-type-icon"
      >
        <image
          v-if="hasUsableCouponIcon(couponType)"
          class="coupon-type-icon__image"
          :src="couponType.iconUrl"
          mode="aspectFit"
          aria-hidden="true"
          @error="markCouponIconFailed(couponType)"
        />
        <text v-else class="coupon-type-icon__fallback" aria-hidden="true">
          {{ couponTypeInitial(couponType) }}
        </text>
      </view>
    </view>

    <view
      class="status-group checkin-icon"
      :class="{ 'checkin-icon--completed': checkedIn }"
      :aria-label="checkedIn ? '已完成实景打卡' : '未完成实景打卡'"
      role="img"
    >
      <image
        class="checkin-icon__image"
        :src="checkedIn
          ? '/static/images/real-scene-checkin-active.svg'
          : '/static/images/real-scene-checkin-inactive.svg'"
        mode="aspectFit"
        aria-hidden="true"
      />
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ScenicCouponTypeIcon } from '@/types/scenic';

const props = withDefaults(defineProps<{
  checkedIn?: boolean;
  couponTypes?: ScenicCouponTypeIcon[];
  spread?: boolean;
}>(), {
  checkedIn: false,
  couponTypes: () => [],
  spread: false,
});

const failedIconKeys = ref<Record<string, boolean>>({});
const visibleCouponTypes = computed(() => props.couponTypes);
const couponGroupLabel = computed(() => {
  const names = visibleCouponTypes.value.map((item) => item.name || '卡券');
  return names.length ? `可获取卡券：${names.join('、')}` : '';
});

function couponIconKey(couponType: ScenicCouponTypeIcon): string {
  return `${couponType.id}:${String(couponType.iconUrl || '').trim()}`;
}

function hasUsableCouponIcon(couponType: ScenicCouponTypeIcon): boolean {
  return Boolean(String(couponType.iconUrl || '').trim())
    && !failedIconKeys.value[couponIconKey(couponType)];
}

function couponTypeInitial(couponType: ScenicCouponTypeIcon): string {
  return Array.from((couponType.name || '券').trim())[0] || '券';
}

function markCouponIconFailed(couponType: ScenicCouponTypeIcon) {
  failedIconKeys.value = {
    ...failedIconKeys.value,
    [couponIconKey(couponType)]: true,
  };
}
</script>

<style scoped lang="scss">
.status-dock {
  display: inline-flex;
  align-items: flex-end;
  justify-content: flex-end;
  min-width: 0;
  max-width: 100%;
  gap: 5px;
}

.status-dock--spread {
  width: 100%;
  justify-content: flex-start;
}

.status-group {
  display: inline-flex;
  align-items: flex-end;
}

.coupon-group {
  min-width: 0;
  gap: 3px;
  flex-wrap: wrap;
  justify-content: flex-start;
}

.coupon-type-icon {
  display: block;
  width: 18px;
  height: 18px;
  flex-shrink: 0;
}

.coupon-type-icon__image {
  width: 100%;
  height: 100%;
  display: block;
}

.coupon-type-icon__fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  border: 1px solid rgba(44, 111, 237, 0.2);
  border-radius: 5px;
  color: #205ec9;
  background: linear-gradient(145deg, #edf5ff 0%, #dbeaff 100%);
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  box-sizing: border-box;
}

.checkin-icon {
  position: relative;
  justify-content: center;
  flex-shrink: 0;
  margin-left: auto;
  width: 22px;
  height: 22px;
}

.checkin-icon--completed {
  filter: drop-shadow(0 1px 2px rgba(9, 104, 67, 0.24));
}

.checkin-icon__image {
  display: block;
  width: 22px;
  height: 22px;
}

</style>
