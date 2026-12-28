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

    <RealSceneCheckinIcon
      v-if="showCheckin"
      class="checkin-icon"
      :checked-in="checkedIn"
    />
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ScenicCouponTypeIcon } from '@/types/scenic';
import RealSceneCheckinIcon from '@/components/RealSceneCheckinIcon.vue';

const props = withDefaults(defineProps<{
  checkedIn?: boolean;
  couponTypes?: ScenicCouponTypeIcon[];
  showCheckin?: boolean;
  spread?: boolean;
}>(), {
  checkedIn: false,
  couponTypes: () => [],
  showCheckin: true,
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
  width: 26px;
  height: 26px;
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
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
  box-sizing: border-box;
}

.checkin-icon {
  flex-shrink: 0;
  margin-left: auto;
}

</style>
