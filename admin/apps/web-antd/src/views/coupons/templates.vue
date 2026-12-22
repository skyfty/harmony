<script setup lang="ts">
import type { FormInstance } from 'ant-design-vue';
import type { Dayjs } from 'dayjs';
import { computed, onMounted, reactive, ref } from 'vue';
import dayjs from 'dayjs';
import { Button, DatePicker, Form, Input, InputNumber, message, Modal, Select, Space, Switch, Tag, Tooltip } from 'ant-design-vue';
import { DeleteOutlined, EditOutlined } from '@ant-design/icons-vue';
import { useVbenVxeGrid } from '#/adapter/vxe-table';
import {
  createCoupon, deleteCoupon, listCoupons, listCouponTypes, updateCoupon,
  type CouponItem, type CouponTypeItem,
} from '#/api/core/spotCoupons';

const modalOpen = ref(false);
const submitting = ref(false);
const formRef = ref<FormInstance>();
const editingId = ref<string | null>(null);
const couponTypes = ref<CouponTypeItem[]>([]);
const formModel = reactive({
  typeId: '',
  title: '',
  description: '',
  validUntil: undefined as Dayjs | undefined,
  stockLimit: 100,
  isVisible: true,
  productId: '',
  usageRules: '',
});
const modalTitle = computed(() => editingId.value ? '编辑卡券模板' : '新增卡券模板');
const typeOptions = computed(() => couponTypes.value.filter((item) => item.enabled).map((item) => ({ label: item.name, value: item.id })));

function resetForm() {
  Object.assign(formModel, {
    typeId: couponTypes.value.find((item) => item.enabled)?.id || '',
    title: '',
    description: '',
    validUntil: dayjs().add(30, 'day'),
    stockLimit: 100,
    isVisible: true,
    productId: '',
    usageRules: '',
  });
}
function openCreate() {
  editingId.value = null;
  resetForm();
  modalOpen.value = true;
}
function openEdit(row: CouponItem) {
  editingId.value = row.id;
  Object.assign(formModel, {
    typeId: row.typeId,
    title: row.title,
    description: row.description,
    validUntil: dayjs(row.validUntil),
    stockLimit: row.stockLimit,
    isVisible: row.isVisible,
    productId: row.productId || '',
    usageRules: row.usageRules ? JSON.stringify(row.usageRules, null, 2) : '',
  });
  modalOpen.value = true;
}
async function submit() {
  await formRef.value?.validate();
  let usageRules: Record<string, unknown> | null = null;
  if (formModel.usageRules.trim()) {
    try {
      usageRules = JSON.parse(formModel.usageRules);
    } catch {
      message.error('使用规则必须是有效的 JSON');
      return;
    }
  }
  submitting.value = true;
  try {
    const payload = {
      typeId: formModel.typeId,
      title: formModel.title.trim(),
      description: formModel.description.trim(),
      validUntil: formModel.validUntil!.toISOString(),
      stockLimit: formModel.stockLimit,
      isVisible: formModel.isVisible,
      productId: formModel.productId.trim() || null,
      usageRules,
    };
    if (editingId.value) {
      await updateCoupon(editingId.value, payload);
      message.success('卡券模板已更新；已经发给玩家的券面不会改变');
    } else {
      await createCoupon(payload);
      message.success('卡券模板已创建');
    }
    modalOpen.value = false;
    await gridApi.query();
  } finally {
    submitting.value = false;
  }
}
function handleDelete(row: CouponItem) {
  Modal.confirm({
    title: `确认删除“${row.title}”？`,
    content: row.grantedCount
      ? '该卡券已有玩家获得。删除会解除景点配置并停止继续发放，但已获得的卡券仍可核销。'
      : '删除后该卡券会从景点配置中移除，且不能再用于发放。',
    okType: 'danger',
    onOk: async () => {
      await deleteCoupon(row.id);
      message.success(row.grantedCount ? '已停止发放并保留玩家卡券' : '卡券模板已删除');
      await gridApi.query();
    },
  });
}

