import type {
  HarmonyPreviewCollisionTraceEntry,
  HarmonyPreviewRuntimeState,
} from '@schema/editorAgentProtocol'

export const MAX_NON_PHYSICS_COLLISION_TRACE_ENTRIES = 600

export class NonPhysicsCollisionTraceBuffer {
  private entries: HarmonyPreviewCollisionTraceEntry[] = []
  private revision = 0

  append(entry: HarmonyPreviewCollisionTraceEntry): void {
    this.entries.push(entry)
    if (this.entries.length > MAX_NON_PHYSICS_COLLISION_TRACE_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_NON_PHYSICS_COLLISION_TRACE_ENTRIES)
    }
    this.revision += 1
  }

  reset(): void {
    this.entries = []
    this.revision = 0
  }

  snapshot(): Pick<HarmonyPreviewRuntimeState['collision'], 'traceRevision' | 'characterTrace'> {
    return {
      traceRevision: this.revision,
      characterTrace: [...this.entries],
    }
  }
}
