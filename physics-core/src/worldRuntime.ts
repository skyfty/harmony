import {
  createPhysicsCharacterMotorState,
  stepPhysicsCharacterMotor,
  type PhysicsCharacterMotorGroundProbe,
  type PhysicsCharacterMotorStepResult,
} from './characterMotor'
import type {
  PhysicsAddRuntimeBodiesCommand,
  PhysicsBodyDesc,
  PhysicsCharacterDesc,
  PhysicsCharacterInputCommand,
  PhysicsContactEvent,
  PhysicsMaterialDesc,
  PhysicsRemoveRuntimeBodiesCommand,
  PhysicsSceneAsset,
  PhysicsShapeDesc,
  PhysicsTransform,
  PhysicsVector3,
  PhysicsVehicleDesc,
  PhysicsVehicleInputCommand,
  PhysicsWorldSettings,
} from './types'
import type {
  PhysicsCharacterMotorFrameState,
  PhysicsStepFrame,
  PhysicsStepTimings,
} from './protocol'
import {
  stepPhysicsVehicleSpeedGovernor,
  shouldWakePhysicsVehicle,
  type PhysicsVehicleSpeedGovernorState,
  type PhysicsWorldVehicleControl,
} from './vehicleSpeedGovernor'

export const DEFAULT_PHYSICS_WORLD_SETTINGS: PhysicsWorldSettings = {
  gravity: [0, -9.8, 0],
  fixedTimeStepMs: 1000 / 60,
  maxSubSteps: 4,
}

const PARKED_VEHICLE_BRAKE_THRESHOLD = 0.95
const PARKED_VEHICLE_THROTTLE_DEADZONE = 0.01
const PARKED_VEHICLE_SPEED_THRESHOLD_MPS = 0.35
const PARKED_VEHICLE_STABLE_SECONDS = 1

function resolvePhysicsStepNowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
}

function createPhysicsStepTimings(): PhysicsStepTimings {
  return {
    totalMs: 0,
    applyVehicleInputsMs: 0,
    applyCharacterInputsMs: 0,
    characterGroundProbeMs: 0,
    characterMotorMs: 0,
    stepWorldMs: 0,
    holdParkedVehiclesMs: 0,
    readFrameMs: 0,
    collectContactsMs: 0,
  }
}

export type PhysicsWorldBodyState<TBody> = {
  desc: PhysicsBodyDesc
  body: TBody
  cleanup?: Array<() => void>
}

export type PhysicsWorldVehicleState<TBody, TVehicle> = {
  bodyId: number
  body: TBody
  vehicle: TVehicle
  steerableWheelIndices: number[]
  cleanup?: Array<() => void>
  parkedTransform?: PhysicsTransform
  parkedStableSeconds?: number
} & PhysicsVehicleSpeedGovernorState

export type PhysicsWorldCharacterState<TBody> = {
  desc: PhysicsCharacterDesc
  bodyId: number
  body: TBody
  input: PhysicsCharacterInputCommand | null
  motorState: ReturnType<typeof createPhysicsCharacterMotorState>
}

export abstract class PhysicsWorldBase<
  TBody,
  TVehicle,
  TCharacterState extends PhysicsWorldCharacterState<TBody>,
  TBodyState extends PhysicsWorldBodyState<TBody> = PhysicsWorldBodyState<TBody>,
  TVehicleState extends PhysicsWorldVehicleState<TBody, TVehicle> = PhysicsWorldVehicleState<TBody, TVehicle>,
