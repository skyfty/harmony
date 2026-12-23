<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { Button, message, Modal, Space, Switch, Tag, Tooltip } from 'ant-design-vue';
import { DeleteOutlined, EditOutlined } from '@ant-design/icons-vue';
import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { listSceneSpotsApi } from '#/api/core/scene-spots';
import {
  deleteCoupon, listCoupons, listCouponTypes,
  type CouponItem, type CouponTypeItem,
} from '#/api/core/spotCoupons';
import CouponFormModal from './components/CouponFormModal.vue';

const modalOpen = ref(false);
const editingCoupon = ref<CouponItem | null>(null);
const couponTypes = ref<CouponTypeItem[]>([]);
const spotOptions = ref<Array<{ label: string; value: string }>>([]);
const typeOptions = computed(() =>
  couponTypes.value.filter((item) => item.enabled).map((item) => ({ label: item.name, value: item.id })),
);

function openCreate() {
  editingCoupon.value = null;
  modalOpen.value = true;
}

function openEdit(row: CouponItem) {
  editingCoupon.value = row;
  modalOpen.value = true;
}

async function handleSaved() {
  modalOpen.value = false;
  await gridApi.query();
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
        fieldName: 'scope',
        label: '适用范围',
        componentProps: {
          allowClear: true,
          options: [
            { label: '公共卡券', value: 'public' },
            { label: '景点专有', value: 'spot' },
          ],
        },
      },
      {
        component: 'Select',
        fieldName: 'spotId',
        label: '所属景点',
        componentProps: {
          allowClear: true,
          options: spotOptions,
          optionFilterProp: 'label',
          placeholder: '选择景点专有卡券',
          showSearch: true,
        },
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
      { field: 'spotId', title: '适用范围', minWidth: 160, slots: { default: 'scope' } },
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
          const all = await listCoupons({
            includeDeleted: true,
            keyword: formValues.keyword || undefined,
            scope: formValues.scope || undefined,
            spotId: formValues.spotId || undefined,
          });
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
  const [typesResult, spotsResult] = await Promise.allSettled([
    listCouponTypes(),
    listSceneSpotsApi({ page: 1, pageSize: 1000 }),
  ]);
  if (typesResult.status === 'fulfilled') {
    couponTypes.value = typesResult.value;
  } else {
    message.error(typesResult.reason instanceof Error ? typesResult.reason.message : '卡券类型加载失败');
  }
  if (spotsResult.status === 'fulfilled') {
    spotOptions.value = spotsResult.value.items.map((spot) => ({ label: spot.title, value: spot.id }));
  } else {
    message.warning('景点列表加载失败，暂不能按景点筛选或选择专有景点');
  }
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
      <template #scope="{ row }">
        <Tag v-if="!row.spotId" color="green">公共</Tag>
        <Tag v-else color="purple">{{ spotOptions.find((item) => item.value === row.spotId)?.label || row.spotName || '景点专有' }}</Tag>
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

    <CouponFormModal
      v-model:open="modalOpen"
      :coupon="editingCoupon"
      @saved="handleSaved"
    />
  </div>
</template>
