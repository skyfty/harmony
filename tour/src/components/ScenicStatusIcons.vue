<template>
  <view class="status-dock" @tap.stop>
    <view
      v-if="couponTypes.length > 0"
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
          v-if="couponType.iconUrl"
          class="coupon-type-icon__image"
          :src="couponType.iconUrl"
          mode="aspectFill"
          aria-hidden="true"
        />
        <text v-else class="coupon-type-icon__fallback" aria-hidden="true">
          {{ couponTypeInitial(couponType) }}
        </text>
      </view>
      <text v-if="overflowCount > 0" class="coupon-overflow">+{{ overflowCount }}</text>
    </view>

    <view
      class="status-group checkin-icon"
      :class="{ 'checkin-icon--completed': checkedIn }"
      :aria-label="checkedIn ? '已完成实景打卡' : '未完成实景打卡'"
      role="img"
    >
      <view v-if="checkedIn" class="checkin-icon__check" aria-hidden="true">
        <view class="checkin-icon__check-short" />
        <view class="checkin-icon__check-long" />
      </view>
      <view v-else class="checkin-icon__pin" aria-hidden="true">
        <view class="checkin-icon__pin-dot" />
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ScenicCouponTypeIcon } from '@/types/scenic';

const props = withDefaults(defineProps<{
  checkedIn?: boolean;
  couponTypes?: ScenicCouponTypeIcon[];
}>(), {
  checkedIn: false,
  couponTypes: () => [],
});

const visibleCouponTypes = computed(() => props.couponTypes.slice(0, 3));
const overflowCount = computed(() => Math.max(0, props.couponTypes.length - visibleCouponTypes.value.length));
const couponGroupLabel = computed(() => {
  const names = props.couponTypes.map((item) => item.name || '卡券');
  return names.length ? `可获取卡券：${names.join('、')}` : '';
});

function couponTypeInitial(couponType: ScenicCouponTypeIcon): string {
  return Array.from((couponType.name || '券').trim())[0] || '券';
}
</script>

<style scoped lang="scss">
.status-dock {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px;
  border: 1px solid rgba(255, 255, 255, 0.78);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.92);
  box-shadow: 0 3px 10px rgba(28, 42, 68, 0.16);
}

.status-group {
  display: inline-flex;
  align-items: center;
}

.coupon-group {
  gap: 3px;
}

.coupon-type-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  overflow: hidden;
  border: 1px solid rgba(44, 111, 237, 0.2);
  border-radius: 6px;
  color: #205ec9;
  background: linear-gradient(145deg, #edf5ff 0%, #dbeaff 100%);
}

.coupon-type-icon__image {
  width: 100%;
  height: 100%;
  display: block;
}

.coupon-type-icon__fallback {
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
}

.coupon-overflow {
  min-width: 16px;
  color: #47617e;
  font-size: 9px;
  font-weight: 700;
  line-height: 20px;
  text-align: center;
}

.checkin-icon {
  position: relative;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 1.5px solid #8190a5;
  border-radius: 50%;
  color: #66758a;
  background: #f8fafc;
}

.checkin-icon--completed {
  border-color: #0e9b65;
  color: #ffffff;
  background: linear-gradient(145deg, #20c17f 0%, #078653 100%);
  box-shadow: 0 2px 6px rgba(7, 134, 83, 0.28);
}

.checkin-icon__pin {
  position: relative;
  width: 10px;
  height: 10px;
  border: 1.5px solid currentColor;
  border-radius: 50% 50% 50% 0;
  transform: rotate(-45deg) translate(1px, 1px);
}

.checkin-icon__pin-dot {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: currentColor;
}

.checkin-icon__check {
  position: relative;
  width: 14px;
  height: 11px;
}

.checkin-icon__check-short,
.checkin-icon__check-long {
  position: absolute;
  height: 2px;
  border-radius: 999px;
  background: #ffffff;
}

.checkin-icon__check-short {
  top: 6px;
  left: 1px;
  width: 6px;
  transform: rotate(45deg);
}

.checkin-icon__check-long {
  top: 4px;
  left: 4px;
  width: 11px;
  transform: rotate(-48deg);
}
</style>
