<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { message, Modal } from 'ant-design-vue';
import {
  getSpotCouponConfig,
  listCoupons,
  saveSpotCouponConfig,
  type CouponItem,
  type SpotCouponConfig,
} from '#/api/core/spotCoupons';

const props = defineProps<{ open: boolean; spotId: string }>();
const emit = defineEmits<{ (event: 'update:open', value: boolean): void }>();

const loading = ref(false);
const saving = ref(false);
const config = ref<SpotCouponConfig | null>(null);
const coupons = ref<CouponItem[]>([]);
const directIds = ref<string[]>([]);
const bindings = ref<Record<string, string[]>>({});
const error = ref('');
const availableCoupons = computed(() => coupons.value.filter((item) => !item.deletedAt));
const kindLabel = { point: '打卡点首次完成', 'all-checkins': '全部打卡完成', script: 'Coupon 行为' };

function toggle(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}

function toggleDirect(id: string) {
  directIds.value = toggle(directIds.value, id);
}

function toggleEvent(eventId: string, couponId: string) {
  bindings.value[eventId] = toggle(bindings.value[eventId] || [], couponId);
}

async function load() {
  if (!props.spotId) return;
  loading.value = true;
  error.value = '';
  config.value = null;
  try {
    const [loadedConfig, allCoupons] = await Promise.all([getSpotCouponConfig(props.spotId), listCoupons()]);
    config.value = loadedConfig;
    coupons.value = allCoupons;
    directIds.value = [...loadedConfig.directCouponIds];
    bindings.value = Object.fromEntries(loadedConfig.eventBindings.map((entry) => [entry.eventId, [...entry.couponIds]]));
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '发布包卡券目录加载失败';
  } finally {
    loading.value = false;
  }
}

async function save() {
  if (!config.value) return;
  saving.value = true;
  try {
    await saveSpotCouponConfig(props.spotId, {
      directCouponIds: directIds.value,
      eventBindings: config.value.eventBindings.map((entry) => ({ eventId: entry.eventId, couponIds: bindings.value[entry.eventId] || [] })),
    });
    message.success('景点卡券配置已保存，只影响之后发生的进入和事件');
    emit('update:open', false);
  } catch (cause) {
    message.error(cause instanceof Error ? cause.message : '配置保存失败');
  } finally {
    saving.value = false;
  }
}

watch(() => [props.open, props.spotId] as const, ([open]) => {
  if (open) void load();
}, { immediate: true });
</script>

<template>
  <Modal
    :open="open"
    :width="980"
    :confirm-loading="saving"
    :ok-button-props="{ disabled: loading || !config }"
    title="景点卡券配置"
    ok-text="保存配置"
    @ok="save"
    @cancel="emit('update:open', false)"
  >
    <div v-if="loading" class="reward-config-state">正在读取发布包中的卡券事件目录…</div>
    <div v-else-if="error" class="reward-config-state reward-config-state--error">{{ error }}</div>
    <div v-else-if="config" class="reward-config">
      <div class="reward-config__package">
        <strong>{{ config.spot.title }}</strong>
        <span>发布包：{{ config.package.name }} · v{{ config.package.version }}</span>
      </div>
      <div v-if="config.staleEventCount" class="reward-config__warning">
        新发布包中已不存在 {{ config.staleEventCount }} 个旧事件，它们保留为停用状态；新事件需要在列表中手动关联。
      </div>
      <section>
        <h3>进入三维场景即送</h3>
        <p>玩家每次进入场景都会尝试补齐这里尚未获得的卡券；已拥有不重复发，缺货不补发。</p>
        <div class="coupon-grid">
          <label v-for="coupon in availableCoupons" :key="coupon.id">
            <input type="checkbox" :checked="directIds.includes(coupon.id)" @change="toggleDirect(coupon.id)" />
            <span><strong>{{ coupon.title }}</strong><small>剩余 {{ Math.max(0, coupon.stockLimit - coupon.grantedCount) }} / {{ coupon.stockLimit }}</small></span>
          </label>
        </div>
      </section>
      <section>
        <h3>事件发放</h3>
        <p>同一张券可关联多个事件；最先命中并成功领取后，其他事件不会重复发放。</p>
        <div class="event-list">
          <div v-for="event in config.eventBindings" :key="event.eventId" class="event-row" :class="{ stale: !event.activeInCurrentPackage }">
            <div class="event-row__head">
              <span class="kind">{{ kindLabel[event.kind] }}</span>
              <strong>{{ event.displayName }}</strong>
              <small v-if="!event.activeInCurrentPackage">当前发布包已删除此事件</small>
              <small v-else-if="event.sceneName">场景 {{ event.sceneName }} · 节点 {{ event.nodeName || event.nodeId }}</small>
            </div>
            <div v-if="event.activeInCurrentPackage" class="coupon-grid">
              <label v-for="coupon in availableCoupons" :key="coupon.id">
                <input type="checkbox" :checked="(bindings[event.eventId] || []).includes(coupon.id)" @change="toggleEvent(event.eventId, coupon.id)" />
                <span>{{ coupon.title }}</span>
              </label>
            </div>
          </div>
        </div>
      </section>
    </div>
  </Modal>
</template>

<style scoped>
.reward-config-state{padding:60px;text-align:center;color:#78716c}.reward-config-state--error{color:#b91c1c}.reward-config__package{display:flex;justify-content:space-between;padding:12px 14px;border-radius:9px;background:#f5f5f4}.reward-config__warning{margin-top:10px;padding:10px 12px;border-radius:8px;background:#fff7e6;color:#9a5b13}.reward-config section{margin-top:20px}.reward-config h3{margin-bottom:4px;font-size:15px}.reward-config p{margin:0 0 10px;color:#78716c;font-size:13px}.coupon-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}.coupon-grid label{display:flex;align-items:center;gap:7px;padding:8px;border:1px solid #e7e5e4;border-radius:7px;font-size:13px}.coupon-grid input{flex:none}.coupon-grid span{display:flex;flex-direction:column}.coupon-grid small{color:#78716c}.event-list{display:flex;flex-direction:column;gap:9px;max-height:390px;overflow:auto}.event-row{padding:11px;border:1px solid #e7e5e4;border-radius:9px}.event-row.stale{background:#fafaf9;opacity:.65}.event-row__head{display:flex;align-items:baseline;gap:8px;margin-bottom:9px}.event-row__head small{margin-left:auto;color:#78716c}.kind{padding:2px 6px;border-radius:5px;background:#eef2ff;color:#3730a3;font-size:11px}.event-row.stale .coupon-grid{display:none}@media(max-width:760px){.coupon-grid{grid-template-columns:1fr 1fr}}
</style>
