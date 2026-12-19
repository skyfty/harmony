<template>
  <view
    class="scene-loader"
    :class="[
      `scene-loader--stage-${resolvedStage}`,
      {
        'is-error': hasError,
        'is-indeterminate': progressPercent === null,
      },
    ]"
    role="status"
    :aria-live="hasError ? 'assertive' : 'polite'"
    :aria-label="hasError ? errorMessage : statusLabel"
  >
    <view class="scene-loader__world" aria-hidden="true">
        <view class="scene-loader__sky"></view>
        <view class="scene-loader__sun">
          <view class="scene-loader__sun-halo"></view>
        </view>

        <view class="scene-loader__cloud scene-loader__cloud--one"></view>
        <view class="scene-loader__cloud scene-loader__cloud--two"></view>

        <view class="scene-loader__bird scene-loader__bird--one"></view>
        <view class="scene-loader__bird scene-loader__bird--two"></view>
        <view class="scene-loader__bird scene-loader__bird--three"></view>

        <view class="scene-loader__sketch"></view>
        <view class="scene-loader__fragment scene-loader__fragment--one"></view>
        <view class="scene-loader__fragment scene-loader__fragment--two"></view>
        <view class="scene-loader__fragment scene-loader__fragment--three"></view>
        <view class="scene-loader__fragment scene-loader__fragment--four"></view>
        <view class="scene-loader__fragment scene-loader__fragment--five"></view>
        <view class="scene-loader__fragment scene-loader__fragment--six"></view>

        <view class="scene-loader__ridge scene-loader__ridge--back"></view>
        <view class="scene-loader__ridge scene-loader__ridge--middle"></view>
        <view class="scene-loader__ridge scene-loader__ridge--side"></view>
        <view class="scene-loader__hill-light"></view>
        <view class="scene-loader__ground"></view>

        <view class="scene-loader__tree scene-loader__tree--left">
          <view class="scene-loader__trunk"></view>
          <view class="scene-loader__crown scene-loader__crown--low"></view>
          <view class="scene-loader__crown scene-loader__crown--mid"></view>
          <view class="scene-loader__crown scene-loader__crown--top"></view>
        </view>
        <view class="scene-loader__tree scene-loader__tree--right">
          <view class="scene-loader__trunk"></view>
          <view class="scene-loader__crown scene-loader__crown--low"></view>
          <view class="scene-loader__crown scene-loader__crown--mid"></view>
          <view class="scene-loader__crown scene-loader__crown--top"></view>
        </view>

        <view class="scene-loader__flower scene-loader__flower--one"></view>
        <view class="scene-loader__flower scene-loader__flower--two"></view>
        <view class="scene-loader__flower scene-loader__flower--three"></view>
        <view class="scene-loader__flower scene-loader__flower--four"></view>
        <view class="scene-loader__breeze scene-loader__breeze--one"></view>
        <view class="scene-loader__breeze scene-loader__breeze--two"></view>
    </view>

    <view v-if="hasError" class="scene-loader__error">
      <text>{{ errorMessage }}</text>
    </view>
    <view v-else class="scene-loader__status">
      <view class="scene-loader__caption">
        <view class="scene-loader__status-mark" aria-hidden="true"></view>
        <text class="scene-loader__label">{{ statusLabel }}</text>
        <text v-if="progressPercent !== null" class="scene-loader__percent">
          {{ progressPercent }}%
        </text>
      </view>
      <view v-if="progressPercent !== null" class="scene-loader__progress" aria-hidden="true">
        <view
          class="scene-loader__progress-fill"
          :style="{ width: `${progressPercent}%` }"
        ></view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed } from 'vue';

// The scene grows through four cumulative visual stages as loading advances.
type SceneLoadingStage = 0 | 1 | 2 | 3;

const props = withDefaults(
  defineProps<{
    progress?: number | null;
    stage?: SceneLoadingStage;
    label?: string;
    error?: string | null;
  }>(),
  {
    progress: null,
    stage: 0,
    label: '正在准备场景',
    error: '',
  },
);

