import * as THREE from 'three'
import type { ProceduralLandscapeComponentProps } from '../proceduralLandscape/config'
import {
  applyProceduralLandscapeSurfaceInjection,
  createProceduralLandscapeSurfaceUniforms,
  type ProceduralLandscapeSurfaceUniforms,
} from '../proceduralLandscape/surfaceMaterial'
import type {
  TerrainMaterialMode,
  TerrainStreamingController,
} from './controller'
import { subscribeStreamedTerrainController } from './runtime'
import type { TerrainDescriptorV1 } from './protocol'
import { pointInsideTerrainRegion } from './protocol'

/**
 * Adapter used when proceduralLandscape is attached to a Streamed Terrain
 * node. It never constructs a second terrain mesh: every visible terrain block
 * keeps using the streaming runtime's geometry, queries and cache.
 */
export class StreamedProceduralLandscapeAdapter {
  private readonly nodeId: string
  private props: ProceduralLandscapeComponentProps
  private enabled: boolean
  private controller: TerrainStreamingController | null = null
  private unsubscribeController: (() => void) | null = null
  private readonly uniforms: ProceduralLandscapeSurfaceUniforms

  constructor(options: {
    nodeId: string
    props: ProceduralLandscapeComponentProps
    enabled?: boolean
  }) {
    this.nodeId = options.nodeId
    this.props = options.props
    this.enabled = options.enabled !== false
    this.uniforms = createProceduralLandscapeSurfaceUniforms()
    this.applyPropsToUniforms()
    this.bindController()
  }

  setProps(props: ProceduralLandscapeComponentProps): void {
    this.props = props
    this.applyPropsToUniforms()
    this.attachMaterialFactory()
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    this.attachMaterialFactory()
  }

  dispose(): void {
    this.controller?.setMaterialFactory(null)
    this.controller?.setTileProceduralFactory(null)
    this.controller?.setProceduralOverlay('procedural-landscape-road', null)
    this.controller?.setGeneratedCollisionSurface('procedural-landscape-road', null)
    this.unsubscribeController?.()
    this.unsubscribeController = null
    this.controller = null
  }

  private bindController(): void {
    this.unsubscribeController?.()
    this.unsubscribeController = subscribeStreamedTerrainController(this.nodeId, (controller) => {
      if (this.controller === controller) {
        return
      }
      this.controller?.setMaterialFactory(null)
      this.controller = controller
      this.attachMaterialFactory()
    })
  }

  private attachMaterialFactory(): void {
    if (!this.controller) {
      return
    }
    if (!this.enabled) {
      this.controller.setMaterialFactory(null)
      this.controller.setMaterialMode('base')
      this.controller.setTileProceduralFactory(null)
      this.controller.setProceduralOverlay('procedural-landscape-road', null)
      this.controller.setGeneratedCollisionSurface('procedural-landscape-road', null)
      return
    }
    this.controller.setMaterialMode(resolveTerrainMaterialMode(this.props))
    this.controller.setMaterialFactory((mesh, mode) => this.createMaterial(mesh, mode))
    this.controller.setTileProceduralFactory((mesh) => this.createTileScenery(mesh))
    this.installRoadOverlay(this.controller)
  }

