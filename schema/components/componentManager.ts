import type { Object3D } from 'three'
import type {
  SceneNode,
  ComponentInspectorSection,
  NodeComponentType,
  SceneNodeComponentState,
  SceneNodeComponentMap,
} from '../core'
import type {
  HarmonyAgentComponentProfile,
  HarmonyAgentDomain,
  HarmonyAgentEditMode,
} from '../editorAgentProtocol'

import { stableSerialize } from '../stableSerialize'
import { createCooperativeTask, type CooperativeTaskOptions } from '../cooperativeTask'

import { Component, type ComponentFrameState, type ComponentRuntimeContext } from './Component'

export interface ComponentDefinition<TProps = Record<string, unknown>> {
  type: NodeComponentType
  label: string
  icon?: string
  description?: string
  category?: string
  order?: number
  inspector?: ComponentInspectorSection<TProps>[]

  /**
   * If true, the component instance is fully destroyed and recreated when props change.
   * Useful for components that spawn runtime children and need a clean teardown.
   */
  recreateOnPropsChange?: boolean

  canAttach(node: SceneNode): boolean
  createDefaultProps(node: SceneNode): TProps
  createInstance(context: ComponentRuntimeContext<TProps>): Component<TProps>
}

const AGENT_DOMAIN_BY_COMPONENT_TYPE: Record<string, HarmonyAgentDomain> = {
  animation: 'actor',
  autoTour: 'guideRoute',
  behavior: 'behavior',
  billboard: 'builder',
  boundaryWall: 'builder',
  cameraZone: 'builder',
  characterController: 'actor',
  cityGenerator: 'builder',
  colliderMesh: 'actor',
  displayBoard: 'builder',
  floor: 'builder',
  guideboard: 'builder',
  guideRoute: 'guideRoute',
  landscapeExclusionZone: 'terrain',
  landform: 'builder',
  lod: 'actor',
  modelCollision: 'actor',
  particleSystem: 'builder',
  planningImages: 'builder',
  proceduralCity: 'builder',
  proceduralLandscape: 'terrain',
  rigidbody: 'actor',
  road: 'builder',
  signboard: 'builder',
  skin: 'actor',
  steer: 'actor',
  terrainFlattening: 'terrain',
  vehicle: 'actor',
  viewPoint: 'builder',
  wall: 'builder',
  warpGate: 'builder',
  water: 'builder',
  houseRig: 'houseRig',
}

const AGENT_TOOL_BY_DOMAIN: Record<HarmonyAgentDomain, string> = {
  actor: 'harmony_actor_edit',
  behavior: 'harmony_behavior_edit',
  builder: 'harmony_builder_edit',
  guideRoute: 'harmony_guide_route_edit',
  terrain: 'harmony_terrain_edit',
  houseRig: 'harmony_house_rig_edit',
}

const AGENT_ACTIONS_BY_DOMAIN: Record<HarmonyAgentDomain, string[]> = {
  actor: ['add_character', 'add_vehicle', 'patch', 'patch_component', 'fit_region_collider'],
  behavior: ['replace', 'patch_component'],
  builder: [
    'create',
    'apply_preset',
    'update_floor_geometry',
    'fit_flat_footprint',
    'align_flat_footprint',
    'preview_particle',
    'patch_component',
  ],
  guideRoute: [
    'create',
    'update_waypoints',
    'move_stop',
    'remove_stop',
    'move_anchor',
    'remove_anchor',
    'add_branch',
    'patch_component',
  ],
  terrain: [
    'runtime_stats',
    'analyze_transition',
    'fit_transition',
    'raise_region',
    'lower_region',
    'reset_region',
    'compile',
    'regenerate_road',
    'patch_component',
  ],
  houseRig: [
    'inspect',
    'validate',
    'set_script',
    'set_dimensions',
    'set_material',
    'set_texture_mapping',
    'reset',
    'patch_component',
  ],
}

const DOMAIN_PROTECTED_FIELDS: Record<HarmonyAgentDomain, string[]> = {
  actor: [
    'animationBindings',
    'collider',
    'colliders',
    'colliderType',
    'convexDecompositionConfig',
    'convexDecompositionLevel',
    'targetNodeId',
    'wheelDetails',
    'wheels',
  ],
  behavior: ['behaviors'],
  builder: [
    'anchors',
    'cornerModels',
    'dynamicMesh',
    'faces',
    'legs',
    'paths',
    'points',
    'segments',
    'stops',
    'transitions',
    'vertices',
  ],
  guideRoute: ['anchors', 'legs', 'stops', 'transitions'],
  terrain: ['dynamicMesh', 'heightSamples', 'manualHeightMap', 'regions'],
  houseRig: ['scriptId', 'scriptVersion', 'assetId', 'topologyHash', 'dimensions', 'parts'],
}

