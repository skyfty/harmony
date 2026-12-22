<script setup lang="ts">
import type { SceneSpotImageItem, SceneSpotImageKind } from '../spot-image';

import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';

import { VCropper } from '@vben/common-ui';

import {
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  SwapOutlined,
} from '@ant-design/icons-vue';
import {
  Image as AntImage,
  Button,
  message,
  Modal,
  Space,
  Tag,
  Tooltip,
} from 'ant-design-vue';

import { $t } from '#/locales';

import {
  createSceneSpotImageUid,
  SCENE_SPOT_IMAGE_PRESETS,
} from '../spot-image';

interface CropJob {
  batchIndex: number;
  batchSize: number;
  mode: 'add' | 'recrop' | 'replace';
  name: string;
  sourceFile?: File;
  sourceUrl?: string;
  targetUid?: string;
  uid: string;
}

interface ActiveCropJob extends CropJob {
  displayUrl: string;
  ownsDisplayUrl: boolean;
  sourceMime: string;
  sourceWidth: number;
  sourceHeight: number;
}

const props = withDefaults(
  defineProps<{
    disabled?: boolean;
    kind: SceneSpotImageKind;
    max?: number;
    modelValue: SceneSpotImageItem[];
  }>(),
  {
    disabled: false,
    max: 1,
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: SceneSpotImageItem[]];
}>();