  private createMaterial(mesh: THREE.Mesh, mode: TerrainMaterialMode): THREE.Material {
    const material = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      map: mode === 'replace' ? null : getMeshMap(mesh),
      side: THREE.FrontSide,
    })
    mesh.material = material
    applyProceduralLandscapeSurfaceInjection([mesh], this.uniforms)
    const patched = mesh.material
    material.dispose()
    return Array.isArray(patched) ? patched[0] : patched
  }

  private applyPropsToUniforms(): void {
    const surface = this.props.surface
    const descriptor = this.controller?.descriptor
    this.uniforms.uPlSurfaceStrength.value = surface.enabled ? 1 : 0
    this.uniforms.uPlBaseMapBlend.value = surface.baseMapMode === 'aerial'
      ? 1
      : surface.baseMapMode === 'blend'
        ? THREE.MathUtils.clamp(surface.baseMapBlend, 0, 1)
        : 0
    this.uniforms.uPlGrassTint.value.set(surface.grassTint)
    this.uniforms.uPlForestTint.value.set(surface.forestTint)
    this.uniforms.uPlRoadTint.value.set(surface.roadTint)
    this.uniforms.uPlGravelTint.value.set(surface.gravelTint)
    this.uniforms.uPlRockSlope.value = surface.rockSlopeThreshold
    this.uniforms.uPlShowTextures.value = surface.baseMapMode === 'replace' ? 0 : 1
    this.uniforms.uPlShowCanopy.value = this.props.forest.enabled ? 1 : 0
    this.applyTerrainExtents(descriptor ?? null)
  }

  private applyTerrainExtents(descriptor: TerrainDescriptorV1 | null): void {
    if (!descriptor) {
      return
    }
    const { min, max } = descriptor.bounds
    this.uniforms.uPlTerrainMin.value.set(min[0], min[2])
    this.uniforms.uPlTerrainSize.value.set(
      Math.max(1, max[0] - min[0]),
      Math.max(1, max[2] - min[2]),
    )
    this.uniforms.uPlHeightMin.value = min[1]
    const heightRange = Math.max(0.01, max[1] - min[1])
    this.uniforms.uPlHeightRange.value = heightRange
    this.uniforms.uPlHeightScale.value = THREE.MathUtils.clamp(heightRange / 100, 0.25, 4)
  }

  private createTileScenery(mesh: THREE.Mesh): THREE.Object3D | null {
    if (!this.props.forest.enabled && !this.props.grass.enabled && !this.props.bushes.enabled) {
      return null
    }
    mesh.geometry.computeBoundingBox()
    const bounds = mesh.geometry.boundingBox
    if (!bounds || bounds.isEmpty()) {
      return null
    }
    const group = new THREE.Group()
    group.name = `procedural-scenery:${String(mesh.userData.terrainNodeId ?? 'tile')}`
    const treePositions: Array<{ x: number; y: number; z: number; scale: number; rotation: number }> = []
    const grassPositions: number[] = []
    const bushPositions: Array<{ x: number; y: number; z: number; scale: number }> = []
    const route = this.props.road.generatedRoute?.centerline?.pointsXZ ?? []
    const forestProps = this.props.forest
    const forestChance = THREE.MathUtils.clamp(
      forestProps.coverage * Math.max(0, forestProps.density) * 0.08,
      0,
      0.35,
    )
    const bushChance = THREE.MathUtils.clamp(
      Math.max(0, this.props.bushes.density) * forestProps.coverage * 0.06,
      0,
      0.25,
    )
    const grassChance = THREE.MathUtils.clamp(Math.max(0, this.props.grass.density) * 0.08, 0, 0.5)
    const width = Math.max(1, bounds.max.x - bounds.min.x)
    const depth = Math.max(1, bounds.max.z - bounds.min.z)
    const area = width * depth
    const vegetationStep = Math.max(10, Math.sqrt(area / 5000))
    const grassStep = Math.max(2.5, Math.sqrt(area / 6000))
    const rayMesh = new THREE.Mesh(mesh.geometry)
    const raycaster = new THREE.Raycaster()
    const sampleHeight = (x: number, z: number): number | null => {
      raycaster.set(
        new THREE.Vector3(x, bounds.max.y + Math.max(20, bounds.max.y - bounds.min.y + 1), z),
        new THREE.Vector3(0, -1, 0),
      )
      return raycaster.intersectObject(rayMesh, false)[0]?.point.y ?? null
    }
    const startX = Math.floor(bounds.min.x / vegetationStep) * vegetationStep
    const startZ = Math.floor(bounds.min.z / vegetationStep) * vegetationStep
    for (let x = startX; x < bounds.max.x; x += vegetationStep) {
      for (let z = startZ; z < bounds.max.z; z += vegetationStep) {
        if (x < bounds.min.x - vegetationStep * 0.5 || z < bounds.min.z - vegetationStep * 0.5) {
          continue
        }
        if (route.length >= 4 && distanceToPolyline(x, z, route) < Math.max(
          forestProps.roadClearance,
          this.props.road.width * 0.5,
        )) {
          continue
        }
        const forestRoll = deterministicUnit(x, z, forestProps.seedOffset)
        if (
          (forestRoll >= forestChance && forestRoll >= forestChance + bushChance)
          || (!this.props.forest.enabled && !this.props.bushes.enabled)
        ) {
          continue
        }
        const y = sampleHeight(x, z)
        if (y === null) continue
        if (this.props.forest.enabled && forestRoll < forestChance) {
          treePositions.push({
            x,
            y,
            z,
            scale: THREE.MathUtils.lerp(
              forestProps.minScale,
              forestProps.maxScale,
              deterministicUnit(z, x, forestProps.seedOffset + 7),
            ),
            rotation: deterministicUnit(x + z, x - z, forestProps.seedOffset + 19) * Math.PI * 2,
          })
        } else if (this.props.bushes.enabled && forestRoll < forestChance + bushChance) {
          bushPositions.push({
            x,
            y,
            z,
            scale: 0.7 + deterministicUnit(z + 3, x - 4, forestProps.seedOffset + 31) * 1.4,
          })
        }
      }
    }
    if (this.props.grass.enabled) {
      const grassStartX = Math.floor(bounds.min.x / grassStep) * grassStep
      const grassStartZ = Math.floor(bounds.min.z / grassStep) * grassStep
      for (let x = grassStartX; x < bounds.max.x; x += grassStep) {
        for (let z = grassStartZ; z < bounds.max.z; z += grassStep) {
          if (x < bounds.min.x || z < bounds.min.z) continue
          if (deterministicUnit(x - 11, z + 17, 47) >= grassChance) continue
          if (route.length >= 4 && distanceToPolyline(x, z, route) < this.props.road.width * 0.5) {
            continue
          }
          const y = sampleHeight(x, z)
          if (y !== null) {
            grassPositions.push(x, y + 0.08, z)
          }
        }
      }
    }
    if (treePositions.length) {
      group.add(createTreeInstances(treePositions, forestProps.seedOffset))
    }
    if (bushPositions.length) {
      group.add(createBushInstances(bushPositions))
    }
    if (grassPositions.length >= 3) {
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(grassPositions, 3))
      const points = new THREE.Points(
        geometry,
        new THREE.PointsMaterial({
          color: new THREE.Color(this.props.surface.grassTint),
          size: 0.35,
          sizeAttenuation: true,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
        }),
      )
      points.frustumCulled = false
      group.add(points)
    }
    return group.children.length ? group : null
  }

  private installRoadOverlay(controller: TerrainStreamingController): void {
    if (!this.props.road.enabled) {
      controller.setProceduralOverlay('procedural-landscape-road', null)
      controller.setGeneratedCollisionSurface('procedural-landscape-road', null)
      return
    }
    const route = this.props.road.generatedRoute?.centerline
    const pointsXZ = route?.pointsXZ ?? []
    if (pointsXZ.length < 4) {
      controller.setProceduralOverlay('procedural-landscape-road', null)
      controller.setGeneratedCollisionSurface('procedural-landscape-road', null)
      return
    }
    const compiled = route?.compiledProfile?.pointsLocalXYZ
    const descriptor = controller.descriptor
    const region = controller.activeRegion
    const allowedBounds = region?.bounds ?? descriptor?.bounds ?? null
    const positions: number[] = []
    const uvs: number[] = []
    const indices: number[] = []
    const halfWidth = Math.max(0.5, this.props.road.width * 0.5 + this.props.road.shoulderWidth)
    let travelled = 0
    for (let index = 0; index + 1 < pointsXZ.length; index += 2) {
      const x = pointsXZ[index]!
      const z = pointsXZ[index + 1]!
      const nextX = pointsXZ[index + 2] ?? x
      const nextZ = pointsXZ[index + 3] ?? z
      const dx = nextX - x
      const dz = nextZ - z
      const length = Math.hypot(dx, dz)
      if (length < 0.001) continue
      if (
        allowedBounds
        && !pointInsideTerrainRegion(
          (x + nextX) * 0.5,
          (z + nextZ) * 0.5,
          allowedBounds,
          region?.excludedPolygons,
        )
      ) {
        continue
      }
      const sideX = -dz / length
      const sideZ = dx / length
      const y = compiled && compiled.length >= (index / 2 + 1) * 3
        ? compiled[(index / 2) * 3 + 1]!
        : 0.08
      const base = positions.length / 3
      positions.push(
        x + sideX * halfWidth, y + 0.06, z + sideZ * halfWidth,
        x - sideX * halfWidth, y + 0.06, z - sideZ * halfWidth,
      )
      uvs.push(0, travelled / Math.max(1, this.props.road.width), 1, travelled / Math.max(1, this.props.road.width))
      if (index >= 2) {
        indices.push(base - 2, base - 1, base, base - 1, base + 1, base)
      }
      travelled += length
    }
    if (indices.length < 3) {
      return
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const material = new THREE.MeshLambertMaterial({
      color: new THREE.Color(this.props.surface.roadTint).multiplyScalar(0.55),
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
    const road = new THREE.Mesh(geometry, material)
    road.name = 'procedural-landscape-road'
    controller.setProceduralOverlay('procedural-landscape-road', road)
    const collision = new THREE.Mesh(geometry.clone(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
    collision.name = 'procedural-landscape-road-collision'
    controller.setGeneratedCollisionSurface('procedural-landscape-road', collision)
  }
}

export function resolveTerrainMaterialMode(
  props: Pick<ProceduralLandscapeComponentProps, 'surface'>,
): TerrainMaterialMode {
  if (!props.surface.enabled || props.surface.baseMapMode === 'replace') {
    return 'replace'
  }
  return props.surface.baseMapMode === 'aerial' ? 'aerial' : 'blend'
}

function getMeshMap(mesh: THREE.Mesh): THREE.Texture | null {
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
  return material && 'map' in material
    ? (material as THREE.MeshLambertMaterial).map
    : null
}

function fixtureHash(x: number, z: number, seed: number): number {
  let value = Math.imul(Math.round(x * 31) ^ 0x9e3779b9, 0x85ebca6b)
  value = Math.imul(value ^ Math.round(z * 17), 0xc2b2ae35)
  value = Math.imul(value ^ Math.round(seed * 13), 0x27d4eb2f)
  value ^= value >>> 15
  return value >>> 0
}

function deterministicUnit(x: number, z: number, seed: number): number {
  return fixtureHash(x, z, seed) / 0xffffffff
}

function distanceToPolyline(x: number, z: number, pointsXZ: number[]): number {
  let best = Number.POSITIVE_INFINITY
  for (let index = 0; index + 3 < pointsXZ.length; index += 2) {
    const ax = pointsXZ[index]!
    const az = pointsXZ[index + 1]!
    const bx = pointsXZ[index + 2]!
    const bz = pointsXZ[index + 3]!
    const dx = bx - ax
    const dz = bz - az
    const lengthSquared = dx * dx + dz * dz
    const t = lengthSquared > 0
      ? THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / lengthSquared, 0, 1)
      : 0
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)))
  }
  return best
}