function isSimpleInspectorField(field: ComponentInspectorSection['fields'][number]): boolean {
  return field.kind === 'number'
    || field.kind === 'boolean'
    || field.kind === 'text'
    || field.kind === 'select'
}

type AnyComponentDefinition = ComponentDefinition<any>

type AnySceneNodeComponentState = SceneNodeComponentState<any>

type ComponentInstanceWrapper = {
  definition: AnyComponentDefinition
  state: AnySceneNodeComponentState
  propsSignature: string
  context: ComponentContextImpl<any>
  instance: Component<any>
}

type NodeComponentBundle = {
  runtimeObject: Object3D | null
  instances: Map<string, ComponentInstanceWrapper>
}

export const COMPONENT_ARTIFACT_KEY = '__harmonyComponentArtifact'
export const COMPONENT_ARTIFACT_NODE_ID_KEY = '__harmonyComponentArtifactNodeId'
export const COMPONENT_ARTIFACT_COMPONENT_ID_KEY = '__harmonyComponentArtifactComponentId'

class ComponentContextImpl<TProps> implements ComponentRuntimeContext<TProps> {
  private runtimeObject: Object3D | null
  private node: SceneNode
  private props: Readonly<TProps>
  private enabled: boolean
  private dirty = false
  private frameState: Readonly<ComponentFrameState>
  private readonly nodeIdValue: string
  private readonly componentIdValue: string

  constructor(
    node: SceneNode,
    componentId: string,
    initialProps: TProps,
    isEnabled: boolean,
    frameState: Readonly<ComponentFrameState>,
  ) {
    this.node = node
    this.nodeIdValue = node.id
    this.componentIdValue = componentId
    this.runtimeObject = null
    this.props = initialProps
    this.enabled = isEnabled
    this.frameState = frameState
  }

  get nodeId(): string {
    return this.nodeIdValue
  }

  get componentId(): string {
    return this.componentIdValue
  }

  getNode(): SceneNode | null {
    return this.node
  }

  setNode(node: SceneNode) {
    this.node = node
  }

  getRuntimeObject(): Object3D | null {
    return this.runtimeObject
  }

  setRuntimeObject(object: Object3D | null) {
    if (this.runtimeObject !== object) {
      this.runtimeObject = object
      this.markDirty()
    }
  }

  getProps(): Readonly<TProps> {
    return this.props
  }

  setProps(props: TProps) {
    this.props = props
  }

  isEnabled(): boolean {
    return this.enabled
  }

  getFrameState(): Readonly<ComponentFrameState> {
    return this.frameState
  }

  setEnabled(enabled: boolean) {
    if (this.enabled !== enabled) {
      this.enabled = enabled
      this.markDirty()
    }
  }

  setFrameState(frameState: Readonly<ComponentFrameState>) {
    this.frameState = frameState
  }

  markDirty(): void {
    this.dirty = true
  }

  consumeDirtyFlag(): boolean {
    const current = this.dirty
    this.dirty = false
    return current
  }
}

export class ComponentManager {
  private readonly definitions = new Map<NodeComponentType, AnyComponentDefinition>()
  private readonly nodeBundles = new Map<string, NodeComponentBundle>()
  private readonly frameState: ComponentFrameState = { cameraWorldPosition: null, cameraWorldDirection: null }
  private readonly frameStateCameraWorldPosition = { x: 0, y: 0, z: 0 }
  private readonly frameStateCameraWorldDirection = { x: 0, y: 0, z: 1 }
  private readonly frameStateEnvironment: NonNullable<ComponentFrameState['environment']> = {
    season: 'spring',
    timeOfDay: 'day',
    weather: 'clear',
  }

  registerDefinition<TProps>(definition: ComponentDefinition<TProps>): void {
    this.definitions.set(definition.type, definition as AnyComponentDefinition)
  }

  getDefinition<TProps = Record<string, unknown>>(type: NodeComponentType): ComponentDefinition<TProps> | null {
    return (this.definitions.get(type) as ComponentDefinition<TProps> | undefined) ?? null
  }

