<script setup lang="ts">
import { ref } from 'vue';
import { Button, Descriptions, Modal, Space, Tag, Tooltip } from 'ant-design-vue';
import { EyeOutlined } from '@ant-design/icons-vue';
import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { listIssuedCoupons, type IssuedCouponItem } from '#/api/core/spotCoupons';

const detailOpen = ref(false);
const current = ref<IssuedCouponItem | null>(null);

function openDetail(row: IssuedCouponItem) {
  current.value = row;
  detailOpen.value = true;
}

function statusLabel(status: IssuedCouponItem['status']) {
  return { unused: '可使用', used: '已核销', expired: '已过期' }[status];
}
function statusColor(status: IssuedCouponItem['status']) {
  return { unused: 'green', used: 'blue', expired: 'default' }[status];
}

const [Grid] = useVbenVxeGrid<IssuedCouponItem>({
  formOptions: {
    schema: [
      { component: 'Input', fieldName: 'userId', label: '玩家 ID', componentProps: { allowClear: true } },
      { component: 'Input', fieldName: 'couponTitle', label: '卡券标题', componentProps: { allowClear: true } },
      {
        component: 'Select',
        fieldName: 'status',
        label: '状态',
        componentProps: {
          allowClear: true,
          options: [
            { label: '可使用', value: 'unused' },
            { label: '已核销', value: 'used' },
            { label: '已过期', value: 'expired' },
          ],
        },
      },
      { component: 'RangePicker', fieldName: 'claimedAt', label: '领取时间' },
    ],
  },
  gridOptions: {
    border: true,
    columns: [
      { field: 'snapshot.title', title: '卡券快照', minWidth: 220, slots: { default: 'title' } },
      { field: 'snapshot.typeName', title: '类型', minWidth: 110, slots: { default: 'type' } },
      { field: 'userId', title: '持券玩家 ID', minWidth: 210 },
      { field: 'status', title: '状态', minWidth: 100, slots: { default: 'status' } },
      { field: 'claimedAt', title: '领取时间', minWidth: 180, formatter: 'formatDateTime' },
      { field: 'expiresAt', title: '有效期至', minWidth: 180, formatter: 'formatDateTime' },
      { field: 'redeemerUserId', title: '核销玩家 ID', minWidth: 210 },
      { align: 'left', fixed: 'right', field: 'actions', title: '操作', minWidth: 120, slots: { default: 'actions' } },
    ],
    pagerConfig: { pageSize: 20 },
    proxyConfig: {
      ajax: {
        query: async ({ page }: any, formValues: Record<string, any>) => {
          const all = await listIssuedCoupons();
          const title = String(formValues.couponTitle || '').trim().toLowerCase();
          const filtered = all.filter((item) => {
            if (formValues.userId && !item.userId.toLowerCase().includes(String(formValues.userId).trim().toLowerCase())) return false;
            if (title && !item.snapshot.title.toLowerCase().includes(title)) return false;
            if (formValues.status && item.status !== formValues.status) return false;
            if (formValues.claimedAt?.length) {
              const time = new Date(item.claimedAt).getTime();
              if (time < new Date(formValues.claimedAt[0]).getTime() || time > new Date(formValues.claimedAt[1]).getTime()) return false;
            }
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
      <template #title="{ row }">
        <div class="font-medium">{{ row.snapshot.title }}</div>
        <div class="text-xs text-gray-500">{{ row.snapshot.description }}</div>
      </template>
      <template #type="{ row }"><Tag color="blue">{{ row.snapshot.typeName || '-' }}</Tag></template>
      <template #status="{ row }"><Tag :color="statusColor(row.status)">{{ statusLabel(row.status) }}</Tag></template>
      <template #actions="{ row }">
        <Space>
          <Tooltip title="详情"><Button size="small" type="text" @click="openDetail(row)"><EyeOutlined /></Button></Tooltip>
        </Space>
      </template>
    </Grid>

    <Modal v-model:open="detailOpen" title="玩家卡券详情" :footer="null" :width="720">
      <Descriptions v-if="current" :column="2" bordered size="small">
        <Descriptions.Item label="玩家卡券 ID" :span="2">{{ current.id }}</Descriptions.Item>
        <Descriptions.Item label="卡券模板 ID">{{ current.couponId }}</Descriptions.Item>
        <Descriptions.Item label="状态"><Tag :color="statusColor(current.status)">{{ statusLabel(current.status) }}</Tag></Descriptions.Item>
        <Descriptions.Item label="标题">{{ current.snapshot.title }}</Descriptions.Item>
        <Descriptions.Item label="类型">{{ current.snapshot.typeName || '-' }}</Descriptions.Item>
        <Descriptions.Item label="说明" :span="2">{{ current.snapshot.description }}</Descriptions.Item>
        <Descriptions.Item label="持券玩家 ID" :span="2">{{ current.userId }}</Descriptions.Item>
        <Descriptions.Item label="领取时间">{{ new Date(current.claimedAt).toLocaleString() }}</Descriptions.Item>
        <Descriptions.Item label="有效期至">{{ new Date(current.expiresAt).toLocaleString() }}</Descriptions.Item>
        <Descriptions.Item v-if="current.status === 'used'" label="核销时间">{{ current.usedAt ? new Date(current.usedAt).toLocaleString() : '-' }}</Descriptions.Item>
        <Descriptions.Item v-if="current.status === 'used'" label="核销玩家 ID">{{ current.redeemerUserId || '-' }}</Descriptions.Item>
      </Descriptions>
      <div class="mt-3 text-xs text-gray-500">玩家卡券保存领取时的券面快照。后续修改模板不会改变这里的标题、说明、类型和有效期；核销记录不可人工改写。</div>
    </Modal>
  </div>
</template>
