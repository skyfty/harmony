<template>
  <view
    class="real-scene-checkin-icon"
    :class="{ 'real-scene-checkin-icon--completed': checkedIn }"
    :aria-label="checkedIn ? '已完成实景打卡' : '未完成实景打卡'"
    role="img"
  >
    <image
      class="real-scene-checkin-icon__image"
      :src="checkedIn
        ? '/static/images/real-scene-checkin-active.svg'
        : '/static/images/real-scene-checkin-inactive.svg'"
      mode="aspectFit"
      aria-hidden="true"
    />
  </view>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  checkedIn?: boolean;
}>(), {
  checkedIn: false,
});
</script>

<style scoped lang="scss">
.real-scene-checkin-icon {
  width: 22px;
  height: 22px;
  flex-shrink: 0;
}

.real-scene-checkin-icon--completed {
  filter: drop-shadow(0 1px 2px rgba(9, 104, 67, 0.24));
}

.real-scene-checkin-icon__image {
  display: block;
  width: 22px;
  height: 22px;
}
</style>
