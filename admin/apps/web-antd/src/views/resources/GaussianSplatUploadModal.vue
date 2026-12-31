<script setup lang="ts">
import type {
  GaussianSplatConfigPayload,
  ResourceAssetItem,
} from '#/api/core/resources';

import { computed, reactive, ref, watch } from 'vue';

import {
  completeGaussianSplatUploadApi,
  createGaussianSplatUploadApi,
  getGaussianSplatConfigApi,
  getGaussianSplatUploadApi,
  updateGaussianSplatConfigApi,
  uploadGaussianSplatChunkApi,
  uploadGaussianSplatCoverApi,
} from '#/api';
import {
  Alert,
  Button,
  Input,
  InputNumber,
  message,
  Modal,
  Progress,
  Select,
  Space,
  Tag,
} from 'ant-design-vue';

const props = defineProps<{
  asset: null | ResourceAssetItem;
  open: boolean;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  uploaded: [assetId: string];
}>();

const qualityOptions = [
  { label: '自动', value: 'auto' },
  { label: '低', value: 'low' },
  { label: '中', value: 'medium' },
  { label: '高', value: 'high' },
  { label: '超高', value: 'ultra' },
];
const axisOptions = ['+X', '-X', '+Y', '-Y', '+Z', '-Z'].map((value) => ({
  label: value,
  value,
}));

function emptyConfig(): GaussianSplatConfigPayload {
  return {
    normalization: {
      sourceUp: '+Y',
      sourceForward: '+Z',
      unitScale: 1,
      originOffset: [0, 0, 0],
    },
    defaults: {
      appearance: { opacity: 1, tint: [1, 1, 1], brightness: 1 },
      clip: { enabled: false, min: [-1, -1, -1], max: [1, 1, 1] },
      performance: { quality: 'auto', lod: undefined, maxGaussians: undefined },
    },
  };
}

const openModel = computed({
  get: () => props.open,
  set: (value: boolean) => emit('update:open', value),
});
const editing = computed(() => Boolean(props.asset?.id));
const title = computed(() => (editing.value ? '替换或编辑高斯泼溅' : '上传高斯泼溅'));
const config = reactive<GaussianSplatConfigPayload>(emptyConfig());
const selectedFile = ref<File | null>(null);
const selectedCover = ref<File | null>(null);
const assetName = ref('');
const activeAssetId = ref('');
const loadingConfig = ref(false);
const busy = ref(false);
const savingConfig = ref(false);
const phase = ref<'config' | 'upload'>('upload');
const progress = ref(0);
const progressLabel = ref('');
const errorMessage = ref('');
const isPublic = ref(false);
const technical = ref<Record<string, unknown>>({});

function assignConfig(value: GaussianSplatConfigPayload) {
  config.normalization.sourceUp = value.normalization.sourceUp;
  config.normalization.sourceForward = value.normalization.sourceForward;
  config.normalization.unitScale = Number(value.normalization.unitScale);
  config.normalization.originOffset.splice(
    0,
    3,
    ...value.normalization.originOffset.map(Number),
  );
  config.defaults.appearance.opacity = Number(value.defaults.appearance.opacity);
  config.defaults.appearance.brightness = Number(value.defaults.appearance.brightness);
  config.defaults.appearance.tint.splice(
    0,
    3,
    ...value.defaults.appearance.tint.map(Number),
  );
  config.defaults.clip.enabled = Boolean(value.defaults.clip.enabled);
  config.defaults.clip.min.splice(0, 3, ...value.defaults.clip.min.map(Number));
  config.defaults.clip.max.splice(0, 3, ...value.defaults.clip.max.map(Number));
  config.defaults.performance.quality = value.defaults.performance.quality;
  config.defaults.performance.lod = value.defaults.performance.lod ?? undefined;
  config.defaults.performance.maxGaussians = value.defaults.performance.maxGaussians ?? undefined;
}

async function loadConfig(assetId: string) {
  loadingConfig.value = true;
  try {
    const status = await getGaussianSplatConfigApi(assetId);
    assignConfig(status.config);
    isPublic.value = status.public;
    technical.value = status.config.technical ?? {};
    activeAssetId.value = assetId;
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '读取配置失败';
  } finally {
    loadingConfig.value = false;
  }
}

watch(
  () => [props.open, props.asset?.id] as const,
  ([open, assetId]) => {
    if (!open) return;
    selectedFile.value = null;
    selectedCover.value = null;
    errorMessage.value = '';
    progress.value = 0;
    progressLabel.value = '';
    phase.value = 'upload';
    activeAssetId.value = assetId ?? '';
    assetName.value = props.asset?.name ?? '';
    assignConfig(emptyConfig());
    isPublic.value = false;
    technical.value = {};
    if (assetId) void loadConfig(assetId);
  },
  { immediate: true },
);

function handleFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] ?? null;
  selectedFile.value = file;
  errorMessage.value = '';
  if (file && !assetName.value.trim()) {
    assetName.value = file.name.replace(/\.rad$/i, '');
  }
}