const errorMessage = computed(() => (typeof props.error === 'string' ? props.error.trim() : ''));
const hasError = computed(() => errorMessage.value.length > 0);
const statusLabel = computed(() => props.label?.trim() || '正在准备场景');
const resolvedStage = computed<SceneLoadingStage>(() => {
  const stage = Math.round(props.stage);
  return Math.max(0, Math.min(3, stage)) as SceneLoadingStage;
});
const progressPercent = computed<number | null>(() => {
  if (props.progress === null || props.progress === undefined || !Number.isFinite(props.progress)) {
    return null;
  }
  return Math.max(0, Math.min(100, Math.round(props.progress)));
});
</script>

<style scoped>
.scene-loader {
  position: relative;
  isolation: isolate;
  width: min(86vw, 352px);
  color: #173f3a;
  pointer-events: none;
}

.scene-loader::before,
.scene-loader::after {
  content: '';
  position: absolute;
  z-index: -1;
  border-radius: 50%;
  pointer-events: none;
  transition:
    opacity 0.8s ease,
    transform 0.8s cubic-bezier(0.22, 0.8, 0.28, 1);
}

.scene-loader::before {
  top: 4px;
  left: 50%;
  width: 122%;
  height: 196px;
  margin-left: -61%;
  background: radial-gradient(
    ellipse at 50% 48%,
    rgba(112, 205, 181, 0.28) 0%,
    rgba(126, 207, 190, 0.14) 42%,
    rgba(126, 207, 190, 0) 72%
  );
  opacity: 0.45;
  transform: scale(0.88);
}

.scene-loader::after {
  top: -12px;
  right: 4%;
  width: 178px;
  height: 178px;
  background: radial-gradient(
    circle,
    rgba(255, 196, 124, 0.28) 0%,
    rgba(255, 205, 145, 0.12) 40%,
    rgba(255, 205, 145, 0) 72%
  );
  opacity: 0.32;
  transform: translate(-14px, 14px) scale(0.84);
}

.scene-loader--stage-1::before {
  opacity: 0.66;
  transform: scale(0.95);
}

.scene-loader--stage-1::after {
  opacity: 0.56;
  transform: translate(-6px, 6px) scale(0.92);
}

.scene-loader--stage-2::before,
.scene-loader--stage-3::before {
  opacity: 0.82;
  transform: scale(1);
}

.scene-loader--stage-2::after,
.scene-loader--stage-3::after {
  opacity: 0.82;
  transform: translate(0, 0) scale(1);
}

.scene-loader__world {
  position: relative;
  width: 100%;
  height: 172px;
  isolation: isolate;
}

.scene-loader__sky {
  position: absolute;
  top: -22px;
  left: 50%;
  z-index: 0;
  width: 118%;
  height: 190px;
  margin-left: -59%;
  border-radius: 50%;
  background: radial-gradient(
    ellipse at 58% 48%,
    rgba(203, 239, 239, 0.52) 0%,
    rgba(223, 244, 229, 0.24) 46%,
    rgba(255, 242, 214, 0) 72%
  );
  opacity: 0.42;
  transform: scale(0.84);
  transition:
    opacity 0.8s ease,
    transform 0.8s cubic-bezier(0.22, 0.8, 0.28, 1);
}

.scene-loader--stage-1 .scene-loader__sky {
  opacity: 0.72;
  transform: scale(0.94);
}

.scene-loader--stage-2 .scene-loader__sky,
.scene-loader--stage-3 .scene-loader__sky {
  opacity: 1;
  transform: scale(1);
}

