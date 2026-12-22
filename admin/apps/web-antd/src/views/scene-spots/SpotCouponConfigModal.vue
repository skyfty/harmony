<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Button, message, Modal, Tag } from 'ant-design-vue';
import {
  getSpotCouponConfig,
  listCouponOptions,
  saveSpotCouponConfig,
  type CouponSelectionItem,
  type SpotCouponConfig,
} from '#/api/core/spotCoupons';
import CouponPickerModal from './CouponPickerModal.vue';

const props = defineProps<{ open: boolean; spotId: string }>();
const emit = defineEmits<{ (event: 'update:open', value: boolean): void }>();

const loading = ref(false);
const saving = ref(false);
const config = ref<SpotCouponConfig | null>(null);
const directIds = ref<string[]>([]);
const bindings = ref<Record<string, string[]>>({});
const couponNames = ref<Record<string, string>>({});
const error = ref('');
const pickerOpen = ref(false);
const pickerTarget = ref<{
  kind: 'direct' | 'event';
  eventId?: string;
  label: string;
  selectedIds: string[];
}>({ kind: 'direct', label: '进入三维场景', selectedIds: [] });
const kindLabel = { 'all-checkins': '全部打卡完成', script: 'Coupon 行为' };
const activeEvents = computed(() => config.value?.eventBindings.filter((event) => event.activeInCurrentPackage) ?? []);

function remember(items: CouponSelectionItem[]) {
  const next = { ...couponNames.value };
  for (const item of items) next[item.id] = item.title;
  couponNames.value = next;
}

function couponTitle(id: string) {
  return couponNames.value[id] || '已选卡券';
}

function bindingIds(eventId: string) {
  return bindings.value[eventId] || [];
}

function openDirectPicker() {
  pickerTarget.value = {
    kind: 'direct',
    label: '进入三维场景即送',
    selectedIds: [...directIds.value],
  };
  pickerOpen.value = true;
}

function openEventPicker(eventId: string, label: string) {
  pickerTarget.value = {
    kind: 'event',
    eventId,
    label,
    selectedIds: [...(bindings.value[eventId] || [])],
  };
  pickerOpen.value = true;
}

function applySelection(value: { ids: string[]; items: CouponSelectionItem[] }) {
  remember(value.items);
  if (pickerTarget.value.kind === 'direct') {
    directIds.value = value.ids;
  } else if (pickerTarget.value.eventId) {
    bindings.value = { ...bindings.value, [pickerTarget.value.eventId]: value.ids };
  }
}

function clearDirect() {
  directIds.value = [];
}

function clearEvent(eventId: string) {
  bindings.value = { ...bindings.value, [eventId]: [] };
}

