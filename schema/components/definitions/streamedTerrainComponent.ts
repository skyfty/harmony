import type { Object3D } from 'three'
import type { SceneNode, SceneNodeComponentState } from '../../core'
import {
  clampStreamedTerrainComponentProps,
  createDefaultStreamedTerrainComponentProps,
  type StreamedTerrainComponentProps,
} from '../../streamedTerrain/config'
import {
  createStreamedTerrainRuntime,
  registerStreamedTerrainController,
} from '../../streamedTerrain/runtime'
import { Component, type ComponentRuntimeContext } from '../Component'
import { componentManager, type ComponentDefinition } from '../componentManager'

export const STREAMED_TERRAIN_COMPONENT_TYPE = 'streamedTerrain'

class StreamedTerrainComponent extends Component<StreamedTerrainComponentProps> {
  private readonly runtime: ReturnType<typeof createStreamedTerrainRuntime>
  private unregisterController: (() => void) | null = null

  constructor(context: ComponentRuntimeContext<StreamedTerrainComponentProps>) {
    super(context)
    this.runtime = createStreamedTerrainRuntime({
      nodeId: context.nodeId,
      props: clampStreamedTerrainComponentProps(context.getProps()),
      getFrameState: () => context.getFrameState(),
    })
    this.runtime.setProps(clampStreamedTerrainComponentProps(context.getProps()))
  }

  onRuntimeAttached(object: Object3D | null): void {
    this.runtime.attach(object)
    this.unregisterController?.()
    this.unregisterController = object
      ? registerStreamedTerrainController(this.context.nodeId, this.runtime)
      : null
  }

  onPropsUpdated(next: Readonly<StreamedTerrainComponentProps>): void {
    this.runtime.setProps(clampStreamedTerrainComponentProps(next))
  }

  onEnabledChanged(enabled: boolean): void {
    this.runtime.setProps({
      ...clampStreamedTerrainComponentProps(this.context.getProps()),
      enableRender: enabled,
    })
  }

  onUpdate(deltaTime: number): void {
    this.runtime.update(deltaTime)
  }

  onDestroy(): void {
    this.unregisterController?.()
    this.unregisterController = null
    this.runtime.dispose()
  }
}

export const streamedTerrainComponentDefinition: ComponentDefinition<StreamedTerrainComponentProps> = {
  type: STREAMED_TERRAIN_COMPONENT_TYPE,
  label: 'Streamed Terrain',
  icon: 'mdi-terrain',
  order: 92,
  description: '按需加载并查询 Harmony 流式地形资产。',
  inspector: [
    {
      id: 'asset',
      label: '地形资产',
      fields: [
        { kind: 'text', key: 'assetId', label: '资产 ID', placeholder: 'terrain-asset-id' },
        { kind: 'text', key: 'descriptorUrl', label: '配置地址', placeholder: 'https://…/current.hterrain' },
      ],
    },
    {
      id: 'streaming',
      label: '流式加载',
      fields: [
        {
          kind: 'select',
          key: 'maxQuality',
          label: '最高质量',
          options: [
            { label: '低', value: 'low' },
            { label: '中', value: 'medium' },
            { label: '高', value: 'high' },
            { label: '超高', value: 'ultra' },
            { label: '不限制', value: 'unlimited' },
          ],
        },
        { kind: 'number', key: 'maxDepth', label: '最大层级（空为自动）', min: 0, max: 30, step: 1, precision: 0 },
        { kind: 'number', key: 'priority', label: '加载优先级', min: -100, max: 100, step: 1, precision: 0 },
        { kind: 'number', key: 'verticalOffset', label: '垂直偏移', step: 0.1, precision: 3, unit: 'm' },
        { kind: 'boolean', key: 'enableRender', label: '显示地形' },
        { kind: 'boolean', key: 'enableQueries', label: '启用高度查询' },
        { kind: 'boolean', key: 'enableCollision', label: '启用地形碰撞' },
      ],
    },
  ],
  canAttach(node: SceneNode) {
    return node.nodeType === 'Group' || node.nodeType === 'Mesh'
  },
  createDefaultProps(node) {
    return {
      ...createDefaultStreamedTerrainComponentProps(),
      assetId: typeof node.sourceAssetId === 'string' ? node.sourceAssetId : '',
    }
  },
  createInstance(context) {
    return new StreamedTerrainComponent(context)
  },
}

componentManager.registerDefinition(streamedTerrainComponentDefinition)

export function createStreamedTerrainComponentState(
  node: SceneNode,
  overrides: Partial<StreamedTerrainComponentProps> = {},
  options: { id?: string; enabled?: boolean } = {},
): SceneNodeComponentState<StreamedTerrainComponentProps> {
  const defaults = streamedTerrainComponentDefinition.createDefaultProps(node)
  return {
    id: options.id ?? '',
    type: STREAMED_TERRAIN_COMPONENT_TYPE,
    enabled: options.enabled !== false,
    props: clampStreamedTerrainComponentProps({
      ...defaults,
      ...overrides,
    }),
  }
}
