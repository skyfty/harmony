import * as THREE from 'three';
// import { createKtx2Loader, createKtx2SupportRenderer, disposeKtx2SupportRenderer, FAST_KTX2_TRANSCODER_PATH } from './ktx2Loader';
// import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
// import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { createPagedRadSplat } from './sparkRuntimeFacade'

export type LoaderProgressPayload = {
  loaded: number;
  total: number;
  filename: string;
};

export type LoaderLoadedPayload = THREE.Object3D | THREE.Group | THREE.Mesh | THREE.Points | null;
export type LoaderErrorPayload = Error;

type LoaderEventMap = {
  loaded: LoaderLoadedPayload;
  progress: LoaderProgressPayload;
  error: LoaderErrorPayload;
};

type LoaderEventHandler<K extends keyof LoaderEventMap> = (payload: LoaderEventMap[K]) => void;

type ListenerMap = Partial<Record<keyof LoaderEventMap, Set<LoaderEventHandler<any>>>>;

type WebkitFileSystemEntry = {
  isFile: boolean;
  isDirectory: boolean;
  fullPath: string;
  createReader: () => WebkitFileSystemDirectoryReader;
  file: (successCallback: (file: File) => void, errorCallback?: (error: DOMException) => void) => void;
};

type WebkitFileSystemDirectoryReader = {
  readEntries: (successCallback: (entries: WebkitFileSystemEntry[]) => void, errorCallback?: (error: DOMException) => void) => void;
};

type DataTransferItemWithEntry = DataTransferItem & {
  webkitGetAsEntry?: () => WebkitFileSystemEntry | null;
};

type FilesMap = Record<string, File>;

const SUPPORTED_MODEL_EXTENSIONS = new Set(['glb', 'fbx', 'rad']);

/**
 * Extension of a file name or URL, lower-cased and query/hash stripped.
 * Returns null when there is no extension at all.
 */