  listDefinitions(): ComponentDefinition[] {
    return Array.from(this.definitions.values()).sort((a, b) => {
      const orderA = a.order ?? Number.POSITIVE_INFINITY
      const orderB = b.order ?? Number.POSITIVE_INFINITY
      if (orderA !== orderB) {
        return orderA - orderB
      }
      return a.label.localeCompare(b.label, 'en')
    })
  }

  getAgentProfile(type: NodeComponentType): HarmonyAgentComponentProfile | null {
    const definition = this.getDefinition(type)
    if (!definition) {
      return null
    }
    const domain = AGENT_DOMAIN_BY_COMPONENT_TYPE[type] ?? null
    const safeFields = Array.from(
      new Set(
        (definition.inspector ?? []).flatMap((section) => (
          section.fields
            .filter(isSimpleInspectorField)
            .map((field) => field.key)
        )),
      ),
    )
    const editMode: HarmonyAgentEditMode = domain
      ? 'domain'
      : safeFields.length
        ? 'generic'
        : 'readonly'
    const protectedFields = domain ? DOMAIN_PROTECTED_FIELDS[domain] : []
    const notes = domain
      ? [`Complex ${domain} edits must use ${AGENT_TOOL_BY_DOMAIN[domain]}.`]
      : []

    return {
      type,
      label: definition.label,
      description: definition.description,
      category: definition.category,
      editMode,
      domain,
      tool: domain ? AGENT_TOOL_BY_DOMAIN[domain] : null,
      actions: domain ? AGENT_ACTIONS_BY_DOMAIN[domain] : [],
      safeFields,
      protectedFields,
      inspector: definition.inspector ?? [],
      notes,
    }
  }

  listAgentProfiles(): HarmonyAgentComponentProfile[] {
    return this.listDefinitions()
      .map((definition) => this.getAgentProfile(definition.type))
      .filter((profile): profile is HarmonyAgentComponentProfile => Boolean(profile))
  }

  /** Number of scene nodes that currently own component instances. */
  get size(): number {
    return this.nodeBundles.size
  }

  reset(): void {
    this.nodeBundles.forEach((bundle) => {
      bundle.instances.forEach((wrapper) => {
        try {
          wrapper.instance.onDestroy()
        } catch (error) {
          console.warn('Component onDestroy failed', error)
        }

        this.cleanupTaggedArtifacts(bundle.runtimeObject, wrapper.context.nodeId, wrapper.context.componentId)
      })
    })
    this.nodeBundles.clear()
    this.frameState.cameraWorldPosition = null
    this.frameState.cameraWorldDirection = null
    this.frameState.environment = null
  }

  /**
   * 宿主每帧下发共享帧状态（相机世界坐标 + Slow Roads 环境状态）。
   *
   * `environment` 会被逐字段拷进内部 scratch 对象再挂到共享帧状态上，避免持有
   * 宿主复用的临时对象；缺省时置 null（组件自行回退默认季节）。注意这里必须
   * 与 cameraWorldPosition 一样真正写入 `this.frameState`，否则组件端
   * `getFrameState().environment` 永远为空，季节/时间/天气不会生效。
   */
  setFrameState(frameState: Partial<ComponentFrameState> | null | undefined): void {
    this.frameState.cameraInteractionActive = frameState?.cameraInteractionActive === true
    const nextEnvironment = frameState?.environment
    if (nextEnvironment) {
      this.frameStateEnvironment.season = nextEnvironment.season
      this.frameStateEnvironment.timeOfDay = nextEnvironment.timeOfDay
      this.frameStateEnvironment.weather = nextEnvironment.weather
      this.frameState.environment = this.frameStateEnvironment
    } else {
      this.frameState.environment = null
    }
    const nextCameraWorldPosition = frameState?.cameraWorldPosition ?? null
    if (!nextCameraWorldPosition) {
      this.frameState.cameraWorldPosition = null
      return
    }
    this.frameStateCameraWorldPosition.x = nextCameraWorldPosition.x
    this.frameStateCameraWorldPosition.y = nextCameraWorldPosition.y
    this.frameStateCameraWorldPosition.z = nextCameraWorldPosition.z
    this.frameState.cameraWorldPosition = this.frameStateCameraWorldPosition
    const nextCameraWorldDirection = frameState?.cameraWorldDirection ?? null
    if (!nextCameraWorldDirection) {
      this.frameState.cameraWorldDirection = null
      return
    }
    this.frameStateCameraWorldDirection.x = nextCameraWorldDirection.x
    this.frameStateCameraWorldDirection.y = nextCameraWorldDirection.y
    this.frameStateCameraWorldDirection.z = nextCameraWorldDirection.z
    this.frameState.cameraWorldDirection = this.frameStateCameraWorldDirection
  }