async function load() {
  if (!props.spotId) return;
  loading.value = true;
  error.value = '';
  config.value = null;
  couponNames.value = {};
  try {
    const loaded = await getSpotCouponConfig(props.spotId);
    config.value = loaded;
    directIds.value = [...loaded.directCouponIds];
    bindings.value = Object.fromEntries(loaded.eventBindings.map((entry) => [entry.eventId, [...entry.couponIds]]));
    const ids = [...new Set([
      ...directIds.value,
      ...loaded.eventBindings.flatMap((entry) => entry.couponIds),
    ])];
    if (ids.length) {
      const resolved = await listCouponOptions({ ids: ids.join(',') });
      remember(resolved.items);
    }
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
      eventBindings: config.value.eventBindings.map((entry) => ({
        eventId: entry.eventId,
        couponIds: bindings.value[entry.eventId] || [],
      })),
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
    :width="860"
    :confirm-loading="saving"
    :ok-button-props="{ disabled: loading || !config }"
    title="景点卡券配置"
    ok-text="保存配置"
    cancel-text="取消"
    destroy-on-close
    @ok="save"
    @cancel="emit('update:open', false)"
  >
    <div v-if="loading" class="reward-config-state">正在读取发布包中的卡券事件目录…</div>
    <div v-else-if="error" class="reward-config-state reward-config-state--error">{{ error }}</div>
    <div v-else-if="config" class="reward-config">
      <div class="reward-config__package">
        <div>
          <strong>{{ config.spot.title }}</strong>
          <span>发布包：{{ config.package.name }} · v{{ config.package.version }}</span>
        </div>
      </div>
      <div v-if="config.staleEventCount" class="reward-config__warning">
        新发布包中已不存在 {{ config.staleEventCount }} 个旧事件，它们保留为停用状态；新事件需要在列表中手动关联。
      </div>

      <h3>默认发放配置</h3>
      <div class="config-list">
        <div class="config-row">
          <div class="config-row__identity">
            <span class="kind">进入景点</span>
              <div><strong>进入三维场景即送</strong></div>
          </div>
          <div class="config-row__value">
            <div class="selected-tags">
              <Tag v-for="id in directIds.slice(0, 4)" :key="id" color="blue">{{ couponTitle(id) }}</Tag>
              <Tag v-if="directIds.length > 4">共 {{ directIds.length }} 张</Tag>
              <span v-if="!directIds.length" class="unset">暂未配置卡券</span>
            </div>
            <div class="config-row__actions">
              <Button type="primary" ghost @click="openDirectPicker">{{ directIds.length ? '修改卡券' : '选择卡券' }}</Button>
              <Button v-if="directIds.length" type="link" danger @click="clearDirect">清空</Button>
            </div>
          </div>
        </div>
      </div>

      <h3>事件发放配置</h3>
      <div class="config-list">
        <div v-for="event in activeEvents" :key="event.eventId" class="config-row">
          <div class="config-row__identity">
            <span class="kind">{{ kindLabel[event.kind] }}</span>
            <div>
              <strong>{{ event.displayName }}</strong>
              <small v-if="event.kind === 'script' && event.sceneName">{{ event.sceneName }} · {{ event.nodeName || event.nodeId }}</small>
            </div>
          </div>
          <div class="config-row__value">
            <div class="selected-tags">
              <Tag v-for="id in bindingIds(event.eventId).slice(0, 4)" :key="id" color="blue">{{ couponTitle(id) }}</Tag>
              <Tag v-if="bindingIds(event.eventId).length > 4">共 {{ bindingIds(event.eventId).length }} 张</Tag>
              <span v-if="!bindingIds(event.eventId).length" class="unset">暂未配置卡券</span>
            </div>
            <div class="config-row__actions">
              <Button type="primary" ghost @click="openEventPicker(event.eventId, event.displayName)">
                {{ bindingIds(event.eventId).length ? '修改卡券' : '选择卡券' }}
              </Button>
              <Button v-if="bindingIds(event.eventId).length" type="link" danger @click="clearEvent(event.eventId)">清空</Button>
            </div>
          </div>
        </div>
        <div v-if="!activeEvents.length" class="no-events">当前发布包没有可配置事件。</div>
      </div>

      <div v-if="config.eventBindings.some((event) => !event.activeInCurrentPackage)" class="stale-events">
        <strong>发布包中已移除的事件</strong>
        <div v-for="event in config.eventBindings.filter((item) => !item.activeInCurrentPackage)" :key="event.eventId">
          <Tag>{{ kindLabel[event.kind] }}</Tag>
          <span>{{ event.displayName }}</span>
          <small>已停用，不再触发</small>
        </div>
      </div>
    </div>

    <CouponPickerModal
      v-model:open="pickerOpen"
      :selected-ids="pickerTarget.selectedIds"
      :target-label="pickerTarget.label"
      @confirm="applySelection"
    />
  </Modal>
</template>

<style scoped>
.reward-config-state{padding:60px;text-align:center;color:#78716c}.reward-config-state--error{color:#b91c1c}.reward-config__package{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border:1px solid #e5e7eb;border-radius:9px;background:#fafafa}.reward-config__package>div{display:flex;flex-direction:column;gap:3px}.reward-config__package span{color:#78716c;font-size:12px}.reward-config__warning{margin-top:10px;padding:10px 12px;border-radius:8px;background:#fff7e6;color:#9a5b13;font-size:13px}.reward-config h3{margin:20px 0 8px;font-size:15px}.section-hint{margin:0 0 9px;color:#78716c;font-size:12px}.config-list{display:flex;flex-direction:column;gap:9px}.config-row{display:flex;align-items:center;gap:16px;padding:13px 14px;border:1px solid #e7e5e4;border-radius:10px}.config-row__identity{display:flex;min-width:260px;flex:1;align-items:flex-start;gap:9px}.config-row__identity>div{display:flex;flex-direction:column;gap:4px}.config-row__identity small{color:#78716c;font-size:12px}.config-row__value{display:flex;min-width:0;flex:1.25;align-items:center;gap:14px}.selected-tags{display:flex;min-height:24px;flex:1;flex-wrap:wrap;align-items:center;gap:4px}.selected-tags :deep(.ant-tag){margin-inline-end:0}.unset{color:#a8a29e;font-size:12px}.config-row__actions{display:flex;flex:none;align-items:center;gap:2px}.kind{flex:none;padding:2px 6px;border-radius:5px;background:#eef2ff;color:#3730a3;font-size:11px}.no-events{padding:24px;border:1px dashed #d6d3d1;border-radius:9px;text-align:center;color:#78716c}.stale-events{margin-top:16px;padding:12px;border-radius:9px;background:#fafaf9;color:#78716c}.stale-events>div{display:flex;align-items:center;gap:7px;margin-top:7px;font-size:13px}.stale-events small{margin-left:auto}@media(max-width:760px){.config-row,.config-row__value{align-items:stretch;flex-direction:column}.config-row__identity{min-width:0}.config-row__actions{align-self:flex-end}}
</style>