function resolveFileExtension(filename: string): string | null {
  const raw = typeof filename === 'string' ? filename.trim() : '';
  if (!raw) {
    return null;
  }
  const withoutQuery = raw.split(/[?#]/)[0] ?? raw;
  const match = /\.([A-Za-z0-9]+)$/.exec(withoutQuery);
  return match ? (match[1] ?? '').toLowerCase() || null : null;
}

function toError(error: unknown, fallbackMessage: string): Error {
  if (error instanceof Error) {
    return error;
  }
  if (typeof error === 'string' && error.trim()) {
    return new Error(error.trim());
  }
  return new Error(fallbackMessage);
}

function disposeLoaderResources(loader: any): void {
  loader?.dracoLoader?.dispose?.();
  loader?.ktx2Loader?.dispose?.();
}

export default class Loader {
  public texturePath = '';

  private listeners: ListenerMap = {};

  constructor() {
  }

  public createFilesMap(files: File[]): FilesMap{
    const map: FilesMap = {};

    for (const file of files) {
      map[file.name] = file;
    }

    return map;
  }

  public getFilesFromItemList(items: DataTransferItemList, onDone: (files: File[]) => void) {
    let itemsCount = 0;
    let itemsTotal = 0;
    const files: File[] = [];

    function onEntryHandled(): void {
      itemsCount += 1;
      if (itemsCount === itemsTotal) {
        onDone(files);
      }
    }

    function handleEntry(entry: WebkitFileSystemEntry): void {
      if (entry.isDirectory) {
        const reader = entry.createReader();
        reader.readEntries((entries: WebkitFileSystemEntry[]) => {
          for (const child of entries) {
            handleEntry(child);
          }
          onEntryHandled();
        });
      } else if (entry.isFile) {
        entry.file((file: File) => {
          files.push(file);
          onEntryHandled();
        });
      }
      itemsTotal += 1;
    }

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i] as DataTransferItemWithEntry | undefined;
      if (!item || item.kind !== 'file') continue;
      const entry = item.webkitGetAsEntry?.() as unknown as WebkitFileSystemEntry | null | undefined;
      if (entry) {
        handleEntry(entry);
      }
    }
  }

  public loadFiles(files: File[]) {
    if (files.length === 0) {
      return;
    }
    for (const file of files) {
      this.loadFile(file);
    }
  }

  public loadFile(file: File) {
    const filename = file.name;
    const ext = resolveFileExtension(filename);
    if (!ext || !SUPPORTED_MODEL_EXTENSIONS.has(ext)) {
      this.emit('error', new Error(ext ? `不支持的文件格式 (${ext})` : `无法识别资源文件扩展名 (${filename})`));
      return;
    }

    const reader = new FileReader();
    reader.addEventListener('progress', (event: ProgressEvent<FileReader>) => {
      this.emit('progress', { loaded: event.loaded, total: event.total, filename });
    });
    reader.addEventListener('error', () => {
      this.emit('error', toError(reader.error, `读取资源文件失败 (${filename})`));
    });
    reader.addEventListener('abort', () => {
      this.emit('error', new Error(`读取资源文件被取消 (${filename})`));
    });
    reader.addEventListener('load', (event: ProgressEvent<FileReader>) => {
      const contents = event.target?.result as ArrayBuffer;
      if (!contents) {
        this.emit('error', new Error(`资源文件内容为空 (${filename})`));
        return;
      }
      this.parseBuffer(contents, filename, ext);
    });
    reader.readAsArrayBuffer(file);
  }

  /**
   * Parse a model from bytes that are already held in memory.
   *
   * The asset cache retains the exact ArrayBuffer its downloader produced, so
   * handing the parser those bytes directly avoids wrapping them in a File and
   * copying them back out through FileReader — an extra full-buffer copy that
   * mini-program runtimes pay for on the render main thread.
   */
  public loadBuffer(contents: ArrayBuffer, filename: string): void {
    const ext = resolveFileExtension(filename);
    if (!ext || !SUPPORTED_MODEL_EXTENSIONS.has(ext)) {
      this.emit('error', new Error(ext ? `不支持的文件格式 (${ext})` : `无法识别资源文件扩展名 (${filename})`));
      return;
    }
    if (!contents || contents.byteLength === 0) {
      this.emit('error', new Error(`资源文件内容为空 (${filename})`));
      return;
    }
    this.parseBuffer(contents, filename, ext);
  }

  private parseBuffer(contents: ArrayBuffer, filename: string, ext: string): void {
    switch (ext) {
      case 'glb': {
        // Kept as a floating async task so both the File and the in-memory-buffer
        // entry points share one code path.
        void (async () => {
          let loader: any = null;
          try {
            loader = await this.createGLTFLoader();
            loader.parse(
              contents,
              '',
              (result: any) => {
                try {
                  const scene = result?.scene;
                  const animations = Array.isArray(result?.animations) ? result.animations : [];
                  if (!scene && !animations.length) {
                    this.emit('error', new Error(`模型场景对象为空 (${filename})`));
                    return;
                  }
                  // 纯动画 GLB 可能没有 scene（只有骨骼动画片段），此时用一个占位 Group 承载动画。
                  const host = scene ?? new THREE.Group();
                  host.name = filename;
                  if (animations.length) {
                    (host as unknown as { animations?: THREE.AnimationClip[] }).animations = animations;
                    host.userData = host.userData ?? {};
                    host.userData.__animations = animations.map((clip: THREE.AnimationClip) => clip.name);
                  }
                  this.emit('loaded', host);
                } catch (error) {
                  this.emit('error', toError(error, `模型结果处理失败 (${filename})`));
                } finally {
                  disposeLoaderResources(loader);
                }
              },
              (error: unknown) => {
                try {
                  this.emit('error', toError(error, `模型解析失败 (${filename})`));
                } finally {
                  disposeLoaderResources(loader);
                }
              },
            );
          } catch (error) {
            disposeLoaderResources(loader);
            this.emit('error', toError(error, `模型加载器初始化失败 (${filename})`));
          }
        })();
        break;
      }

      case 'fbx': {
        try {
          const loader = new FBXLoader();
          const scene: THREE.Object3D & { animations?: THREE.AnimationClip[] } = loader.parse(contents, '');
          if (!scene) {
            this.emit('error', new Error(`FBX 场景对象为空 (${filename})`));
            return;
          }
          scene.name = filename;
          const animations = Array.isArray(scene.animations) ? scene.animations : [];
          if (animations.length) {
            scene.userData = scene.userData ?? {};
            scene.userData.__animations = animations.map((clip: THREE.AnimationClip) => clip.name);
          }
          this.emit('loaded', scene);
        } catch (error) {
          this.emit('error', toError(error, `FBX 解析失败 (${filename})`));
        }
        break;
      }

      case 'rad': {
        void (async () => {
          try {
            const splat = await createPagedRadSplat(contents, filename);
            this.emit('loaded', splat);
          } catch (error) {
            this.emit('error', toError(error, `RAD 文件解析失败 (${filename})`));
          }
        })();
        break;
      }

      default:
        this.emit('error', new Error(`不支持的文件格式 (${ext})`));
        break;
    }
  }
  public addEventListener<K extends keyof LoaderEventMap>(event: K, handler: LoaderEventHandler<K>): void {
    const listeners = (this.listeners[event] ??= new Set()) as Set<LoaderEventHandler<K>>;
    listeners.add(handler);
  }

  public removeEventListener<K extends keyof LoaderEventMap>(event: K, handler: LoaderEventHandler<K>): void {
    const listeners = this.listeners[event] as Set<LoaderEventHandler<K>> | undefined;
    listeners?.delete(handler);
  }

  private emit<K extends keyof LoaderEventMap>(event: K, payload: LoaderEventMap[K]): void {
    const listeners = this.listeners[event] as Set<LoaderEventHandler<K>> | undefined;
    listeners?.forEach((listener) => {
      listener(payload);
    });
  }

  private createGLTFLoader = async (manager?: THREE.LoadingManager): Promise<any> => {
    return await createGltfLoader({ manager });
  };
}

