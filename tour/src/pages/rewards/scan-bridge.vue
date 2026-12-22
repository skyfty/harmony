<template>
  <view class="bridge-page">
    <view class="bridge-card">
      <text class="bridge-card__mark">券</text>
      <text class="bridge-card__title">打开 tour 核销</text>
      <text class="bridge-card__desc">
        此页面只负责安全地进入商家核销页，不会在这里查询或使用卡券。
      </text>
      <button class="bridge-card__button" @tap="openTour">打开 tour 小程序</button>
      <text v-if="errorMessage" class="bridge-card__error">{{ errorMessage }}</text>
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'

const scanToken = ref('')
const errorMessage = ref('')

function loadWechatBridge(): Promise<any> {
  // #ifdef H5
  const current = (window as any).wx
  if (current?.miniProgram?.reLaunch) return Promise.resolve(current)
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-harmony-wechat-js-sdk]') as HTMLScriptElement | null
    const finish = () => {
      const sdk = (window as any).wx
      if (sdk?.miniProgram?.reLaunch) resolve(sdk)
      else reject(new Error('请在微信中扫描此券码'))
    }
    if (existing) {
      existing.addEventListener('load', finish, { once: true })
      return
    }
    const script = document.createElement('script')
    script.src = 'https://res.wx.qq.com/open/js/jweixin-1.6.0.js'
    script.dataset.harmonyWechatJsSdk = 'true'
    script.addEventListener('load', finish, { once: true })
    script.addEventListener('error', () => reject(new Error('微信启动组件加载失败')), { once: true })
    document.head.appendChild(script)
  })
  // #endif
  // #ifndef H5
  return Promise.resolve(null)
  // #endif
}

async function openTour() {
  errorMessage.value = ''
  if (!scanToken.value) {
    errorMessage.value = '扫码凭证不完整，请重新扫描顾客的券码'
    return
  }
  const target = `/pages/rewards/merchant?token=${encodeURIComponent(scanToken.value)}`
  // #ifdef H5
  try {
    const sdk = await loadWechatBridge()
    if (sdk) {
      sdk.miniProgram.reLaunch({ url: target })
      return
    }
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '无法打开 tour 小程序'
    return
  }
  // 本地 H5 调试走同一应用，生产微信页面必须由上述微信启动能力接管。
  uni.navigateTo({ url: target })
  // #endif
  // #ifndef H5
  uni.reLaunch({ url: target })
  // #endif
}

onLoad((query) => {
  scanToken.value = typeof query?.code === 'string' ? decodeURIComponent(query.code) : ''
})
</script>

<style scoped>
.bridge-page { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px; box-sizing: border-box; background: #f2ede3; }
.bridge-card { width: 100%; max-width: 420px; padding: 32px 26px; text-align: center; border-radius: 24px; background: white; box-shadow: 0 18px 60px rgb(45 35 18 / 13%); }
.bridge-card text { display: block; }
.bridge-card__mark { width: 58px; height: 58px; margin: 0 auto 16px; border-radius: 18px; background: #d87916; color: white; font-size: 28px; line-height: 58px; font-weight: 800; }
.bridge-card__title { font-size: 23px; font-weight: 800; color: #243348; }
.bridge-card__desc { margin-top: 10px; color: #746d62; line-height: 1.6; font-size: 14px; }
.bridge-card__button { margin-top: 22px; border: 0; border-radius: 12px; background: #203047; color: white; }
.bridge-card__error { margin-top: 14px; color: #b14436; font-size: 13px; }
</style>