.scene-loader__sun {
  position: absolute;
  right: 20%;
  bottom: 14px;
  z-index: 1;
  width: 34px;
  height: 34px;
  border-radius: 999px;
  background: linear-gradient(145deg, #ffbe78 0%, #ff826d 100%);
  box-shadow: 0 5px 18px rgba(255, 127, 96, 0.28);
  opacity: 0.38;
  transform: scale(0.58);
  transition:
    bottom 0.8s cubic-bezier(0.22, 0.8, 0.28, 1),
    opacity 0.65s ease,
    transform 0.8s cubic-bezier(0.22, 0.8, 0.28, 1);
}

.scene-loader__sun-halo {
  position: absolute;
  inset: -15px;
  border-radius: inherit;
  background: radial-gradient(circle, rgba(255, 179, 107, 0.45) 0%, rgba(255, 179, 107, 0) 70%);
  opacity: 0.54;
  transform: scale(0.86);
}

.scene-loader--stage-1 .scene-loader__sun {
  bottom: 26px;
  opacity: 0.68;
  transform: scale(0.82);
}

.scene-loader--stage-2 .scene-loader__sun {
  bottom: 42px;
  opacity: 0.96;
  transform: scale(1);
}

.scene-loader--stage-3 .scene-loader__sun {
  bottom: 49px;
  opacity: 1;
  transform: scale(1.03);
}

.scene-loader--stage-3 .scene-loader__sun-halo {
  animation: scene-loader-sun-breathe 4s ease-in-out infinite;
}

.scene-loader__cloud {
  position: absolute;
  z-index: 1;
  height: 9px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.92);
  box-shadow: 0 3px 8px rgba(58, 125, 123, 0.06);
  opacity: 0;
  transition:
    opacity 0.7s ease,
    transform 0.9s ease;
}

.scene-loader__cloud::before,
.scene-loader__cloud::after {
  content: '';
  position: absolute;
  bottom: 2px;
  border-radius: 999px 999px 999px 999px;
  background: inherit;
}

.scene-loader__cloud::before {
  left: 20%;
  width: 17px;
  height: 17px;
}

.scene-loader__cloud::after {
  right: 18%;
  width: 13px;
  height: 13px;
}

.scene-loader__cloud--one {
  top: 30px;
  left: 18%;
  width: 48px;
  transform: translateX(-12px) scale(0.82);
}

.scene-loader__cloud--two {
  top: 18px;
  right: 17%;
  width: 38px;
  transform: translateX(11px) scale(0.78);
}

.scene-loader--stage-1 .scene-loader__cloud {
  opacity: 0.5;
}

.scene-loader--stage-2 .scene-loader__cloud,
.scene-loader--stage-3 .scene-loader__cloud {
  opacity: 0.9;
  transform: translateX(0) scale(1);
}

.scene-loader--stage-3 .scene-loader__cloud--one {
  animation: scene-loader-cloud-one 9s ease-in-out infinite;
}

.scene-loader--stage-3 .scene-loader__cloud--two {
  animation: scene-loader-cloud-two 11s ease-in-out infinite;
}

.scene-loader__bird {
  position: absolute;
  z-index: 2;
  width: 12px;
  height: 6px;
  opacity: 0;
  transition:
    opacity 0.5s ease 0.15s,
    transform 0.6s ease;
  transform: translateY(7px) scale(0.75);
}

.scene-loader__bird::before,
.scene-loader__bird::after {
  content: '';
  position: absolute;
  top: 2px;
  width: 7px;
  height: 4px;
  border-top: 1.6px solid #437976;
  border-radius: 50%;
}

.scene-loader__bird::before {
  left: 0;
  transform: rotate(18deg);
}

.scene-loader__bird::after {
  right: 0;
  transform: rotate(-18deg);
}

.scene-loader__bird--one {
  top: 39px;
  left: 45%;
}

.scene-loader__bird--two {
  top: 30px;
  left: 54%;
  transform: translateY(7px) scale(0.62);
}

.scene-loader__bird--three {
  top: 45px;
  left: 61%;
  transform: translateY(7px) scale(0.52);
}

.scene-loader--stage-2 .scene-loader__bird,
.scene-loader--stage-3 .scene-loader__bird {
  opacity: 0.7;
  transform: translateY(0) scale(0.78);
}