const SUPPORTED_IMAGE_TYPES = new Set([
  'image/bmp',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const t = (key: string, args?: Record<string, unknown>) =>
  $t(key as never, args as never);

const preset = computed(() => SCENE_SPOT_IMAGE_PRESETS[props.kind]);
const fileInputRef = ref<HTMLInputElement>();
const cropperRef = ref<InstanceType<typeof VCropper>>();
const cropJobs = ref<CropJob[]>([]);
const activeCrop = ref<ActiveCropJob>();
const cropProcessing = ref(false);
const activatingCrop = ref(false);
const replacementUid = ref<string>();
const ownedPreviewUrls = new Set<string>();

const presentCount = computed(() => props.modelValue.length);
const queuedAddCount = computed(
  () => cropJobs.value.filter((job) => job.mode === 'add').length,
);
const canAdd = computed(
  () =>
    !props.disabled && presentCount.value + queuedAddCount.value < props.max,
);
const cropTitle = computed(() =>
  t(`page.sceneSpots.index.imageEditor.cropTitle.${props.kind}`),
);
const cropProgress = computed(() => {
  const job = activeCrop.value;
  if (!job || job.batchSize <= 1) {
    return '';
  }
  return t('page.sceneSpots.index.imageEditor.progress', {
    current: job.batchIndex,
    total: job.batchSize,
  });
});

function getDisplayUrl(item: SceneSpotImageItem): string {
  return item.previewUrl || item.sourceUrl || '';
}

function revokePreviewUrls(keptItems: SceneSpotImageItem[]) {
  const keptUrls = new Set(
    keptItems.flatMap((item) => (item.previewUrl ? [item.previewUrl] : [])),
  );
  for (const url of ownedPreviewUrls) {
    if (!keptUrls.has(url)) {
      URL.revokeObjectURL(url);
      ownedPreviewUrls.delete(url);
    }
  }
}

function updateItems(items: SceneSpotImageItem[]) {
  revokePreviewUrls(items);
  emit('update:modelValue', items);
}

function closeFilePicker() {
  replacementUid.value = undefined;
  if (fileInputRef.value) {
    fileInputRef.value.value = '';
  }
}

function chooseFiles(replacement?: string) {
  if (props.disabled) {
    return;
  }
  replacementUid.value = replacement;
  if (fileInputRef.value) {
    fileInputRef.value.multiple = props.kind === 'slide' && !replacement;
    fileInputRef.value.value = '';
    fileInputRef.value.click();
  }
}

function normalizeMime(file?: File, url = ''): string {
  if (file?.type) {
    return file.type.toLowerCase();
  }
  const normalizedUrl = url.split(/[?#]/)[0]?.toLowerCase() || '';
  if (normalizedUrl.endsWith('.png')) return 'image/png';
  if (normalizedUrl.endsWith('.webp')) return 'image/webp';
  if (normalizedUrl.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

function getFileBaseName(name: string): string {
  return name.replace(/\.[^.]+$/u, '').trim() || 'image';
}

function getOutputFileName(job: CropJob, mime: string): string {
  const extension = mime === 'image/png' ? 'png' : 'jpg';
  return `${getFileBaseName(job.name)}-cropped.${extension}`;
}

function loadImage(
  source: Blob | string,
): Promise<{ height: number; width: number }> {
  return new Promise((resolve, reject) => {
    const image = new window.Image();
    let objectUrl = '';
    if (source instanceof Blob) {
      objectUrl = URL.createObjectURL(source);
    }
    const dispose = () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
    image.addEventListener(
      'load',
      () => {
        const { naturalHeight, naturalWidth } = image;
        dispose();
        if (naturalWidth <= 0 || naturalHeight <= 0) {
          reject(
            new Error(t('page.sceneSpots.index.imageEditor.error.decode')),
          );
          return;
        }
        resolve({ width: naturalWidth, height: naturalHeight });
      },
      { once: true },
    );
    image.addEventListener(
      'error',
      () => {
        dispose();
        reject(new Error(t('page.sceneSpots.index.imageEditor.error.decode')));
      },
      { once: true },
    );
    image.src = objectUrl || (source as string);
  });
}

function createCropJob(
  file: File,
  mode: CropJob['mode'],
  batchIndex: number,
  batchSize: number,
  targetUid?: string,
): CropJob {
  return {
    uid: createSceneSpotImageUid('crop'),
    name: file.name,
    sourceFile: file,
    mode,
    targetUid,
    batchIndex,
    batchSize,
  };
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = [...(input.files || [])];
  const targetUid = replacementUid.value;
  closeFilePicker();
  if (files.length === 0) {
    return;
  }

  const nonImage = files.find(
    (file) => !SUPPORTED_IMAGE_TYPES.has(file.type.toLowerCase()),
  );
  if (nonImage) {
    message.error(t('page.sceneSpots.index.imageEditor.error.notImage'));
  }
  const imageFiles = files.filter((file) =>
    SUPPORTED_IMAGE_TYPES.has(file.type.toLowerCase()),
  );

  if (targetUid) {
    const file = imageFiles[0];
    if (file) {
      cropJobs.value.push(createCropJob(file, 'replace', 1, 1, targetUid));
    }
  } else {
    const available = Math.max(
      0,
      props.max - props.modelValue.length - queuedAddCount.value,
    );
    const accepted = imageFiles.slice(0, available);
    if (imageFiles.length > available) {
      message.warning(
        t('page.sceneSpots.index.imageEditor.error.limit', {
          max: props.max,
        }),
      );
    }
    accepted.forEach((file, index) => {
      cropJobs.value.push(
        createCropJob(file, 'add', index + 1, accepted.length),
      );
    });
  }

  cropJobs.value = [...cropJobs.value];
  void activateNextCrop();
}

function cleanupActiveCrop() {
  const job = activeCrop.value;
  if (job?.ownsDisplayUrl) {
    URL.revokeObjectURL(job.displayUrl);
  }
  activeCrop.value = undefined;
}

async function activateNextCrop() {
  if (activeCrop.value || activatingCrop.value) {
    return;
  }
  activatingCrop.value = true;
  try {
    while (!activeCrop.value && cropJobs.value.length > 0) {
      const job = cropJobs.value.shift();
      if (!job) {
        return;
      }
      if (job.mode !== 'add') {
        const targetExists = props.modelValue.some(
          (item) => item.uid === job.targetUid,
        );
        if (!targetExists) {
          continue;
        }
      }

      let displayUrl = job.sourceUrl || '';
      let ownsDisplayUrl = false;
      try {
        if (!displayUrl && job.sourceFile) {
          displayUrl = URL.createObjectURL(job.sourceFile);
          ownsDisplayUrl = true;
        }
        if (!displayUrl && job.targetUid) {
          const sourceItem = props.modelValue.find(
            (item) => item.uid === job.targetUid,
          );
          if (sourceItem?.sourceFile) {
            displayUrl = URL.createObjectURL(sourceItem.sourceFile);
            ownsDisplayUrl = true;
          } else if (sourceItem?.sourceUrl) {
            displayUrl = sourceItem.sourceUrl;
          }
        }
        if (!displayUrl) {
          throw new Error(t('page.sceneSpots.index.imageEditor.error.decode'));
        }

        const dimensions = await loadImage(job.sourceFile || displayUrl);
        if (
          props.kind === 'cover' &&
          (dimensions.width < preset.value.width ||
            dimensions.height < preset.value.height)
        ) {
          message.error(
            t('page.sceneSpots.index.imageEditor.error.coverTooSmall', {
              width: preset.value.width,
              height: preset.value.height,
            }),
          );
          if (ownsDisplayUrl) {
            URL.revokeObjectURL(displayUrl);
          }
          continue;
        }

        activeCrop.value = {
          ...job,
          displayUrl,
          ownsDisplayUrl,
          sourceMime: normalizeMime(job.sourceFile, job.sourceUrl),
          sourceWidth: dimensions.width,
          sourceHeight: dimensions.height,
        };
      } catch (error) {
        if (ownsDisplayUrl && displayUrl) {
          URL.revokeObjectURL(displayUrl);
        }
        message.error(
          error instanceof Error
            ? error.message
            : t('page.sceneSpots.index.imageEditor.error.decode'),
        );
      }
    }
  } finally {
    activatingCrop.value = false;
  }
}

function outputMimeFor(sourceMime: string): 'image/jpeg' | 'image/png' {
  if (
    sourceMime === 'image/png' ||
    sourceMime === 'image/webp' ||
    sourceMime === 'image/gif'
  ) {
    return 'image/png';
  }
  return 'image/jpeg';
}

async function resizeImageBlob(
  blob: Blob,
  maxWidth: number,
  maxHeight: number,
  mime: 'image/jpeg' | 'image/png',
): Promise<Blob> {
  const dimensions = await loadImage(blob);
  const scale = Math.min(
    1,
    maxWidth / dimensions.width,
    maxHeight / dimensions.height,
  );
  if (scale >= 1) {
    return blob;
  }

  const width = Math.max(1, Math.round(dimensions.width * scale));
  const height = Math.max(1, Math.round(dimensions.height * scale));
  const bitmapUrl = URL.createObjectURL(blob);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new window.Image();
      element.addEventListener('load', () => resolve(element), { once: true });
      element.addEventListener(
        'error',
        () =>
          reject(
            new Error(t('page.sceneSpots.index.imageEditor.error.decode')),
          ),
        { once: true },
      );
      element.src = bitmapUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error(t('page.sceneSpots.index.imageEditor.error.export'));
    }
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) =>
          result
            ? resolve(result)
            : reject(
                new Error(t('page.sceneSpots.index.imageEditor.error.export')),
              ),
        mime,
        0.92,
      );
    });
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

function saveCropResult(job: CropJob, file: File, previewUrl: string) {
  if (job.mode === 'add') {
    const item: SceneSpotImageItem = {
      uid: createSceneSpotImageUid(`scene-spot-${props.kind}`),
      name: job.name,
      sourceFile: job.sourceFile,
      file,
      previewUrl,
    };
    ownedPreviewUrls.add(previewUrl);
    updateItems([...props.modelValue, item]);
    return;
  }

  const index = props.modelValue.findIndex(
    (item) => item.uid === job.targetUid,
  );
  if (index === -1) {
    URL.revokeObjectURL(previewUrl);
    return;
  }
  ownedPreviewUrls.add(previewUrl);
  const next = [...props.modelValue];
  const previous = next[index];
  next[index] = {
    ...previous,
    uid: previous?.uid || createSceneSpotImageUid(`scene-spot-${props.kind}`),
    name: previous?.name || job.name,
    file,
    previewUrl,
    sourceFile: job.mode === 'replace' ? job.sourceFile : previous?.sourceFile,
    sourceUrl: job.mode === 'replace' ? undefined : previous?.sourceUrl,
  };
  updateItems(next);
}

async function confirmCrop() {
  const job = activeCrop.value;
  const cropper = cropperRef.value;
  if (!job || !cropper || cropProcessing.value) {
    return;
  }
  cropProcessing.value = true;
  try {
    const mime = outputMimeFor(job.sourceMime);
    let blob =
      props.kind === 'cover'
        ? await cropper.getCropImage(
            mime,
            0.92,
            'blob',
            preset.value.outputWidth,
            preset.value.outputHeight,
          )
        : await cropper.getCropImage(mime, 0.92, 'blob');
    if (!(blob instanceof Blob) || blob.size === 0) {
      throw new Error(t('page.sceneSpots.index.imageEditor.error.export'));
    }
    if (props.kind === 'slide') {
      blob = await resizeImageBlob(
        blob,
        preset.value.outputWidth,
        preset.value.outputHeight,
        mime,
      );
    }
    const file = new File([blob], getOutputFileName(job, mime), {
      type: mime,
      lastModified: Date.now(),
    });
    const previewUrl = URL.createObjectURL(file);
    saveCropResult(job, file, previewUrl);
    cleanupActiveCrop();
    await nextTick();
    void activateNextCrop();
  } catch {
    message.error(t('page.sceneSpots.index.imageEditor.error.export'));
  } finally {
    cropProcessing.value = false;
  }
}

function skipCrop() {
  if (cropProcessing.value) {
    return;
  }
  cleanupActiveCrop();
  void nextTick().then(() => activateNextCrop());
}

function recrop(item: SceneSpotImageItem) {
  if (props.disabled) {
    return;
  }
  const sourceFile = item.sourceFile;
  const sourceUrl = sourceFile ? undefined : item.sourceUrl;
  if (!sourceFile && !sourceUrl) {
    return;
  }
  cropJobs.value.push({
    uid: createSceneSpotImageUid('crop'),
    name: item.name,
    sourceFile,
    sourceUrl,
    mode: 'recrop',
    targetUid: item.uid,
    batchIndex: 1,
    batchSize: 1,
  });
  void activateNextCrop();
}

function removeItem(uid: string) {
  if (props.disabled) {
    return;
  }
  updateItems(props.modelValue.filter((item) => item.uid !== uid));
}

watch(
  () => props.modelValue,
  (items) => revokePreviewUrls(items),
);

onBeforeUnmount(() => {
  cropJobs.value = [];
  cleanupActiveCrop();
  for (const url of ownedPreviewUrls) {
    URL.revokeObjectURL(url);
  }
  ownedPreviewUrls.clear();
});
</script>

<template>
  <div class="spot-image-editor">
    <input
      ref="fileInputRef"
      accept="image/jpeg,image/png,image/webp,image/gif,image/bmp"
      class="spot-image-input"
      :disabled="disabled"
      hidden
      :multiple="kind === 'slide' && !replacementUid"
      style="display: none"
      type="file"
      @change="onFileChange"
    />

    <div class="spot-image-grid">
      <div
        v-for="item in modelValue"
        :key="item.uid"
        class="spot-image-card"
        :class="{ 'spot-image-card-wide': kind === 'slide' }"
      >
        <AntImage
          :alt="item.name"
          class="spot-image-preview"
          :src="getDisplayUrl(item)"
        />
        <Tag v-if="item.file" class="spot-image-pending" color="blue">
          {{ t('page.sceneSpots.index.imageEditor.pending') }}
        </Tag>
        <div class="spot-image-actions">
          <Tooltip :title="t('page.sceneSpots.index.imageEditor.actions.crop')">
            <Button
              :aria-label="t('page.sceneSpots.index.imageEditor.actions.crop')"
              :disabled="disabled"
              shape="circle"
              size="small"
              @click="recrop(item)"
            >
              <EditOutlined />
            </Button>
          </Tooltip>
          <Tooltip
            :title="t('page.sceneSpots.index.imageEditor.actions.replace')"
          >
            <Button
              :aria-label="
                t('page.sceneSpots.index.imageEditor.actions.replace')
              "
              :disabled="disabled"
              shape="circle"
              size="small"
              @click="chooseFiles(item.uid)"
            >
              <SwapOutlined />
            </Button>
          </Tooltip>
          <Tooltip
            :title="t('page.sceneSpots.index.imageEditor.actions.remove')"
          >
            <Button
              :aria-label="
                t('page.sceneSpots.index.imageEditor.actions.remove')
              "
              danger
              :disabled="disabled"
              shape="circle"
              size="small"
              @click="removeItem(item.uid)"
            >
              <DeleteOutlined />
            </Button>
          </Tooltip>
        </div>
      </div>

      <button
        v-if="kind === 'cover' ? modelValue.length === 0 : canAdd"
        class="spot-image-add"
        :class="{ 'spot-image-add-wide': kind === 'slide' }"
        :disabled="disabled || !canAdd"
        type="button"
        @click="chooseFiles()"
      >
        <PlusOutlined />
        <span>
          {{
            kind === 'cover'
              ? t('page.sceneSpots.index.imageEditor.upload.cover')
              : t('page.sceneSpots.index.imageEditor.upload.slide')
          }}
        </span>
      </button>
    </div>

    <Modal
      :cancel-text="t('page.sceneSpots.index.imageEditor.crop.skip')"
      centered
      :closable="false"
      :confirm-loading="cropProcessing"
      destroy-on-close
      :keyboard="false"
      :mask-closable="false"
      :ok-text="t('page.sceneSpots.index.imageEditor.crop.confirm')"
      :open="Boolean(activeCrop)"
      :title="cropTitle"
      :width="620"
      @cancel="skipCrop"
      @ok="confirmCrop"
    >
      <div v-if="activeCrop" class="spot-crop">
        <div class="spot-crop-meta">
          <span>{{ activeCrop.name }}</span>
          <Space :size="8">
            <Tag v-if="cropProgress">{{ cropProgress }}</Tag>
            <Tag color="blue">{{ preset.ratioLabel }}</Tag>
          </Space>
        </div>
        <div class="spot-crop-workspace">
          <VCropper
            :key="activeCrop.uid"
            ref="cropperRef"
            :aspect-ratio="preset.aspectRatio"
            :height="400"
            :img="activeCrop.displayUrl"
            :pixel-ratio="1"
            :width="520"
          />
        </div>
        <div class="spot-crop-help">
          {{
            kind === 'cover'
              ? t('page.sceneSpots.index.imageEditor.crop.coverHelp', {
                  width: preset.width,
                  height: preset.height,
                })
              : t('page.sceneSpots.index.imageEditor.crop.slideHelp', {
                  width: preset.outputWidth,
                  height: preset.outputHeight,
                })
          }}
        </div>
      </div>
    </Modal>
  </div>
</template>

<style scoped>
.spot-image-editor {
  width: 100%;
}

.spot-image-input {
  display: none;
}

.spot-image-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.spot-image-card,
.spot-image-add {
  position: relative;
  width: 116px;
  height: 116px;
  overflow: hidden;
  border: 1px solid #d9d9d9;
  border-radius: 8px;
}

.spot-image-card-wide,
.spot-image-add-wide {
  width: 176px;
  height: 100px;
}

.spot-image-card {
  background: #f5f5f5;
}

.spot-image-preview {
  width: 100%;
  height: 100%;
}

.spot-image-preview :deep(.ant-image-img) {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.spot-image-actions {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  justify-content: center;
  gap: 6px;
  padding: 22px 4px 6px;
  background: linear-gradient(transparent, rgb(0 0 0 / 62%));
}

.spot-image-pending {
  position: absolute;
  top: 4px;
  left: 4px;
  margin: 0;
}

.spot-image-add {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: center;
  justify-content: center;
  color: #6b7280;
  cursor: pointer;
  background: #fafafa;
}

.spot-image-add:hover:not(:disabled) {
  color: #1677ff;
  border-color: #1677ff;
}

.spot-image-add:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.spot-crop-meta {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
  color: rgb(0 0 0 / 72%);
}

.spot-crop-workspace {
  display: flex;
  justify-content: center;
  max-width: 100%;
  overflow: auto;
  background: #f5f5f5;
  border-radius: 8px;
}

.spot-crop-help {
  margin-top: 10px;
  color: #6b7280;
  font-size: 12px;
  line-height: 1.6;
}
</style>