function handleCover(event: Event) {
  const input = event.target as HTMLInputElement;
  selectedCover.value = input.files?.[0] ?? null;
}

function uploadStorageKey(file: File): string {
  return [
    'harmony-gaussian-splat-upload',
    activeAssetId.value || 'new',
    file.name,
    file.size,
    file.lastModified,
  ].join(':');
}

async function uploadAndFinalize() {
  const file = selectedFile.value;
  if (!file) {
    errorMessage.value = '请选择 .rad 文件';
    return;
  }
  if (!file.name.toLowerCase().endsWith('.rad')) {
    errorMessage.value = 'Editor 不再导入 .rad，请在这里上传扩展名为 .rad 的文件';
    return;
  }
  if (!assetName.value.trim()) {
    errorMessage.value = '请输入资产名称';
    return;
  }
  errorMessage.value = '';
  busy.value = true;
  progress.value = 0;
  const key = uploadStorageKey(file);
  try {
    let session;
    const savedId = localStorage.getItem(key);
    if (savedId) {
      try {
        const resumed = await getGaussianSplatUploadApi(savedId);
        if (resumed.byteLength === file.size) {
          session = resumed;
        }
      } catch {
        localStorage.removeItem(key);
      }
    }
    if (!session) {
      session = await createGaussianSplatUploadApi({
        name: assetName.value.trim(),
        filename: file.name,
        byteLength: file.size,
        replaceConfigAssetId: activeAssetId.value || undefined,
      });
      localStorage.setItem(key, session.uploadId);
    }
    progressLabel.value = '正在上传分片';
    while (session.receivedBytes < file.size) {
      const index = Math.floor(session.receivedBytes / session.chunkSize);
      const offset = index * session.chunkSize;
      const chunk = file.slice(offset, Math.min(file.size, offset + session.chunkSize));
      const response = await uploadGaussianSplatChunkApi(session.uploadId, index, chunk);
      session.receivedBytes = response.receivedBytes;
      progress.value = Math.min(99, Math.floor((session.receivedBytes / file.size) * 100));
    }
    progressLabel.value = '正在校验 RAD 并生成配置';
    const completed = await completeGaussianSplatUploadApi(session.uploadId);
    localStorage.removeItem(key);
    progress.value = 100;
    activeAssetId.value = completed.assetId;
    message.success(editing.value ? '高斯泼溅已原子替换' : '高斯泼溅已上传并加入默认分类');
    emit('uploaded', completed.assetId);
    if (selectedCover.value) {
      try {
        await uploadGaussianSplatCoverApi(completed.assetId, selectedCover.value);
        selectedCover.value = null;
      } catch (coverError) {
        message.warning(
          `资产已入库，但封面上传失败：${coverError instanceof Error ? coverError.message : '未知错误'}`,
        );
      }
    }
    if (activeAssetId.value) await loadConfig(completed.assetId);
    phase.value = 'config';
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '上传失败，可重新选择同一文件续传';
  } finally {
    busy.value = false;
  }
}

async function saveConfig() {
  if (!activeAssetId.value) return;
  savingConfig.value = true;
  errorMessage.value = '';
  try {
    await updateGaussianSplatConfigApi(activeAssetId.value, JSON.parse(JSON.stringify(config)));
    if (selectedCover.value) {
      await uploadGaussianSplatCoverApi(activeAssetId.value, selectedCover.value);
      selectedCover.value = null;
    }
    message.success('配置已保存，未显式覆盖的场景会立即采用新的默认值');
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '保存配置失败';
  } finally {
    savingConfig.value = false;
  }
}
</script>