export interface GltfParseOptions {
  manager?: THREE.LoadingManager;
  dracoDecoderPath?: string;
  ktx2TranscoderPath?: string;
  enableKtx2?: boolean;
  ktx2Renderer?: THREE.WebGLRenderer | null;
}

export interface ParsedGltfResult {
  scene: THREE.Object3D | null;
  animations: THREE.AnimationClip[];
}

// const DEFAULT_DRACO_DECODER_PATH = '../examples/jsm/libs/draco/gltf/';
export async function createGltfLoader(options: GltfParseOptions = {}): Promise<any> {
  const loader = new GLTFLoader(options.manager);
  loader.setMeshoptDecoder(MeshoptDecoder);

  // const dracoLoader = new DRACOLoader();
  // dracoLoader.setDecoderPath(options.dracoDecoderPath ?? DEFAULT_DRACO_DECODER_PATH);
  // loader.setDRACOLoader(dracoLoader);

  // const renderer = options.ktx2Renderer ?? createKtx2SupportRenderer();
  // const ktx2Loader = await createKtx2Loader(renderer, {
  //   manager: options.manager,
  //   transcoderPath: options.ktx2TranscoderPath ?? FAST_KTX2_TRANSCODER_PATH,
  // });
  // loader.setKTX2Loader(ktx2Loader as KTX2Loader);
  // if (!options.ktx2Renderer) {
  //   disposeKtx2SupportRenderer(renderer);
  // }
  return loader;
}

export async function createFbxLoader(options: GltfParseOptions = {}): Promise<any> {
  return new FBXLoader(options.manager);
}
