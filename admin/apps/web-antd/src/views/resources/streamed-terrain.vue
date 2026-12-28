<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';

import {
  cancelStreamedTerrainJobApi,
  deleteStreamedTerrainApi,
  disableStreamedTerrainApi,
  enableStreamedTerrainApi,
  listStreamedTerrainsApi,
  publishStreamedTerrainApi,
  uploadStreamedTerrainApi,
  type StreamedTerrainAsset,
  type StreamedTerrainRevision,
} from '#/api';

import {
  Button,
  Form,
  Input,
  message,
  Modal,
  Progress,
  Space,
  Table,
  Tag,
  Textarea,
  Upload,
} from 'ant-design-vue';

const loading = ref(false);
const uploading = ref(false);
const uploadOpen = ref(false);
const items = ref<StreamedTerrainAsset[]>([]);
const pagination = reactive({ current: 1, pageSize: 20, total: 0 });
const uploadModel = reactive({ assetId: '', description: '', name: '', file: null as File | null });
let pollTimer: null | number = null;

const columns = [
  { dataIndex: 'name', key: 'name', title: '地形资产', width: 240 },
  { dataIndex: 'currentRevision', key: 'revision', title: '当前版本', width: 190 },
  { dataIndex: 'status', key: 'status', title: '状态', width: 90 },
  { dataIndex: 'sourceSha256', key: 'source', title: '源包哈希', width: 160 },
  { key: 'stats', title: '构建与引用', width: 220 },
  { key: 'actions', title: '操作', width: 320, fixed: 'right' as const },
];

const hasActiveJobs = computed(() =>
  items.value.some((item) =>
    item.jobs.some((job) => ['queued', 'preflighting', 'building', 'validating'].includes(job.status)),
  ),
);

async function load() {
  loading.value = true;
  try {
    const result = await listStreamedTerrainsApi({
      page: pagination.current,
      pageSize: pagination.pageSize,
    });
    items.value = result.items;
    pagination.total = result.total;
  } finally {
    loading.value = false;
  }
}

function openUpload(value?: unknown) {
  const asset = value as StreamedTerrainAsset | undefined;
  uploadModel.assetId = asset?.assetId || '';
  uploadModel.name = '';
  uploadModel.description = '';
  uploadModel.file = null;
  if (asset) uploadModel.name = asset.name;
  uploadOpen.value = true;
}

function selectFile(file: File) {
  uploadModel.file = file;
  if (!uploadModel.name) {
    uploadModel.name = file.name.replace(/\.zip$/i, '');
  }
  return false;
}

async function submitUpload() {
  if (!uploadModel.file) {
    message.warning('请先选择地形源 ZIP');
    return;
  }
  const form = new FormData();
  form.append('source', uploadModel.file);
  form.append('name', uploadModel.name.trim());
  form.append('description', uploadModel.description.trim());
  if (uploadModel.assetId) form.append('assetId', uploadModel.assetId);
  uploading.value = true;
  try {
    await uploadStreamedTerrainApi(form);
    message.success('源包已通过预检并进入构建队列');
    uploadOpen.value = false;
    await load();
  } finally {
    uploading.value = false;
  }
}

function latestReadyRevision(value: unknown): StreamedTerrainRevision | null {
  const asset = value as StreamedTerrainAsset;
  const readyJobs = asset.jobs.filter((job) => job.status === 'ready' && job.revision);
  for (const job of readyJobs) {
    const revision = asset.revisions.find((item) => item.revision === job.revision);
    if (revision) return revision;
  }
  return asset.revisions.at(-1) || null;
}

async function publish(value: unknown) {
  const asset = value as StreamedTerrainAsset;
  const revision = latestReadyRevision(asset);
  if (!revision) return;
  await publishStreamedTerrainApi(asset.assetId, revision.revision);
  message.success('新版本已原子切换');
  await load();
}

async function cancel(value: unknown, jobId: string) {
  const asset = value as StreamedTerrainAsset;
  await cancelStreamedTerrainJobApi(asset.assetId, jobId);
  message.success('已请求取消构建');
  await load();
}

async function toggle(value: unknown) {
  const asset = value as StreamedTerrainAsset;
  if (asset.status === 'disabled') {
    await enableStreamedTerrainApi(asset.assetId);
  } else {
    await disableStreamedTerrainApi(asset.assetId);
  }
  await load();
}

function remove(value: unknown) {
  const asset = value as StreamedTerrainAsset;
  Modal.confirm({
    title: `删除地形“${asset.name}”？`,
    content: '仍被场景或发布包引用时服务端会拒绝操作。',
    okType: 'danger',
    async onOk() {
      await deleteStreamedTerrainApi(asset.assetId);
      message.success('地形资产已删除');
      await load();
    },
  });
}

