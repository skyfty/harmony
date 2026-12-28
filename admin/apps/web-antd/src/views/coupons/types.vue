<script setup lang="ts">
import type { FormInstance, UploadFile, UploadProps } from 'ant-design-vue';
import { computed, reactive, ref } from 'vue';
import { Button, Form, Input, InputNumber, message, Modal, Segmented, Space, Switch, Tag, Tooltip, Upload } from 'ant-design-vue';
import { DeleteOutlined, EditOutlined, UploadOutlined } from '@ant-design/icons-vue';
import { IconPicker } from '@vben/common-ui';
import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { uploadFileApi } from '#/api/core/file-uploads';
import {
  createCouponType, deleteCouponType, listCouponTypes, updateCouponType,
  type CouponTypeItem,
} from '#/api/core/spotCoupons';

const ICONIFY_API_ORIGIN = 'https://api.iconify.design';
const COUPON_ICON_COLOR = '%232c6fed';
const ICON_UPLOAD_MAX_SIZE = 2 * 1024 * 1024;
const ICON_UPLOAD_TYPES = new Set(['image/gif', 'image/jpeg', 'image/png', 'image/svg+xml', 'image/webp']);

type IconSource = 'icon' | 'upload';

const modalOpen = ref(false);
const submitting = ref(false);
const editingId = ref<string | null>(null);
const formRef = ref<FormInstance>();
const formModel = reactive({ name: '', code: '', iconUrl: '', sort: 0, enabled: true });
const failedIconUrls = reactive<Record<string, boolean>>({});
const modalTitle = computed(() => editingId.value ? '编辑卡券类型' : '新增卡券类型');
const iconSource = ref<IconSource>('icon');
const selectedIconName = ref('');
const uploadedIconUrl = ref('');
const iconUploadFileList = ref<UploadFile[]>([]);
const iconSourceOptions: Array<{ label: string; value: IconSource }> = [
  { label: '选择图标', value: 'icon' },
  { label: '上传图片', value: 'upload' },
];
const iconUploadProps: UploadProps = {
  accept: 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.svg',
  beforeUpload: (file) => {
    if (!ICON_UPLOAD_TYPES.has(file.type)) {
      message.error('仅支持 PNG、JPG、WebP、GIF 或 SVG 图片');
      return Upload.LIST_IGNORE;
    }
    if (file.size > ICON_UPLOAD_MAX_SIZE) {
      message.error('图标图片不能超过 2 MB');
      return Upload.LIST_IGNORE;
    }
    return false;
  },
  maxCount: 1,
};

function iconNameFromUrl(iconUrl: string): string {
  try {
    const url = new URL(iconUrl);
    if (url.origin !== ICONIFY_API_ORIGIN) return '';
    const [prefix, file] = url.pathname.split('/').filter(Boolean);
    if (!prefix || !file?.endsWith('.svg')) return '';
    return `${decodeURIComponent(prefix)}:${decodeURIComponent(file.slice(0, -4))}`;
  } catch {
    return '';
  }
}

function iconUrlFromName(iconName: string): string {
  const separator = iconName.indexOf(':');
  if (separator <= 0 || separator === iconName.length - 1) return '';
  const prefix = iconName.slice(0, separator);
  const name = iconName.slice(separator + 1);
  return `${ICONIFY_API_ORIGIN}/${encodeURIComponent(prefix)}/${encodeURIComponent(name)}.svg?color=${COUPON_ICON_COLOR}`;
}

function resetIconSource() {
  iconSource.value = 'icon';
  selectedIconName.value = '';
  uploadedIconUrl.value = '';
  iconUploadFileList.value = [];
}

function hasUsableIcon(iconUrl?: string): boolean {
  const url = String(iconUrl || '').trim();
  return Boolean(url) && !failedIconUrls[url];
}

function markIconFailed(iconUrl?: string) {
  const url = String(iconUrl || '').trim();
  if (url) {
    failedIconUrls[url] = true;
  }
}

function resetForm() {
  Object.assign(formModel, { name: '', code: '', iconUrl: '', sort: 0, enabled: true });
  resetIconSource();
}
function openCreate() {
  editingId.value = null;
  resetForm();
  modalOpen.value = true;
}
function openEdit(row: CouponTypeItem) {
  editingId.value = row.id;
  Object.assign(formModel, { name: row.name, code: row.code, iconUrl: row.iconUrl || '', sort: row.sort || 0, enabled: row.enabled });
  resetIconSource();
  const selectedIcon = iconNameFromUrl(formModel.iconUrl);
  if (selectedIcon) {
    selectedIconName.value = selectedIcon;
  } else if (formModel.iconUrl.trim()) {
    iconSource.value = 'upload';
    uploadedIconUrl.value = formModel.iconUrl.trim();
    iconUploadFileList.value = [{
      name: '当前图标',
      status: 'done',
      thumbUrl: uploadedIconUrl.value,
      uid: 'existing-icon',
      url: uploadedIconUrl.value,
    }];
  }
  modalOpen.value = true;
}

async function resolveIconUrl(): Promise<string> {
  if (iconSource.value === 'icon') {
    return iconUrlFromName(selectedIconName.value.trim());
  }
  const file = iconUploadFileList.value[0];
  if (!file) return '';
  const originFile = file.originFileObj as File | undefined;
  if (!originFile) {
    return uploadedIconUrl.value.trim();
  }
  const formData = new FormData();
  formData.append('file', originFile);
  formData.append('module', 'coupon-type');
  formData.append('label', `${formModel.name.trim() || '卡券类型'} 图标`);
  const uploaded = await uploadFileApi(formData);
  const iconUrl = String(uploaded?.url || '').trim();
  if (!iconUrl) {
    throw new Error('图标上传失败：服务端未返回图片地址');
  }
  uploadedIconUrl.value = iconUrl;
  return iconUrl;
}

async function submit() {
  await formRef.value?.validate();
  submitting.value = true;
  try {
    const iconUrl = await resolveIconUrl();
    const payload = { ...formModel, name: formModel.name.trim(), code: formModel.code.trim().toLowerCase(), iconUrl };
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
          for (const url of Object.keys(failedIconUrls)) {
            delete failedIconUrls[url];
          }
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
        <img
          v-if="hasUsableIcon(row.iconUrl)"
          :src="row.iconUrl"
          alt=""
          class="mr-1 inline-block h-[18px] w-[18px] object-contain align-middle"
          @error="markIconFailed(row.iconUrl)"
        />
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
        <Form.Item label="图标">
          <div class="flex w-full flex-col gap-2">
            <Segmented v-model:value="iconSource" :options="iconSourceOptions" block />
            <div v-if="iconSource === 'icon'" class="flex w-full items-center gap-2">
              <div class="min-w-0 flex-1">
                <IconPicker v-model="selectedIconName" prefix="ant-design" />
              </div>
              <Button v-if="selectedIconName" @click="selectedIconName = ''">
                清除
              </Button>
            </div>
            <template v-else>
              <Upload
                v-model:file-list="iconUploadFileList"
                list-type="picture"
                v-bind="iconUploadProps"
              >
                <Button>
                  <UploadOutlined />
                  选择图片
                </Button>
              </Upload>
              <span class="text-xs text-gray-500">
                支持 PNG、JPG、WebP、GIF、SVG，图片不超过 2 MB
              </span>
            </template>
          </div>
        </Form.Item>
        <Form.Item label="排序"><InputNumber v-model:value="formModel.sort" :min="0" style="width: 100%" /></Form.Item>
        <Form.Item label="启用"><Switch v-model:checked="formModel.enabled" /></Form.Item>
      </Form>
    </Modal>
  </div>
</template>