  syncScene(nodes: SceneNode[]): void {
    const visit = (list: SceneNode[]) => {
      list.forEach((node) => {
        this.syncNode(node)
        if (node.children?.length) {
          visit(node.children)
        }
      })
    }
    visit(nodes)
  }

  async syncSceneCooperatively(
    nodes: SceneNode[],
    options: CooperativeTaskOptions = {},
  ): Promise<void> {
    const cooperativeTask = createCooperativeTask(options)
    const visit = async (list: SceneNode[]): Promise<void> => {
      for (const node of list) {
        cooperativeTask.assertActive()
        this.syncNode(node)
        await cooperativeTask.yieldIfNeeded()
        if (node.children?.length) {
          await visit(node.children)
        }
      }
    }
    await visit(nodes)
  }

  syncNode(node: SceneNode): void {
    const bundle = this.ensureBundle(node.id)
    const statesSource: SceneNodeComponentMap | undefined = node.components ?? undefined
    const states = statesSource
      ? (Object.values(statesSource).filter((state): state is AnySceneNodeComponentState => Boolean(state)) ?? [])
      : []

    const activeStateIds = new Set<string>()

    states.forEach((state) => {
      if (!state || typeof state.id !== 'string' || !state.id) {
        return
      }
      if (!state.enabled) {
        this.destroyInstance(node.id, state.id)
        return
      }
      const definition = this.definitions.get(state.type)
      if (!definition) {
        console.warn(`Unknown component type '${state.type}' on node ${node.id}`)
        return
      }
      activeStateIds.add(state.id)
      const existing = bundle.instances.get(state.id) ?? null
      if (!existing) {
        const context = new ComponentContextImpl(node, state.id, state.props, true, this.frameState)
        context.setRuntimeObject(bundle.runtimeObject)
        const instance = definition.createInstance(context)
        const propsSignature = stableSerialize(state.props)
        bundle.instances.set(state.id, {
          definition,
          state,
          propsSignature,
          context,
          instance,
        })
        try {
          instance.onInit()
        } catch (error) {
          console.warn('Component onInit failed', error)
        }
        try {
          instance.onRuntimeAttached(bundle.runtimeObject)
        } catch (error) {
          console.warn('Component onRuntimeAttached failed', error)
        }
        return
      }

      // NOTE: Component state/props may be mutated in-place by the editor.
      // Relying solely on reference changes would miss updates.
      const previousEnabled = existing.context.isEnabled()
      const nextEnabled = Boolean(state.enabled)
      const previousProps = existing.context.getProps()
      const nextProps = state.props
      const nextPropsSignature = stableSerialize(nextProps)

      existing.state = state
      existing.context.setNode(node)
      existing.context.setProps(nextProps)
      existing.context.setEnabled(nextEnabled)

      if (previousEnabled !== nextEnabled) {
        try {
          existing.instance.onEnabledChanged(nextEnabled)
        } catch (error) {
          console.warn('Component onEnabledChanged failed', error)
        }
      }

      if (existing.propsSignature !== nextPropsSignature) {
        // If requested, fully recreate component instance on props change.
        if (existing.definition.recreateOnPropsChange) {
          this.destroyInstance(node.id, state.id)

          const context = new ComponentContextImpl(node, state.id, nextProps, true, this.frameState)
          context.setRuntimeObject(bundle.runtimeObject)
          const instance = existing.definition.createInstance(context)
          bundle.instances.set(state.id, {
            definition: existing.definition,
            state,
            propsSignature: nextPropsSignature,
            context,
            instance,
          })
          try {
            instance.onInit()
          } catch (error) {
            console.warn('Component onInit failed', error)
          }
          try {
            instance.onRuntimeAttached(bundle.runtimeObject)
          } catch (error) {
            console.warn('Component onRuntimeAttached failed', error)
          }
          return
        }

        existing.propsSignature = nextPropsSignature
        try {
          existing.instance.onPropsUpdated(nextProps, previousProps)
        } catch (error) {
          console.warn('Component onPropsUpdated failed', error)
        }
      }
    })

    const bundleInstances = Array.from(bundle.instances.entries())
    bundleInstances.forEach(([componentId]) => {
      if (!activeStateIds.has(componentId)) {
        this.destroyInstance(node.id, componentId)
      }
    })
  }