function formatBytes(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KiB`;
  return `${(value / 1024 / 1024).toFixed(1)} MiB`;
}

onMounted(async () => {
  await load();
  pollTimer = window.setInterval(() => {
    if (hasActiveJobs.value) void load();
  }, 3000);
});

onBeforeUnmount(() => {
  if (pollTimer !== null) window.clearInterval(pollTimer);
});
</script>

<template>
  <div class="p-4">
    <div class="mb-4 flex items-center justify-between">
      <div>
        <h2 class="m-0 text-lg font-medium">流式地形</h2>
        <p class="mt-1 text-sm text-gray-500">上传完整源瓦片包，构建后发布为可拖入场景的 .hterrain 资产。</p>
      </div>
      <Button type="primary" @click="openUpload()">上传地形源包</Button>
    </div>

    <Table
      :columns="columns"
      :data-source="items"
      :loading="loading"
      :pagination="{
        current: pagination.current,
        pageSize: pagination.pageSize,
        total: pagination.total,
        onChange: (page: number) => { pagination.current = page; load(); },
      }"
      :scroll="{ x: 1250 }"
      row-key="assetId"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'name'">
          <div class="font-medium">{{ record.name }}</div>
          <div class="text-xs text-gray-500">{{ record.assetId }}</div>
        </template>
        <template v-else-if="column.key === 'revision'">
          <code>{{ record.currentRevision || '未发布' }}</code>
        </template>
        <template v-else-if="column.key === 'status'">
          <Tag :color="record.status === 'ready' ? 'green' : 'default'">
            {{ record.status === 'ready' ? '可用' : '已停用' }}
          </Tag>
        </template>
        <template v-else-if="column.key === 'source'">
          <code :title="record.sourceSha256">{{ record.sourceSha256.slice(0, 14) }}…</code>
        </template>
        <template v-else-if="column.key === 'stats'">
          <div>{{ record.revisions.length }} 个版本 · {{ record.references }} 个引用</div>
          <div v-if="record.jobs[0]" class="mt-1 w-44">
            <div class="text-xs text-gray-500">{{ record.jobs[0].phase }}</div>
            <Progress
              :percent="Math.round(record.jobs[0].progress * 100)"
              :status="record.jobs[0].status === 'failed' ? 'exception' : 'normal'"
              size="small"
            />
          </div>
        </template>
        <template v-else-if="column.key === 'actions'">
          <Space wrap>
            <Button
              type="link"
              size="small"
              :disabled="!latestReadyRevision(record) || latestReadyRevision(record)?.revision === record.currentRevision"
              @click="publish(record)"
            >发布最新构建</Button>
            <Button type="link" size="small" @click="openUpload(record)">上传新版本</Button>
            <Button
              v-if="record.jobs.some((job: { status: string }) => ['queued', 'preflighting', 'building'].includes(job.status))"
              type="link"
              size="small"
              danger
              @click="cancel(record, record.jobs.find((job: { status: string }) => ['queued', 'preflighting', 'building'].includes(job.status))!.id)"
            >取消构建</Button>
            <Button type="link" size="small" @click="toggle(record)">
              {{ record.status === 'disabled' ? '启用' : '停用' }}
            </Button>
            <Button type="link" size="small" danger :disabled="record.references > 0" @click="remove(record)">
              删除
            </Button>
          </Space>
        </template>
      </template>
    </Table>

    <Modal
      v-model:open="uploadOpen"
      :title="uploadModel.assetId ? '上传地形新版本' : '上传流式地形源包'"
      :confirm-loading="uploading"
      @ok="submitUpload"
    >
      <Form layout="vertical">
        <Form.Item label="地形名称" required>
          <Input
            v-model:value="uploadModel.name"
            :disabled="Boolean(uploadModel.assetId)"
            :maxlength="120"
            placeholder="例如：黄山景区地形"
          />
        </Form.Item>
        <Form.Item label="说明">
          <Textarea v-model:value="uploadModel.description" :rows="3" :maxlength="2000" />
        </Form.Item>
        <Form.Item label="离线源包" required>
          <Upload accept=".zip" :max-count="1" :before-upload="selectFile">
            <Button>选择 ZIP</Button>
          </Upload>
          <div v-if="uploadModel.file" class="mt-2 text-xs text-gray-500">
            {{ uploadModel.file.name }} · {{ formatBytes(uploadModel.file.size) }}
          </div>
        </Form.Item>
      </Form>
    </Modal>
  </div>
</template>
