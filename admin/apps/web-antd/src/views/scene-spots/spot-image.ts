export type SceneSpotImageKind = 'cover' | 'slide';

export interface SceneSpotImagePreset {
  aspectRatio: string;
  height: number;
  outputHeight: number;
  outputWidth: number;
  ratioLabel: string;
  width: number;
}

export interface SceneSpotImageItem {
  /** 保存到景点数据中的图片地址。新图片在保存前没有该地址。 */
  sourceUrl?: string;
  /** 用户最初选择的文件，用于反复调整裁剪而不损失画质。 */
  sourceFile?: File;
  /** 已完成裁剪、等待保存时上传的文件。 */
  file?: File;
  name: string;
  /** 待上传文件的本地预览地址。 */
  previewUrl?: string;
  uid: string;
}

export const SCENE_SPOT_IMAGE_PRESETS: Record<
  SceneSpotImageKind,
  SceneSpotImagePreset
> = {
  cover: {
    aspectRatio: '1:1',
    width: 256,
    height: 256,
    outputWidth: 256,
    outputHeight: 256,
    ratioLabel: '1:1',
  },
  slide: {
    aspectRatio: '16:9',
    width: 750,
    height: 422,
    outputWidth: 750,
    outputHeight: 422,
    ratioLabel: '16:9',
  },
};

export function createSceneSpotImageUid(prefix: string): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