  attachRuntime(node: SceneNode, runtimeObject: Object3D | null): void {
    const bundle = this.ensureBundle(node.id)
    bundle.runtimeObject = runtimeObject ?? null
    bundle.instances.forEach((wrapper) => {
      wrapper.context.setRuntimeObject(bundle.runtimeObject)
      try {
        wrapper.instance.onRuntimeAttached(bundle.runtimeObject)
      } catch (error) {
        console.warn('Component onRuntimeAttached failed', error)
      }
    })
    this.syncNode(node)
  }

  getRuntimeObject(nodeId: string): Object3D | null {
    return this.nodeBundles.get(nodeId)?.runtimeObject ?? null
  }

  /**
   * Attaches a runtime object only when the host replaced the object instance.
   * Property synchronization uses `syncNode`; reattaching an unchanged object
   * would tear down component runtime resources unnecessarily.
   */
  ensureRuntimeAttached(node: SceneNode, runtimeObject: Object3D | null): void {
    const bundle = this.nodeBundles.get(node.id)
    if (bundle && bundle.runtimeObject === (runtimeObject ?? null)) {
      this.syncNode(node)
      return
    }
    this.attachRuntime(node, runtimeObject)
  }

  detachRuntime(nodeId: string): void {
    const bundle = this.nodeBundles.get(nodeId)
    if (!bundle) {
      return
    }
    bundle.runtimeObject = null
    bundle.instances.forEach((wrapper) => {
      wrapper.context.setRuntimeObject(null)
      try {
        wrapper.instance.onRuntimeAttached(null)
      } catch (error) {
        console.warn('Component onRuntimeAttached failed', error)
      }
    })
  }

  removeNode(nodeId: string): void {
    const bundle = this.nodeBundles.get(nodeId)
    if (!bundle) {
      return
    }
    bundle.instances.forEach((wrapper) => {
      try {
        wrapper.instance.onDestroy()
      } catch (error) {
        console.warn('Component onDestroy failed', error)
      }

      this.cleanupTaggedArtifacts(bundle.runtimeObject, wrapper.context.nodeId, wrapper.context.componentId)
    })
    this.nodeBundles.delete(nodeId)
  }

  /**
   * Advances every enabled component instance. An optional `types` filter lets
   * a host runtime (for example the editor viewport) drive only a subset of
   * component types without changing the behaviour of the others.
   */
  update(deltaTime: number, options: { types?: ReadonlySet<string> } = {}): void {
    if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
      return
    }
    const typeFilter = options.types
    this.nodeBundles.forEach((bundle) => {
      bundle.instances.forEach((wrapper) => {
        if (!wrapper.state.enabled) {
          return
        }
        if (typeFilter && !typeFilter.has(wrapper.definition.type)) {
          return
        }
        try {
          wrapper.instance.onUpdate(deltaTime)
        } catch (error) {
          console.warn('Component onUpdate failed', error)
        }
      })
    })
  }

  private ensureBundle(nodeId: string): NodeComponentBundle {
    let bundle = this.nodeBundles.get(nodeId)
    if (!bundle) {
      bundle = {
        runtimeObject: null,
        instances: new Map(),
      }
      this.nodeBundles.set(nodeId, bundle)
    }
    return bundle
  }

  private destroyInstance(nodeId: string, componentId: string): void {
    const bundle = this.nodeBundles.get(nodeId)
    if (!bundle) {
      return
    }
    const wrapper = bundle.instances.get(componentId)
    if (!wrapper) {
      return
    }
    bundle.instances.delete(componentId)
    try {
      wrapper.instance.onDestroy()
    } catch (error) {
      console.warn('Component onDestroy failed', error)
    }

    this.cleanupTaggedArtifacts(bundle.runtimeObject, nodeId, componentId)
  }

  private cleanupTaggedArtifacts(runtimeObject: Object3D | null, nodeId: string, componentId: string): void {
    if (!runtimeObject) {
      return
    }

    const toRemove: Object3D[] = []
    runtimeObject.traverse((object) => {
      const userData = (object as any).userData as Record<string, unknown> | undefined
      if (!userData) {
        return
      }
      if (userData[COMPONENT_ARTIFACT_KEY] !== true) {
        return
      }
      if (userData[COMPONENT_ARTIFACT_NODE_ID_KEY] !== nodeId) {
        return
      }
      if (userData[COMPONENT_ARTIFACT_COMPONENT_ID_KEY] !== componentId) {
        return
      }
      toRemove.push(object)
    })

    toRemove.forEach((object) => {
      object.parent?.remove(object)
    })
  }
}

export const componentManager = new ComponentManager()
