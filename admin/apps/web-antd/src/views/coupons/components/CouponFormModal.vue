<script setup lang="ts">
import type { FormInstance } from 'ant-design-vue';
import type { Dayjs } from 'dayjs';
import { computed, reactive, ref, watch } from 'vue';
import dayjs from 'dayjs';
import { DatePicker, Form, Input, InputNumber, message, Modal, Select, Switch, Tag } from 'ant-design-vue';
import { listSceneSpotsApi } from '#/api/core/scene-spots';
import {
  createCoupon,
  listCouponTypes,
  updateCoupon,
  type CouponItem,
  type CouponTypeItem,
} from '#/api/core/spotCoupons';

const props = defineProps<{
  open: boolean;
  coupon?: CouponItem | null;
  fixedSpot?: { id: string; title: string } | null;
  width?: number;
}>();
const emit = defineEmits<{
  (event: 'update:open', value: boolean): void;
  (event: 'saved', coupon: CouponItem): void;
}>();

const formRef = ref<FormInstance>();
const loading = ref(false);
const submitting = ref(false);
const couponTypes = ref<CouponTypeItem[]>([]);
const spotOptions = ref<Array<{ label: string; value: string }>>([]);
const formModel = reactive({
  scope: 'public' as 'public' | 'spot',
  spotId: '',
  typeId: '',
  title: '',
  description: '',
  validUntil: undefined as Dayjs | undefined,
  stockLimit: 100,
  isVisible: true,
  productId: '',
  usageRules: '',
});

const editing = computed(() => Boolean(props.coupon?.id));
const title = computed(() => editing.value ? '编辑卡券模板' : '新建卡券');
const typeOptions = computed(() =>
  couponTypes.value
    .filter((item) => item.enabled || item.id === props.coupon?.typeId)
    .map((item) => ({ label: item.name, value: item.id })),
);
const scopeLocked = computed(() => Boolean(props.fixedSpot) || Boolean(props.coupon?.scopeLocked));
const scopeLockMessage = computed(() => {
  if (props.fixedSpot) return `归属固定为本景点：${props.fixedSpot.title}`;
  if (props.coupon?.scopeLockedReason === 'issued') return '该卡券已有玩家领取，公共或景点归属不可修改。';
  if (props.coupon?.scopeLockedReason === 'referenced') return '该卡券仍被景点配置引用，请先解除引用再修改归属。';
  return '';
});

function resetForm() {
  const coupon = props.coupon;
  Object.assign(formModel, {
    scope: coupon?.spotId || props.fixedSpot ? 'spot' : 'public',
    spotId: props.fixedSpot?.id || coupon?.spotId || '',
    typeId: coupon?.typeId || '',
    title: coupon?.title || '',
    description: coupon?.description || '',
    validUntil: coupon?.validUntil ? dayjs(coupon.validUntil) : dayjs().add(30, 'day'),
    stockLimit: coupon?.stockLimit ?? 100,
    isVisible: coupon?.isVisible ?? true,
    productId: coupon?.productId || '',
    usageRules: coupon?.usageRules ? JSON.stringify(coupon.usageRules, null, 2) : '',
  });
}

async function initialize() {
  resetForm();
  loading.value = true;
  try {
    const [typesResult, spotsResult] = await Promise.allSettled([
      listCouponTypes(),
      listSceneSpotsApi({ page: 1, pageSize: 1000 }),
    ]);
    if (typesResult.status === 'fulfilled') {
      couponTypes.value = typesResult.value;
      if (!formModel.typeId) {
        formModel.typeId = couponTypes.value.find((item) => item.enabled)?.id || '';
      }
    } else {
      message.error(typesResult.reason instanceof Error ? typesResult.reason.message : '卡券类型加载失败');
    }
    if (spotsResult.status === 'fulfilled') {
      spotOptions.value = spotsResult.value.items.map((spot) => ({ label: spot.title, value: spot.id }));
    } else if (!props.fixedSpot && formModel.scope === 'spot') {
      message.warning('景点列表加载失败，暂时只能创建或保持公共卡券');
    } else {
      spotOptions.value = [];
    }
  } finally {
    loading.value = false;
  }
}

function changeScope(value: unknown) {
  if (value === 'public') formModel.spotId = '';
}