const [Grid, gridApi] = useVbenVxeGrid<CouponItem>({
  formOptions: {
    schema: [
      { component: 'Input', fieldName: 'keyword', label: '关键词', componentProps: { allowClear: true, placeholder: '标题或说明' } },
      {
        component: 'Select',
        fieldName: 'typeId',
        label: '卡券类型',
        componentProps: { allowClear: true, options: typeOptions },
      },
      {
        component: 'Select',
        fieldName: 'state',
        label: '状态',
        componentProps: {
          allowClear: true,
          options: [
            { label: '正常', value: 'active' },
            { label: '已删除', value: 'deleted' },
            { label: '已过期', value: 'expired' },
          ],
        },
      },
    ],
  },
  gridOptions: {
    border: true,
    columns: [
      { field: 'title', title: '卡券标题', minWidth: 200, slots: { default: 'title' } },
      { field: 'typeId', title: '卡券类型', minWidth: 120, slots: { default: 'type' } },
      { field: 'validUntil', title: '有效期至', minWidth: 180, formatter: 'formatDateTime' },
      { field: 'grantedCount', title: '已发', minWidth: 90 },
      { field: 'stockLimit', title: '总库存', minWidth: 90 },
      { field: 'remaining', title: '剩余', minWidth: 90, slots: { default: 'remaining' } },
      { field: 'isVisible', title: '列表可见', minWidth: 100, slots: { default: 'visible' } },
      { field: 'deletedAt', title: '状态', minWidth: 110, slots: { default: 'state' } },
      { align: 'left', fixed: 'right', field: 'actions', title: '操作', minWidth: 150, slots: { default: 'actions' } },
    ],
    pagerConfig: { pageSize: 20 },
    proxyConfig: {
      ajax: {
        query: async ({ page }: any, formValues: Record<string, any>) => {
          const all = await listCoupons({ includeDeleted: true, keyword: formValues.keyword || undefined });
          const now = Date.now();
          const filtered = all.filter((item) => {
            if (formValues.typeId && item.typeId !== formValues.typeId) return false;
            if (formValues.state === 'deleted') return Boolean(item.deletedAt);
            if (formValues.state === 'active') return !item.deletedAt && new Date(item.validUntil).getTime() > now;
            if (formValues.state === 'expired') return !item.deletedAt && new Date(item.validUntil).getTime() <= now;
            return true;
          });
          const start = (page.currentPage - 1) * page.pageSize;
          return { items: filtered.slice(start, start + page.pageSize), total: filtered.length };
        },
      },
    },
    toolbarConfig: { custom: true, refresh: true, search: true, zoom: true },
  },
});

onMounted(async () => {
  couponTypes.value = await listCouponTypes();
  await gridApi.query();
});
</script>

<template>
  <div class="p-5">
    <Grid>
      <template #toolbar-actions>
        <Button v-access:code="'coupon:write'" type="primary" @click="openCreate">新增卡券模板</Button>
      </template>
      <template #title="{ row }">
        <span class="font-medium">{{ row.title }}</span>
        <span class="ml-2 text-xs text-gray-500">{{ row.description }}</span>
      </template>
      <template #type="{ row }">
        <Tag color="blue">{{ couponTypes.find((item) => item.id === row.typeId)?.name || row.type?.name || '-' }}</Tag>
      </template>
      <template #remaining="{ row }">{{ Math.max(0, row.stockLimit - row.grantedCount) }}</template>
      <template #visible="{ row }"><Switch :checked="row.isVisible" disabled size="small" /></template>
      <template #state="{ row }">
        <Tag v-if="row.deletedAt" color="default">已删除</Tag>
        <Tag v-else-if="new Date(row.validUntil).getTime() <= Date.now()" color="red">已过期</Tag>
        <Tag v-else color="green">正常</Tag>
      </template>
      <template #actions="{ row }">
        <Space>
          <Tooltip title="编辑">
            <Button v-if="!row.deletedAt" v-access:code="'coupon:write'" size="small" type="text" @click="openEdit(row)"><EditOutlined /></Button>
          </Tooltip>
          <Tooltip title="删除">
            <Button v-if="!row.deletedAt" v-access:code="'coupon:write'" danger size="small" type="text" @click="handleDelete(row)"><DeleteOutlined /></Button>
          </Tooltip>
        </Space>
      </template>
    </Grid>

    <Modal :open="modalOpen" :title="modalTitle" :confirm-loading="submitting" ok-text="保存" cancel-text="取消" :width="680" destroy-on-close @cancel="modalOpen = false" @ok="submit">
      <Form ref="formRef" :model="formModel" :label-col="{ span: 5 }" :wrapper-col="{ span: 18 }">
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
          <InputNumber v-model:value="formModel.stockLimit" :min="Math.max(1, editingId ? 1 : 1)" :precision="0" style="width: 100%" />
          <div v-if="editingId" class="text-xs text-gray-500">库存不能小于已经发放的数量。</div>
        </Form.Item>
        <Form.Item label="列表可见"><Switch v-model:checked="formModel.isVisible" /></Form.Item>
        <Form.Item label="关联商品 ID"><Input v-model:value="formModel.productId" allow-clear placeholder="可选，仅保留原管理字段，不再自动发券" /></Form.Item>
        <Form.Item label="使用规则">
          <Input.TextArea v-model:value="formModel.usageRules" :rows="4" placeholder='JSON，例如 {"每人限用":1}' />
        </Form.Item>
      </Form>
    </Modal>
  </div>
</template>