.scene-loader--stage-2 .scene-loader__bird--two,
.scene-loader--stage-3 .scene-loader__bird--two {
  transform: translateY(0) scale(0.62);
}

.scene-loader--stage-2 .scene-loader__bird--three,
.scene-loader--stage-3 .scene-loader__bird--three {
  transform: translateY(0) scale(0.52);
}

.scene-loader--stage-3 .scene-loader__bird--one {
  animation: scene-loader-bird-one 5.5s ease-in-out infinite;
}

.scene-loader--stage-3 .scene-loader__bird--two {
  animation: scene-loader-bird-two 6.4s ease-in-out infinite;
}

.scene-loader--stage-3 .scene-loader__bird--three {
  animation: scene-loader-bird-one 5s ease-in-out -2.1s infinite;
}

.scene-loader__sketch {
  position: absolute;
  left: 50%;
  bottom: 8px;
  z-index: 2;
  width: 198px;
  height: 42px;
  margin-left: -99px;
  border: 1.5px dashed rgba(52, 135, 126, 0.34);
  border-radius: 50%;
  opacity: 0.8;
  transform: scale(0.84);
  transition: opacity 0.35s ease;
}

.scene-loader--stage-0 .scene-loader__sketch {
  animation: scene-loader-sketch 2.8s ease-in-out infinite;
}

.scene-loader--stage-1 .scene-loader__sketch,
.scene-loader--stage-2 .scene-loader__sketch,
.scene-loader--stage-3 .scene-loader__sketch {
  opacity: 0;
}

.scene-loader__fragment {
  position: absolute;
  left: 50%;
  bottom: 24px;
  z-index: 5;
  width: 8px;
  height: 8px;
  border-radius: 2px;
  background: #54bca2;
  opacity: 0;
  transform: translate(var(--fragment-x), var(--fragment-y)) rotate(45deg);
}

.scene-loader__fragment--one {
  --fragment-x: -78px;
  --fragment-y: -70px;
  background: #ffb36b;
}

.scene-loader__fragment--two {
  --fragment-x: -45px;
  --fragment-y: -44px;
  width: 6px;
  height: 6px;
  background: #77c9dc;
}

.scene-loader__fragment--three {
  --fragment-x: 64px;
  --fragment-y: -66px;
  width: 7px;
  height: 7px;
  background: #ff8d78;
}

.scene-loader__fragment--four {
  --fragment-x: 82px;
  --fragment-y: -32px;
  width: 5px;
  height: 5px;
  background: #f4c35e;
}

.scene-loader__fragment--five {
  --fragment-x: -88px;
  --fragment-y: -25px;
  width: 6px;
  height: 6px;
  background: #4cb59d;
}

.scene-loader__fragment--six {
  --fragment-x: 34px;
  --fragment-y: -78px;
  width: 5px;
  height: 5px;
  background: #82cfb2;
}

.scene-loader--stage-0 .scene-loader__fragment {
  animation: scene-loader-fragment-gather 2.6s cubic-bezier(0.42, 0, 0.2, 1) infinite;
}

.scene-loader__fragment--two {
  animation-delay: -0.5s !important;
}

.scene-loader__fragment--three {
  animation-delay: -1.1s !important;
}

.scene-loader__fragment--four {
  animation-delay: -1.8s !important;
}

.scene-loader__fragment--five {
  animation-delay: -0.9s !important;
}

.scene-loader__fragment--six {
  animation-delay: -2.1s !important;
}

.scene-loader__ridge,
.scene-loader__ground {
  position: absolute;
  z-index: 2;
  transform-origin: 50% 100%;
  transition:
    transform 0.8s cubic-bezier(0.22, 0.86, 0.3, 1),
    opacity 0.6s ease;
}