> {
  protected scene: PhysicsSceneAsset | null = null
  protected worldSettings: PhysicsWorldSettings = DEFAULT_PHYSICS_WORLD_SETTINGS
  protected frame = 0
  protected readonly bodies = new Map<number, TBodyState>()
  protected readonly shapes = new Map<number, PhysicsShapeDesc>()
  protected readonly runtimeBodies = new Map<number, TBodyState>()
  protected readonly runtimeShapes = new Map<number, PhysicsShapeDesc>()
  protected readonly runtimeMaterials = new Map<number, PhysicsMaterialDesc>()
  protected readonly vehicles = new Map<number, TVehicleState>()
  protected readonly vehicleInputs = new Map<number, PhysicsVehicleInputCommand>()
  protected readonly characters = new Map<number, TCharacterState>()
  protected readonly lastContactNormalByBodyId = new Map<number, PhysicsVector3>()

  setWorldSettings(settings: PhysicsWorldSettings): void {
    this.worldSettings = {
      gravity: [...settings.gravity],
      fixedTimeStepMs: settings.fixedTimeStepMs,
      maxSubSteps: settings.maxSubSteps,
    }
    this.applyWorldSettings()
  }

  loadScene(scene: PhysicsSceneAsset): { bodyCount: number; vehicleCount: number } {
    this.ensureWorldReady()
    this.disposeScene()
    this.scene = scene
    this.frame = 0

    scene.shapes.forEach((shape) => {
      this.shapes.set(shape.id, shape)
    })
    scene.bodies.forEach((body) => {
      this.bodies.set(body.id, this.createBodyState(body, this.shapes, null))
    })
    scene.vehicles.forEach((vehicle) => {
      this.vehicles.set(vehicle.id, this.createVehicleState(vehicle))
    })
    scene.characters.forEach((character) => {
      const body = this.bodies.get(character.bodyId)?.body ?? null
      if (!body) {
        return
      }
      this.characters.set(character.characterId, this.createCharacterState(character, body))
    })

    return {
      bodyCount: scene.bodies.length,
      vehicleCount: scene.vehicles.length,
    }
  }

  step(deltaMs: number): PhysicsStepFrame {
    if (!this.scene || !this.hasWorld()) {
      return createEmptyPhysicsStepFrame(this.frame)
    }

    const stepStartedAt = resolvePhysicsStepNowMs()
    const timings = createPhysicsStepTimings()
    this.frame += 1

    let sectionStartedAt = stepStartedAt
    this.applyVehicleInputs()
    timings.applyVehicleInputsMs = resolvePhysicsStepNowMs() - sectionStartedAt

    sectionStartedAt = resolvePhysicsStepNowMs()
    const characterMotorStates = this.applyCharacterInputs(deltaMs, timings)
    timings.applyCharacterInputsMs = resolvePhysicsStepNowMs() - sectionStartedAt
    this.lastContactNormalByBodyId.clear()

    const deltaSeconds = Math.max(0, deltaMs) / 1000
    if (deltaSeconds > 0) {
      sectionStartedAt = resolvePhysicsStepNowMs()
      this.stepWorld(deltaSeconds)
      timings.stepWorldMs = resolvePhysicsStepNowMs() - sectionStartedAt

      sectionStartedAt = resolvePhysicsStepNowMs()
      this.holdParkedVehicles(deltaSeconds)
      timings.holdParkedVehiclesMs = resolvePhysicsStepNowMs() - sectionStartedAt
    }

    sectionStartedAt = resolvePhysicsStepNowMs()
    const bodyCount = this.scene.bodies.length
    const bodyTransforms = new Float32Array(bodyCount * 8)
    const bodyMeta = new Uint32Array(bodyCount)
    const bodyLinearVelocities = new Float32Array(bodyCount * 3)
    const bodyAngularVelocities = new Float32Array(bodyCount * 3)
    const bodySleeping = new Uint8Array(bodyCount)

    this.scene.bodies.forEach((body, index) => {
      const state = this.bodies.get(body.id)
      const physicsBody = state?.body ?? null
      const transform = physicsBody ? this.readBodyTransform(physicsBody) : body.transform
      const linearVelocity = physicsBody ? this.readBodyLinearVelocity(physicsBody) : null
      const angularVelocity = physicsBody ? this.readBodyAngularVelocity(physicsBody) : null
      const base = index * 8
      bodyTransforms[base] = transform.position[0]
      bodyTransforms[base + 1] = transform.position[1]
      bodyTransforms[base + 2] = transform.position[2]
      bodyTransforms[base + 3] = transform.rotation[0]
      bodyTransforms[base + 4] = transform.rotation[1]
      bodyTransforms[base + 5] = transform.rotation[2]
      bodyTransforms[base + 6] = transform.rotation[3]
      bodyTransforms[base + 7] = body.type === 'dynamic' ? 1 : body.type === 'kinematic' ? 2 : 0
      bodyMeta[index] = body.id
      const linearBase = index * 3
      bodyLinearVelocities[linearBase] = linearVelocity?.[0] ?? 0
      bodyLinearVelocities[linearBase + 1] = linearVelocity?.[1] ?? 0
      bodyLinearVelocities[linearBase + 2] = linearVelocity?.[2] ?? 0
      bodyAngularVelocities[linearBase] = angularVelocity?.[0] ?? 0
      bodyAngularVelocities[linearBase + 1] = angularVelocity?.[1] ?? 0
      bodyAngularVelocities[linearBase + 2] = angularVelocity?.[2] ?? 0
      bodySleeping[index] = physicsBody && this.isBodySleeping(physicsBody) ? 1 : 0
    })

    const totalWheelCount = this.scene.vehicles.reduce((count, vehicle) => count + vehicle.wheels.length, 0)
    const wheelTransforms = new Float32Array(totalWheelCount * 9)
    let wheelOffset = 0
    this.scene.vehicles.forEach((vehicleDesc) => {
      const vehicleState = this.vehicles.get(vehicleDesc.id)
      if (!vehicleState) {
        wheelOffset += vehicleDesc.wheels.length
        return
      }
      for (let wheelIndex = 0; wheelIndex < vehicleDesc.wheels.length; wheelIndex += 1) {
        const wheelTransform = this.readWheelTransform(vehicleState, wheelIndex)
        const base = wheelOffset * 9
        wheelTransforms[base] = vehicleDesc.id
        wheelTransforms[base + 1] = wheelIndex
        wheelTransforms[base + 2] = wheelTransform.position[0]
        wheelTransforms[base + 3] = wheelTransform.position[1]
        wheelTransforms[base + 4] = wheelTransform.position[2]
        wheelTransforms[base + 5] = wheelTransform.rotation[0]
        wheelTransforms[base + 6] = wheelTransform.rotation[1]
        wheelTransforms[base + 7] = wheelTransform.rotation[2]
        wheelTransforms[base + 8] = wheelTransform.rotation[3]
        wheelOffset += 1
      }
    })
    timings.readFrameMs = resolvePhysicsStepNowMs() - sectionStartedAt

    sectionStartedAt = resolvePhysicsStepNowMs()
    const contacts = this.collectContacts()
    timings.collectContactsMs = resolvePhysicsStepNowMs() - sectionStartedAt
    timings.totalMs = resolvePhysicsStepNowMs() - stepStartedAt

    return {
      frame: this.frame,
      bodyCount,
      wheelCount: totalWheelCount,
      bodyTransforms,
      wheelTransforms,
      bodyMeta,
      bodyLinearVelocities,
      bodyAngularVelocities,
      bodySleeping,
      contacts: contacts.length ? contacts : undefined,
      characterMotorStates,
      timings,
    }
  }

  setVehicleInput(command: PhysicsVehicleInputCommand): void {
    this.vehicleInputs.set(command.vehicleId, command)
  }

  setCharacterInput(command: PhysicsCharacterInputCommand): void {
    const state = this.characters.get(command.characterId)
    if (!state) {
      return
    }
    if (command.resetState) {
      state.motorState = createPhysicsCharacterMotorState(
        typeof command.yaw === 'number' && Number.isFinite(command.yaw)
          ? command.yaw
          : state.motorState.yaw,
      )
    }
    state.input = command
    this.wakeCharacterBody(state)
  }

  addRuntimeBodies(command: PhysicsAddRuntimeBodiesCommand): void {
    this.ensureWorldReady()
    for (const entry of command.bodies) {
      for (const material of entry.materials ?? []) {
        this.runtimeMaterials.set(material.id, material)
      }
      for (const shape of entry.shapes) {
        this.runtimeShapes.set(shape.id, shape)
      }
      this.removeRuntimeBodyById(entry.body.id)
      this.runtimeBodies.set(entry.body.id, this.createBodyState(entry.body, this.runtimeShapes, this.runtimeMaterials))
    }
  }

  removeRuntimeBodies(command: PhysicsRemoveRuntimeBodiesCommand): void {
    for (const bodyId of command.bodyIds) {
      this.removeRuntimeBodyById(bodyId)
    }
  }

  disposeScene(): void {
    Array.from(this.vehicles.values()).forEach((state) => {
      this.disposeVehicleState(state)
    })
    Array.from(this.bodies.values()).forEach((state) => {
      this.disposeBodyState(state)
    })
    Array.from(this.runtimeBodies.values()).forEach((state) => {
      this.disposeBodyState(state)
    })

    this.vehicles.clear()
    this.vehicleInputs.clear()
    this.characters.clear()
    this.lastContactNormalByBodyId.clear()
    this.bodies.clear()
    this.shapes.clear()
    this.runtimeBodies.clear()
    this.runtimeShapes.clear()
    this.runtimeMaterials.clear()
    this.scene = null
    this.frame = 0
  }

  disposeWorld(): void {
    this.disposeScene()
    this.destroyWorldInstance()
  }

  protected removeRuntimeBodyById(bodyId: number): void {
    const state = this.runtimeBodies.get(bodyId)
    if (!state) {
      return
    }
    this.disposeBodyState(state)
    this.runtimeBodies.delete(bodyId)
    this.runtimeShapes.delete(state.desc.shapeId)
    if (state.desc.materialId != null) {
      this.runtimeMaterials.delete(state.desc.materialId)
    }
  }

  protected applyVehicleInputs(): void {
    this.vehicles.forEach((state, vehicleId) => {
      const input = this.vehicleInputs.get(vehicleId)
      const forwardSpeed = this.getVehicleForwardSpeed(state)
      const stepResult = stepPhysicsVehicleSpeedGovernor(state, {
        steeringInput: input?.steering ?? 0,
        throttleInput: input?.throttle ?? 0,
        brakeInput: input?.brake ?? 0,
        handbrakeInput: input?.handbrake ?? 0,
        forwardSpeed,
        deltaSeconds: Math.max(1 / 240, Math.min(0.25, this.worldSettings.fixedTimeStepMs / 1000)),
      })

      this.applyVehicleControls(state, stepResult.control)

      if (shouldWakePhysicsVehicle({
        steeringInput: input?.steering ?? 0,
        throttleInput: input?.throttle ?? 0,
        brakeInput: input?.brake ?? 0,
        handbrakeInput: input?.handbrake ?? 0,
      }, stepResult.speedForGovernor)) {
        this.wakeVehicleBody(state)
      }
    })
  }

  protected applyCharacterInputs(
    deltaMs: number,
    timings?: PhysicsStepTimings,
  ): PhysicsCharacterMotorFrameState[] {
    const characterMotorStates: PhysicsCharacterMotorFrameState[] = []
    if (!this.characters.size) {
      return characterMotorStates
    }
    const deltaSeconds = Math.max(0, deltaMs) / 1000
    this.characters.forEach((characterState) => {
      const input = characterState.input ?? {
        characterId: characterState.desc.characterId,
        moveX: 0,
        moveZ: 0,
        yaw: characterState.motorState.yaw,
        jump: false,
        crouch: false,
        interact: false,
      }
      const contactNormal = this.lastContactNormalByBodyId.get(characterState.bodyId) ?? null
      const contactNormalY = contactNormal?.[1] ?? null
      const groundProbeStartedAt = resolvePhysicsStepNowMs()
      const probe = this.resolveCharacterGroundProbe(characterState)
      if (timings) {
        timings.characterGroundProbeMs += resolvePhysicsStepNowMs() - groundProbeStartedAt
      }
      const motorStartedAt = resolvePhysicsStepNowMs()
      const stepResult = stepPhysicsCharacterMotor(characterState.desc, characterState.motorState, {
        moveX: input.moveX,
        moveZ: input.moveZ,
        yaw: input.yaw,
        turnRateRadiansPerSecond: input.turnRateRadiansPerSecond,
        jump: input.jump,
        gait: input.gait,
        speedScale: input.speedScale,
        crouch: input.crouch,
        interact: input.interact,
        deltaSeconds,
        gravityY: this.worldSettings.gravity[1] ?? -9.8,
        probe,
        contactNormalY,
        contactNormal,
      })
      if (timings) {
        timings.characterMotorMs += resolvePhysicsStepNowMs() - motorStartedAt
      }
      this.applyCharacterStep(characterState, stepResult)
      characterMotorStates.push({
        characterId: characterState.desc.characterId,
        bodyId: characterState.bodyId,
        grounded: stepResult.grounded,
        probeGrounded: stepResult.probeGrounded,
        contactGrounded: stepResult.contactGrounded,
        groundNormal: stepResult.groundNormal
          ? [stepResult.groundNormal[0], stepResult.groundNormal[1], stepResult.groundNormal[2]]
          : null,
        linearVelocity: [
          stepResult.linearVelocity[0],
          stepResult.linearVelocity[1],
          stepResult.linearVelocity[2],
        ],
      })
    })
    return characterMotorStates
  }

  protected recordCharacterContactNormal(bodyId: number, normal: PhysicsVector3): void {
    const length = Math.hypot(normal[0], normal[1], normal[2])
    if (!(length > 1e-6)) {
      return
    }
    const sign = normal[1] < 0 ? -1 : 1
    const normalized: PhysicsVector3 = [
      (normal[0] * sign) / length,
      (normal[1] * sign) / length,
      (normal[2] * sign) / length,
    ]
    const previous = this.lastContactNormalByBodyId.get(bodyId)
    if (!previous || normalized[1] > previous[1]) {
      this.lastContactNormalByBodyId.set(bodyId, normalized)
    }
  }

  protected abstract ensureWorldReady(): void
  protected abstract hasWorld(): boolean
  protected abstract applyWorldSettings(): void
  protected abstract stepWorld(deltaSeconds: number): void
  protected abstract destroyWorldInstance(): void
  protected abstract createBodyState(
    desc: PhysicsBodyDesc,
    shapeMap?: Map<number, PhysicsShapeDesc>,
    materialMap?: Map<number, PhysicsMaterialDesc> | null,
  ): TBodyState
  protected abstract disposeBodyState(state: TBodyState): void
  protected abstract createVehicleState(desc: PhysicsVehicleDesc): TVehicleState
  protected abstract disposeVehicleState(state: TVehicleState): void
  protected abstract createCharacterState(desc: PhysicsCharacterDesc, body: TBody): TCharacterState
  protected abstract wakeCharacterBody(state: TCharacterState): void
  protected abstract wakeVehicleBody(state: TVehicleState): void
  protected abstract readBodyTransform(body: TBody): PhysicsTransform
  protected abstract readBodyLinearVelocity(body: TBody): PhysicsVector3
  protected abstract readBodyAngularVelocity(body: TBody): PhysicsVector3
  protected abstract isBodySleeping(body: TBody): boolean
  protected abstract readWheelTransform(vehicleState: TVehicleState, wheelIndex: number): PhysicsTransform
  protected abstract getVehicleForwardSpeed(state: TVehicleState): number
  protected abstract applyVehicleControls(state: TVehicleState, control: PhysicsWorldVehicleControl): void
  protected abstract holdVehicleAtRest(state: TVehicleState, transform: PhysicsTransform): void
  protected abstract resolveCharacterGroundProbe(state: TCharacterState): PhysicsCharacterMotorGroundProbe
  protected abstract applyCharacterStep(state: TCharacterState, result: PhysicsCharacterMotorStepResult): void
  protected abstract collectContacts(): PhysicsContactEvent[]

  private holdParkedVehicles(deltaSeconds: number): void {
    this.vehicles.forEach((state, vehicleId) => {
      const input = this.vehicleInputs.get(vehicleId)
      if (!input) {
        state.parkedStableSeconds = 0
        state.parkedTransform = undefined
        return
      }
      const brakeInput = Math.max(input.brake, input.handbrake ?? 0)
      if (
        brakeInput < PARKED_VEHICLE_BRAKE_THRESHOLD
        || Math.abs(input.throttle) > PARKED_VEHICLE_THROTTLE_DEADZONE
      ) {
        state.parkedStableSeconds = 0
        state.parkedTransform = undefined
        return
      }
      const velocity = this.readBodyLinearVelocity(state.body)
      const speedSq = velocity[0] * velocity[0] + velocity[1] * velocity[1] + velocity[2] * velocity[2]
      if (speedSq > PARKED_VEHICLE_SPEED_THRESHOLD_MPS * PARKED_VEHICLE_SPEED_THRESHOLD_MPS) {
        state.parkedStableSeconds = 0
        state.parkedTransform = undefined
        return
      }
      state.parkedStableSeconds = (state.parkedStableSeconds ?? 0) + deltaSeconds
      if (state.parkedStableSeconds < PARKED_VEHICLE_STABLE_SECONDS) {
        return
      }
      state.parkedTransform ??= this.readBodyTransform(state.body)
      this.holdVehicleAtRest(state, state.parkedTransform)
    })
  }
}

export function createEmptyPhysicsStepFrame(frame: number): PhysicsStepFrame {
  return {
    frame,
    bodyCount: 0,
    wheelCount: 0,
    bodyTransforms: new Float32Array(0),
    wheelTransforms: new Float32Array(0),
    characterMotorStates: [],
  }
}

export function resolveSteerableWheelIndices(vehicle: PhysicsVehicleDesc): number[] {
  const frontWheelIndices = vehicle.wheels.reduce<number[]>((indices, wheel, index) => {
    if (wheel.isFrontWheel) {
      indices.push(index)
    }
    return indices
  }, [])
  if (frontWheelIndices.length) {
    return frontWheelIndices
  }
  if (vehicle.wheels.length >= 2) {
    return [0, 1].filter((index) => index < vehicle.wheels.length)
  }
  return vehicle.wheels.map((_wheel, index) => index)
}