<template>
  <Modal
    v-model:open="openModel"
    :title="title"
    :width="860"
    :footer="null"
    destroy-on-close
  >
    <Alert v-if="errorMessage" :message="errorMessage" type="error" show-icon style="margin-bottom: 16px" />
    <Alert
      v-if="isPublic"
      message="该资产已被公开场景引用；替换后的新文件也会继续公开生效。"
      type="warning"
      show-icon
      style="margin-bottom: 16px"
    />

    <Space style="margin-bottom: 16px">
      <Button :type="phase === 'upload' ? 'primary' : 'default'" @click="phase = 'upload'">
        {{ editing ? '替换 .rad' : '上传 .rad' }}
      </Button>
      <Button
        v-if="activeAssetId"
        :type="phase === 'config' ? 'primary' : 'default'"
        :loading="loadingConfig"
        @click="phase = 'config'"
      >
        解析与默认渲染配置
      </Button>
    </Space>

    <div v-if="phase === 'upload'">
      <Alert
        message="文件只保存在服务器。上传成功并解析后立即可用，不再需要把 .rad 导入 Editor。"
        type="info"
        show-icon
        style="margin-bottom: 16px"
      />
      <div class="splat-form-row">
        <label>资产名称</label>
        <Input v-model:value="assetName" placeholder="例如：园区入口扫描" :disabled="busy" />
      </div>
      <div class="splat-form-row">
        <label>RAD 文件</label>
        <input type="file" accept=".rad,application/vnd.sparkjs.rad" :disabled="busy" @change="handleFile" />
        <span v-if="selectedFile" class="splat-hint">{{ selectedFile.name }}</span>
      </div>
      <div class="splat-form-row">
        <label>可选封面</label>
        <input type="file" accept="image/png,image/jpeg,image/webp" :disabled="busy" @change="handleCover" />
        <span v-if="selectedCover" class="splat-hint">{{ selectedCover.name }}</span>
      </div>
      <Progress v-if="busy || progress > 0" :percent="progress" :status="busy ? 'active' : 'normal'" />
      <div v-if="progressLabel" class="splat-hint" style="margin-bottom: 12px">{{ progressLabel }}</div>
      <Button type="primary" :loading="busy" :disabled="!selectedFile" @click="uploadAndFinalize">
        {{ activeAssetId ? '上传并替换当前资产' : '上传并入库' }}
      </Button>
    </div>

    <div v-else>
      <div class="splat-form-row">
        <label>来源文件</label>
        <Tag>{{ String(config.normalization.sourceUp) }} 朝上 / {{ String(config.normalization.sourceForward) }} 朝前</Tag>
        <span class="splat-hint">
          解析得到 {{ Number(technical.gaussianCount || 0).toLocaleString() }} 个高斯，
          {{ technical.chunkCount || 0 }} 个流式块，LOD {{ (technical.lodLevels as unknown[] | undefined)?.join(', ') || '-' }}
        </span>
      </div>
      <div class="splat-grid">
        <label>源上方向</label>
        <Select v-model:value="config.normalization.sourceUp" :options="axisOptions" />
        <label>源前方向</label>
        <Select v-model:value="config.normalization.sourceForward" :options="axisOptions" />
        <label>源单位换算为米</label>
        <InputNumber v-model:value="config.normalization.unitScale" :min="0.000000001" :step="0.1" />
      </div>
      <div class="splat-form-row">
        <label>归一化原点偏移</label>
        <Space>
          <InputNumber v-for="axis in 3" :key="`origin-${axis}`" v-model:value="config.normalization.originOffset[axis - 1]" :step="0.1" />
        </Space>
      </div>
      <div class="splat-grid">
        <label>整体不透明度</label>
        <InputNumber v-model:value="config.defaults.appearance.opacity" :min="0" :max="1" :step="0.05" />
        <label>亮度乘值</label>
        <InputNumber v-model:value="config.defaults.appearance.brightness" :min="0" :max="8" :step="0.05" />
        <label>默认画质</label>
        <Select v-model:value="config.defaults.performance.quality" :options="qualityOptions" />
        <label>固定 LOD（空为自动）</label>
        <InputNumber v-model:value="config.defaults.performance.lod" :min="0" :precision="0" placeholder="自动" />
        <label>最大高斯数量（空为不限）</label>
        <InputNumber v-model:value="config.defaults.performance.maxGaussians" :min="1" :precision="0" placeholder="设备预算" />
      </div>
      <div class="splat-form-row">
        <label>颜色乘值 RGB</label>
        <Space>
          <InputNumber v-for="channel in 3" :key="`tint-${channel}`" v-model:value="config.defaults.appearance.tint[channel - 1]" :min="0" :max="8" :step="0.05" />
        </Space>
      </div>
      <div class="splat-form-row">
        <label>默认局部裁剪</label>
        <Space>
          <input v-model="config.defaults.clip.enabled" type="checkbox" />
          <span>启用</span>
        </Space>
      </div>
      <div v-if="config.defaults.clip.enabled" class="splat-grid">
        <label>裁剪最小点</label>
        <Space>
          <InputNumber v-for="axis in 3" :key="`clip-min-${axis}`" v-model:value="config.defaults.clip.min[axis - 1]" />
        </Space>
        <label>裁剪最大点</label>
        <Space>
          <InputNumber v-for="axis in 3" :key="`clip-max-${axis}`" v-model:value="config.defaults.clip.max[axis - 1]" />
        </Space>
      </div>
      <div class="splat-form-row">
        <label>更新封面</label>
        <input type="file" accept="image/png,image/jpeg,image/webp" @change="handleCover" />
      </div>
      <Button type="primary" :loading="savingConfig" @click="saveConfig">保存配置</Button>
    </div>
  </Modal>
</template>

<style scoped>
.splat-form-row {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-bottom: 14px;
}
.splat-form-row > label {
  flex: 0 0 130px;
  font-weight: 500;
}
.splat-grid {
  display: grid;
  grid-template-columns: 150px minmax(0, 1fr);
  gap: 12px 16px;
  align-items: center;
  margin-bottom: 14px;
}
.splat-hint {
  color: #8c8c8c;
  font-size: 12px;
}
</style>