function createTreeInstances(
  placements: Array<{ x: number; y: number; z: number; scale: number; rotation: number }>,
  seedOffset: number,
): THREE.Group {
  const group = new THREE.Group()
  const trunkGeometry = new THREE.CylinderGeometry(0.14, 0.2, 1.8, 5)
  trunkGeometry.translate(0, 0.9, 0)
  const crownGeometry = new THREE.ConeGeometry(1.1, 3.4, 7)
  crownGeometry.translate(0, 3.1, 0)
  const trunk = new THREE.InstancedMesh(
    trunkGeometry,
    new THREE.MeshLambertMaterial({ color: 0x5b4636 }),
    placements.length,
  )
  const crown = new THREE.InstancedMesh(
    crownGeometry,
    new THREE.MeshLambertMaterial({
      color: new THREE.Color().setHSL(
        0.27 + deterministicUnit(seedOffset, seedOffset + 1, 91) * 0.06,
        0.36,
        0.23,
      ),
    }),
    placements.length,
  )
  const matrix = new THREE.Matrix4()
  const quaternion = new THREE.Quaternion()
  const position = new THREE.Vector3()
  const scale = new THREE.Vector3()
  for (let index = 0; index < placements.length; index += 1) {
    const item = placements[index]!
    position.set(item.x, item.y, item.z)
    quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), item.rotation)
    scale.setScalar(item.scale)
    matrix.compose(position, quaternion, scale)
    trunk.setMatrixAt(index, matrix)
    crown.setMatrixAt(index, matrix)
  }
  trunk.instanceMatrix.needsUpdate = true
  crown.instanceMatrix.needsUpdate = true
  trunk.computeBoundingSphere()
  crown.computeBoundingSphere()
  group.add(trunk, crown)
  return group
}

function createBushInstances(
  placements: Array<{ x: number; y: number; z: number; scale: number }>,
): THREE.InstancedMesh {
  const geometry = new THREE.IcosahedronGeometry(0.65, 0)
  const mesh = new THREE.InstancedMesh(
    geometry,
    new THREE.MeshLambertMaterial({ color: 0x456b39 }),
    placements.length,
  )
  const matrix = new THREE.Matrix4()
  for (let index = 0; index < placements.length; index += 1) {
    const item = placements[index]!
    matrix.makeScale(item.scale, item.scale * 0.7, item.scale)
    matrix.setPosition(item.x, item.y + 0.3, item.z)
    mesh.setMatrixAt(index, matrix)
  }
  mesh.instanceMatrix.needsUpdate = true
  mesh.computeBoundingSphere()
  return mesh
}
