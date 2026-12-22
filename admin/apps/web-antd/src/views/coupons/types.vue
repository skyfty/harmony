<script setup lang="ts">
import type { FormInstance } from 'ant-design-vue';
import { computed, reactive, ref } from 'vue';
import { Button, Form, Input, InputNumber, message, Modal, Space, Switch, Tag, Tooltip } from 'ant-design-vue';
import { DeleteOutlined, EditOutlined } from '@ant-design/icons-vue';
import { useVbenVxeGrid } from '#/adapter/vxe-table';
import {
  createCouponType, deleteCouponType, listCouponTypes, updateCouponType,
  type CouponTypeItem,
} from '#/api/core/spotCoupons';

const modalOpen = ref(false);
const submitting = ref(false);
const editingId = ref<string | null>(null);
const formRef = ref<FormInstance>();
const formModel = reactive({ name: '', code: '', iconUrl: '', sort: 0, enabled: true });
const modalTitle = computed(() => editingId.value ? '编辑卡券类型' : '新增卡券类型');

function resetForm() {
  Object.assign(formModel, { name: '', code: '', iconUrl: '', sort: 0, enabled: true });
}
function openCreate() {
  editingId.value = null;
  resetForm();
  modalOpen.value = true;
}
function openEdit(row: CouponTypeItem) {
  editingId.value = row.id;
  Object.assign(formModel, { name: row.name, code: row.code, iconUrl: row.iconUrl || '', sort: row.sort || 0, enabled: row.enabled });
  modalOpen.value = true;
}
async function submit() {
  await formRef.value?.validate();
  submitting.value = true;
  try {
    const payload = { ...formModel, name: formModel.name.trim(), code: formModel.code.trim().toLowerCase(), iconUrl: formModel.iconUrl.trim() };
    if (editingId.value) {
      await updateCouponType(editingId.value, payload);
      message.success('卡券类型已更新');
    } else {
      await createCouponType(payload);
      message.success('卡券类型已创建');
    }
    modalOpen.value = false;
    await gridApi.query();
  } finally {
    submitting.value = false;
  }
}
function handleDelete(row: CouponTypeItem) {
  Modal.confirm({
    title: `确认删除“${row.name}”？`,
    content: '仍有卡券模板使用该类型时不能删除。',
    okType: 'danger',
    onOk: async () => {
      await deleteCouponType(row.id);
      message.success('卡券类型已删除');
      await gridApi.query();
    },
  });
}

const [Grid, gridApi] = useVbenVxeGrid<CouponTypeItem>({
  formOptions: {
    schema: [
      { component: 'Input', fieldName: 'keyword', label: '关键词', componentProps: { allowClear: true, placeholder: '名称或编码' } },
      {
        component: 'Select',
        fieldName: 'enabled',
        label: '状态',
        componentProps: {
          allowClear: true,
          options: [{ label: '启用', value: true }, { label: '停用', value: false }],
        },
      },
    ],
  },
  gridOptions: {
    border: true,
    columns: [
      { field: 'name', title: '类型名称', minWidth: 180, slots: { default: 'name' } },
      { field: 'code', title: '类型编码', minWidth: 150 },
      { field: 'sort', title: '排序', minWidth: 90, sortable: true },
      { field: 'enabled', title: '状态', minWidth: 100, slots: { default: 'enabled' } },
      { field: 'updatedAt', title: '更新时间', minWidth: 180, formatter: 'formatDateTime' },
      { align: 'left', fixed: 'right', field: 'actions', title: '操作', minWidth: 150, slots: { default: 'actions' } },
    ],
    pagerConfig: { pageSize: 20 },
    proxyConfig: {
      ajax: {
        query: async ({ page }: any, formValues: Record<string, any>) => {
          const keyword = String(formValues.keyword || '').trim().toLowerCase();
          const all = await listCouponTypes();
          const filtered = all.filter((item) => {
            if (keyword && !item.name.toLowerCase().includes(keyword) && !item.code.toLowerCase().includes(keyword)) return false;
            if (formValues.enabled !== undefined && formValues.enabled !== null && item.enabled !== formValues.enabled) return false;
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
</script>

<template>
  <div class="p-5">
    <Grid>
      <template #toolbar-actions>
        <Button v-access:code="'coupon:write'" type="primary" @click="openCreate">新增卡券类型</Button>
      </template>
      <template #name="{ row }">
        <Tag v-if="row.code === 'ticket'" color="blue">门票</Tag>
        <Tag v-else-if="row.code === 'souvenir'" color="purple">纪念品</Tag>
        <Tag v-else-if="row.code === 'photo'" color="cyan">拍照</Tag>
        <Tag v-else-if="row.code === 'discount'" color="orange">减免</Tag>
        <span class="ml-1 font-medium">{{ row.name }}</span>
      </template>
      <template #enabled="{ row }"><Tag :color="row.enabled ? 'green' : 'default'">{{ row.enabled ? '启用' : '停用' }}</Tag></template>
      <template #actions="{ row }">
        <Space>
          <Tooltip title="编辑"><Button v-access:code="'coupon:write'" size="small" type="text" @click="openEdit(row)"><EditOutlined /></Button></Tooltip>
          <Tooltip title="删除"><Button v-access:code="'coupon:write'" danger size="small" type="text" @click="handleDelete(row)"><DeleteOutlined /></Button></Tooltip>
        </Space>
      </template>
    </Grid>

    <Modal :open="modalOpen" :title="modalTitle" :confirm-loading="submitting" ok-text="保存" cancel-text="取消" destroy-on-close @cancel="modalOpen = false" @ok="submit">
      <Form ref="formRef" :model="formModel" :label-col="{ span: 6 }" :wrapper-col="{ span: 17 }">
        <Form.Item label="类型名称" name="name" :rules="[{ required: true, message: '请输入类型名称' }]"><Input v-model:value="formModel.name" allow-clear /></Form.Item>
        <Form.Item label="类型编码" name="code" :rules="[{ required: true, message: '请输入类型编码' }]"><Input v-model:value="formModel.code" allow-clear placeholder="例如 ticket" /></Form.Item>
        <Form.Item label="图标 URL"><Input v-model:value="formModel.iconUrl" allow-clear /></Form.Item>
        <Form.Item label="排序"><InputNumber v-model:value="formModel.sort" :min="0" style="width: 100%" /></Form.Item>
        <Form.Item label="启用"><Switch v-model:checked="formModel.enabled" /></Form.Item>
      </Form>
    </Modal>
  </div>
</template>