.scene-loader__ridge--back {
  left: 14%;
  bottom: 20px;
  width: 72%;
  height: 112px;
  border-radius: 52% 48% 46% 54% / 72% 68% 34% 36%;
  background: linear-gradient(155deg, #b9e4c8 0%, #8dceb4 100%);
  opacity: 0.18;
  transform: scale(0.6);
}

.scene-loader__ridge--middle {
  left: 0;
  bottom: 10px;
  width: 60%;
  height: 92px;
  border-radius: 54% 46% 48% 52% / 68% 70% 38% 32%;
  background: linear-gradient(160deg, #76c9ad 0%, #57b498 100%);
  opacity: 0;
  transform: scale(0.62);
}

.scene-loader__ridge--side {
  right: 0;
  bottom: 5px;
  width: 64%;
  height: 100px;
  border-radius: 42% 58% 52% 48% / 74% 64% 36% 40%;
  background: linear-gradient(155deg, #58b99c 0%, #3fa388 100%);
  opacity: 0;
  transform: scale(0.64);
}

.scene-loader--stage-1 .scene-loader__ridge--back {
  opacity: 0.86;
  transform: translateY(4px) scale(0.86);
}

.scene-loader--stage-1 .scene-loader__ridge--middle {
  opacity: 0.82;
  transform: translateY(3px) scale(0.82);
}

.scene-loader--stage-1 .scene-loader__ridge--side {
  opacity: 0.78;
  transform: translateY(2px) scale(0.84);
}

.scene-loader--stage-2 .scene-loader__ridge,
.scene-loader--stage-3 .scene-loader__ridge {
  opacity: 1;
  transform: translateY(0) scale(1);
}

.scene-loader__ground {
  left: 16%;
  right: 16%;
  bottom: 0;
  height: 68px;
  border-radius: 50% 50% 42% 42% / 42% 42% 30% 30%;
  background: linear-gradient(180deg, #4dac8d 0%, #27866f 100%);
  box-shadow: 0 18px 28px rgba(35, 112, 93, 0.12);
  opacity: 0;
  transform: scale(0.68);
}

.scene-loader--stage-1 .scene-loader__ground {
  opacity: 0.54;
  transform: scale(0.88);
}

.scene-loader--stage-2 .scene-loader__ground,
.scene-loader--stage-3 .scene-loader__ground {
  opacity: 1;
  transform: scale(1);
}

.scene-loader__hill-light {
  position: absolute;
  left: 25%;
  bottom: 41px;
  z-index: 3;
  width: 30%;
  height: 20px;
  border-radius: 50%;
  background: radial-gradient(
    ellipse,
    rgba(255, 248, 202, 0.13) 0%,
    rgba(100, 201, 154, 0) 72%
  );
  opacity: 0;
  transform: rotate(-4deg) scale(0.7);
  transition:
    opacity 0.6s ease,
    transform 0.8s ease;
}

.scene-loader--stage-2 .scene-loader__hill-light,
.scene-loader--stage-3 .scene-loader__hill-light {
  opacity: 1;
  transform: rotate(-4deg) scale(1);
}

.scene-loader__tree {
  position: absolute;
  z-index: 4;
  width: 31px;
  height: 49px;
  opacity: 0;
  transform: translateY(16px) scale(0.08, 0.08);
  transform-origin: 50% 100%;
  transition:
    transform 0.68s cubic-bezier(0.2, 1.25, 0.34, 1),
    opacity 0.35s ease;
}

.scene-loader__tree--left {
  left: 26%;
  bottom: 13px;
}

.scene-loader__tree--right {
  right: 21%;
  bottom: 16px;
  width: 27px;
  height: 43px;
  transition-delay: 0.09s;
}

.scene-loader__trunk {
  position: absolute;
  left: 50%;
  bottom: 0;
  width: 5px;
  height: 24px;
  margin-left: -2.5px;
  border-radius: 4px 4px 2px 2px;
  background: #9c7657;
}

.scene-loader__crown {
  position: absolute;
  left: 50%;
  border-radius: 52% 48% 55% 45%;
  background: linear-gradient(145deg, #76cb9f 0%, #2f967d 100%);
  transform: translateX(-50%);
}

.scene-loader__crown--low {
  bottom: 14px;
  width: 29px;
  height: 24px;
}

.scene-loader__crown--mid {
  bottom: 24px;
  width: 23px;
  height: 22px;
  background: linear-gradient(145deg, #91d9aa 0%, #42a98b 100%);
}

.scene-loader__crown--top {
  bottom: 34px;
  width: 14px;
  height: 14px;
  background: #7ed2a3;
}

.scene-loader__tree--right .scene-loader__crown--low {
  width: 26px;
  height: 21px;
}

.scene-loader__tree--right .scene-loader__crown--mid {
  bottom: 21px;
  width: 20px;
  height: 19px;
}

.scene-loader__tree--right .scene-loader__crown--top {
  bottom: 30px;
  width: 12px;
  height: 12px;
}

.scene-loader--stage-2 .scene-loader__tree,
.scene-loader--stage-3 .scene-loader__tree {
  opacity: 1;
  transform: translateY(0) scale(1);
}

.scene-loader--stage-3 .scene-loader__tree--left {
  animation: scene-loader-tree-left 4.7s ease-in-out infinite alternate;
}

.scene-loader--stage-3 .scene-loader__tree--right {
  animation: scene-loader-tree-right 5.4s ease-in-out -1.2s infinite alternate;
}

.scene-loader__flower {
  position: absolute;
  z-index: 5;
  width: 5px;
  height: 5px;
  border: 1.5px solid #ffe6a1;
  border-radius: 50%;
  background: #ff8e78;
  opacity: 0;
  transform: scale(0);
  transition:
    transform 0.5s cubic-bezier(0.2, 1.4, 0.34, 1),
    opacity 0.3s ease;
}

.scene-loader__flower--one {
  left: 16%;
  bottom: 14px;
}

.scene-loader__flower--two {
  left: 40%;
  bottom: 9px;
  width: 4px;
  height: 4px;
  transition-delay: 0.08s;
}

.scene-loader__flower--three {
  right: 12%;
  bottom: 13px;
  width: 4px;
  height: 4px;
  background: #ffe08a;
  transition-delay: 0.15s;
}

.scene-loader__flower--four {
  left: 69%;
  bottom: 8px;
  width: 3px;
  height: 3px;
  background: #fff1bf;
  transition-delay: 0.2s;
}

.scene-loader--stage-2 .scene-loader__flower,
.scene-loader--stage-3 .scene-loader__flower {
  opacity: 1;
  transform: scale(1);
}

.scene-loader--stage-3 .scene-loader__flower--one {
  animation: scene-loader-flower 3.5s ease-in-out infinite alternate;
}

.scene-loader--stage-3 .scene-loader__flower--three {
  animation: scene-loader-flower 4.1s ease-in-out -1.5s infinite alternate;
}

.scene-loader__breeze {
  position: absolute;
  z-index: 5;
  height: 1.5px;
  border-radius: 999px;
  background: linear-gradient(90deg, rgba(255, 255, 255, 0), rgba(255, 255, 255, 0.78), rgba(255, 255, 255, 0));
  opacity: 0;
}

.scene-loader__breeze--one {
  top: 64px;
  left: 14%;
  width: 42px;
}

.scene-loader__breeze--two {
  top: 85px;
  right: 12%;
  width: 32px;
}

.scene-loader--stage-3 .scene-loader__breeze--one {
  animation: scene-loader-breeze 3.8s ease-in-out infinite;
}

.scene-loader--stage-3 .scene-loader__breeze--two {
  animation: scene-loader-breeze 4.6s ease-in-out -2.1s infinite;
}

.scene-loader__status {
  position: relative;
  z-index: 10;
  padding: 15px 8px 0;
}

.scene-loader__caption {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 20px;
}

.scene-loader__status-mark {
  width: 9px;
  height: 9px;
  margin-right: 8px;
  border: 2px solid rgba(37, 143, 117, 0.24);
  border-top-color: #28967b;
  border-radius: 50%;
  animation: scene-loader-status-turn 1.7s linear infinite;
}

.scene-loader--stage-3 .scene-loader__status-mark {
  border-color: #39a680;
  animation: none;
}

.scene-loader__label {
  color: #173f3a;
  font-size: 14px;
  font-weight: 650;
  line-height: 20px;
  letter-spacing: 0.2px;
  text-shadow: 0 1px 12px rgba(255, 255, 255, 0.82);
}

.scene-loader__percent {
  margin-left: 10px;
  color: rgba(31, 83, 74, 0.68);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  letter-spacing: 0.4px;
  text-shadow: 0 1px 10px rgba(255, 255, 255, 0.76);
}

.scene-loader__progress {
  width: min(166px, 58vw);
  height: 3px;
  margin: 9px auto 0;
  overflow: hidden;
  border-radius: 999px;
  background: rgba(64, 140, 126, 0.16);
  box-shadow: 0 0 12px rgba(255, 255, 255, 0.34);
}

.scene-loader__progress-fill {
  height: 100%;
  min-width: 3px;
  border-radius: inherit;
  background: linear-gradient(90deg, #39a98b 0%, #7bcf9e 62%, #ffb06d 100%);
  transition: width 0.45s cubic-bezier(0.22, 0.8, 0.28, 1);
}

.scene-loader__error {
  position: relative;
  z-index: 10;
  max-width: 300px;
  margin: 0 auto;
  padding: 15px 8px 1px;
  color: #8d3f36;
  font-size: 13px;
  line-height: 1.55;
  text-align: center;
  text-shadow: 0 1px 14px rgba(255, 255, 255, 0.9);
  overflow-wrap: anywhere;
}

.scene-loader.is-error::before {
  background: radial-gradient(
    ellipse at 50% 48%,
    rgba(255, 244, 228, 0.64) 0%,
    rgba(255, 244, 228, 0.24) 44%,
    rgba(255, 244, 228, 0) 72%
  );
  opacity: 0.76;
}

.scene-loader.is-error::after {
  opacity: 0.18;
}

.scene-loader.is-error {
  pointer-events: auto;
}

.scene-loader.is-error .scene-loader__sun-halo,
.scene-loader.is-error .scene-loader__cloud,
.scene-loader.is-error .scene-loader__bird,
.scene-loader.is-error .scene-loader__sketch,
.scene-loader.is-error .scene-loader__fragment,
.scene-loader.is-error .scene-loader__tree,
.scene-loader.is-error .scene-loader__flower,
.scene-loader.is-error .scene-loader__breeze,
.scene-loader.is-error .scene-loader__status-mark {
  animation: none !important;
}

.scene-loader.is-error .scene-loader__fragment,
.scene-loader.is-error .scene-loader__breeze {
  opacity: 0;
}

.scene-loader.is-error .scene-loader__sketch {
  opacity: 0;
}

@keyframes scene-loader-fragment-gather {
  0% {
    opacity: 0;
    transform: translate(var(--fragment-x), var(--fragment-y)) rotate(45deg) scale(0.72);
  }
  24% {
    opacity: 0.92;
  }
  72% {
    opacity: 0.8;
    transform: translate(0, 0) rotate(135deg) scale(1);
  }
  100% {
    opacity: 0;
    transform: translate(0, 7px) rotate(170deg) scale(0.45);
  }
}

@keyframes scene-loader-sketch {
  0%,
  100% {
    opacity: 0.48;
    transform: scale(0.82);
  }
  50% {
    opacity: 0.88;
    transform: scale(0.95);
  }
}

@keyframes scene-loader-sun-breathe {
  0%,
  100% {
    opacity: 0.45;
    transform: scale(0.9);
  }
  50% {
    opacity: 0.88;
    transform: scale(1.12);
  }
}

@keyframes scene-loader-cloud-one {
  0%,
  100% {
    transform: translateX(-7px);
  }
  50% {
    transform: translateX(15px);
  }
}

@keyframes scene-loader-cloud-two {
  0%,
  100% {
    transform: translateX(8px);
  }
  50% {
    transform: translateX(-14px);
  }
}

@keyframes scene-loader-bird-one {
  0%,
  100% {
    transform: translate3d(-4px, 2px, 0) scale(0.78);
  }
  50% {
    transform: translate3d(8px, -4px, 0) scale(0.78);
  }
}

@keyframes scene-loader-bird-two {
  0%,
  100% {
    transform: translate3d(5px, 0, 0) scale(0.62);
  }
  50% {
    transform: translate3d(-6px, -5px, 0) scale(0.62);
  }
}

@keyframes scene-loader-tree-left {
  from {
    transform: rotate(-1.6deg);
  }
  to {
    transform: rotate(1.9deg);
  }
}

@keyframes scene-loader-tree-right {
  from {
    transform: rotate(1.5deg);
  }
  to {
    transform: rotate(-1.8deg);
  }
}

@keyframes scene-loader-flower {
  from {
    transform: rotate(-7deg) translateY(0);
  }
  to {
    transform: rotate(8deg) translateY(-1px);
  }
}

@keyframes scene-loader-breeze {
  0%,
  100% {
    opacity: 0;
    transform: translateX(-18px);
  }
  36%,
  60% {
    opacity: 0.68;
  }
  90% {
    opacity: 0;
    transform: translateX(34px);
  }
}

@keyframes scene-loader-status-turn {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 360px) {
  .scene-loader {
    width: min(88vw, 326px);
  }

  .scene-loader__world {
    height: 158px;
  }
}

@media (max-height: 560px) {
  .scene-loader {
    width: min(76vw, 316px);
  }

  .scene-loader__world {
    height: 118px;
  }

  .scene-loader::before {
    height: 144px;
  }

  .scene-loader__sky {
    top: -14px;
    height: 138px;
  }

  .scene-loader__status {
    padding-top: 11px;
  }

  .scene-loader__progress {
    margin-top: 7px;
  }

  .scene-loader__error {
    padding-top: 11px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .scene-loader::before,
  .scene-loader::after,
  .scene-loader__sky,
  .scene-loader__sun,
  .scene-loader__sun-halo,
  .scene-loader__cloud,
  .scene-loader__cloud::before,
  .scene-loader__cloud::after,
  .scene-loader__bird,
  .scene-loader__bird::before,
  .scene-loader__bird::after,
  .scene-loader__sketch,
  .scene-loader__fragment,
  .scene-loader__ridge,
  .scene-loader__ground,
  .scene-loader__hill-light,
  .scene-loader__tree,
  .scene-loader__flower,
  .scene-loader__breeze,
  .scene-loader__status-mark,
  .scene-loader__progress-fill {
    animation: none !important;
    transition: none !important;
  }

  .scene-loader:not(.is-error) .scene-loader__sun {
    bottom: 42px;
    opacity: 1;
    transform: scale(1);
  }

  .scene-loader:not(.is-error) .scene-loader__cloud,
  .scene-loader:not(.is-error) .scene-loader__bird {
    opacity: 0.72;
    transform: none;
  }

  .scene-loader:not(.is-error) .scene-loader__ridge,
  .scene-loader:not(.is-error) .scene-loader__ground,
  .scene-loader:not(.is-error) .scene-loader__tree,
  .scene-loader:not(.is-error) .scene-loader__flower,
  .scene-loader:not(.is-error) .scene-loader__hill-light {
    opacity: 1;
    transform: none;
  }

  .scene-loader:not(.is-error) .scene-loader__sketch,
  .scene-loader:not(.is-error) .scene-loader__fragment,
  .scene-loader:not(.is-error) .scene-loader__breeze {
    display: none;
  }
}
</style>