async function submit() {
  try {
    await formRef.value?.validate();
  } catch {
    return;
  }
  let usageRules: Record<string, unknown> | null = null;
  if (formModel.usageRules.trim()) {
    try {
      const parsed = JSON.parse(formModel.usageRules);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not-object');
      usageRules = parsed;
    } catch {
      message.error('使用规则必须是有效的 JSON 对象');
      return;
    }
  }
  const spotId = props.fixedSpot?.id || (formModel.scope === 'spot' ? formModel.spotId : null);
  submitting.value = true;
  try {
    const payload = {
      typeId: formModel.typeId,
      title: formModel.title.trim(),
      description: formModel.description.trim(),
      validUntil: formModel.validUntil!.toISOString(),
      stockLimit: formModel.stockLimit,
      isVisible: formModel.isVisible,
      spotId,
      productId: formModel.productId.trim() || null,
      usageRules,
    };
    const saved = props.coupon?.id
      ? await updateCoupon(props.coupon.id, payload)
      : await createCoupon(payload);
    message.success(props.coupon?.id
      ? '卡券模板已更新；已经发给玩家的券面不会改变'
      : spotId ? '景点专有卡券已创建' : '公共卡券已创建');
    emit('update:open', false);
    emit('saved', saved as CouponItem);
  } catch (error) {
    message.error(error instanceof Error ? error.message : '卡券保存失败');
  } finally {
    submitting.value = false;
  }
}

watch(() => props.open, (open) => {
  if (open) void initialize();
}, { immediate: true });
</script>

<template>
  <Modal
    :open="open"
    :title="title"
    :width="width || 680"
    :confirm-loading="submitting"
    :ok-button-props="{ disabled: loading }"
    ok-text="保存"
    cancel-text="取消"
    destroy-on-close
    @cancel="emit('update:open', false)"
    @ok="submit"
  >
    <Form ref="formRef" :model="formModel" :label-col="{ span: 5 }" :wrapper-col="{ span: 18 }">
      <Form.Item label="适用范围" required>
        <Select
          v-model:value="formModel.scope"
          :disabled="scopeLocked"
          :options="[
            { label: '公共（所有景点）', value: 'public' },
            { label: '景点专有', value: 'spot' },
          ]"
          @change="changeScope"
        />
        <div v-if="scopeLockMessage" class="coupon-form__scope-hint">
          <Tag :color="scopeLocked ? 'orange' : 'blue'">已锁定</Tag>
          <span>{{ scopeLockMessage }}</span>
        </div>
      </Form.Item>
      <Form.Item
        v-if="fixedSpot || formModel.scope === 'spot'"
        label="专有景点"
        name="spotId"
        :rules="fixedSpot ? [] : [{ required: true, message: '请选择景点' }]"
      >
        <div v-if="fixedSpot" class="coupon-form__fixed-spot">
          <Tag color="blue">{{ fixedSpot.title }}</Tag>
        </div>
        <Select
          v-else
          v-model:value="formModel.spotId"
          :disabled="scopeLocked"
          :options="spotOptions"
          option-filter-prop="label"
          placeholder="请选择景点"
          show-search
        />
      </Form.Item>
      <Form.Item label="卡券类型" name="typeId" :rules="[{ required: true, message: '请选择卡券类型' }]">
        <Select v-model:value="formModel.typeId" :options="typeOptions" placeholder="请选择卡券类型" />
      </Form.Item>
      <Form.Item label="标题" name="title" :rules="[{ required: true, message: '请输入卡券标题' }]">
        <Input v-model:value="formModel.title" :maxlength="120" show-count allow-clear />
      </Form.Item>
      <Form.Item label="说明" name="description" :rules="[{ required: true, message: '请输入卡券说明' }]">
        <Input.TextArea v-model:value="formModel.description" :rows="3" :maxlength="2000" show-count allow-clear />
      </Form.Item>
      <Form.Item label="有效期至" name="validUntil" :rules="[{ required: true, message: '请选择有效期' }]">
        <DatePicker v-model:value="formModel.validUntil" show-time style="width: 100%" />
      </Form.Item>
      <Form.Item label="总库存" name="stockLimit" :rules="[{ required: true, message: '请输入总库存' }]">
        <InputNumber v-model:value="formModel.stockLimit" :min="1" :precision="0" style="width: 100%" />
        <div v-if="editing" class="text-xs text-gray-500">库存不能小于已经发放的数量。</div>
      </Form.Item>
      <Form.Item label="列表可见"><Switch v-model:checked="formModel.isVisible" /></Form.Item>
      <Form.Item label="关联商品 ID">
        <Input v-model:value="formModel.productId" allow-clear placeholder="可选，仅保留原管理字段，不再自动发券" />
      </Form.Item>
      <Form.Item label="使用规则">
        <Input.TextArea
          v-model:value="formModel.usageRules"
          :rows="4"
          placeholder='JSON 对象，例如 {"每人限用":1}'
        />
      </Form.Item>
    </Form>
  </Modal>
</template>

<style scoped>
.coupon-form__scope-hint{display:flex;align-items:center;gap:6px;margin-top:7px;color:#78716c;font-size:12px;line-height:1.5}
.coupon-form__scope-hint :deep(.ant-tag){margin-inline-end:0}
.coupon-form__fixed-spot{min-height:32px;display:flex;align-items:center}
</style>
