export type SceneVehicleDriveNode = {
  id: string
  components?: Record<string, { enabled?: boolean } | null | undefined> | null
  children?: readonly SceneVehicleDriveNode[] | null
}

export function resolveSceneEntryVehicleDriveTarget(
  nodes: readonly SceneVehicleDriveNode[] | null | undefined,
  targetNodeId: string | null | undefined,
  targetType: string | null | undefined,
): string | null {
  const normalizedTargetNodeId = typeof targetNodeId === 'string'
    ? targetNodeId.trim()
    : ''
  if (!normalizedTargetNodeId || !targetType || targetType === 'character') {
    return null
  }

  const stack: SceneVehicleDriveNode[] = [...(nodes ?? [])]
  while (stack.length) {
    const node = stack.pop()
    if (!node) {
      continue
    }
    if (node.id === normalizedTargetNodeId) {
      const vehicleComponent = node.components?.vehicle
      return vehicleComponent && vehicleComponent.enabled !== false
        ? normalizedTargetNodeId
        : null
    }
    if (node.children?.length) {
      stack.push(...node.children)
    }
  }
  return null
}

export function shouldSuppressVehicleDriveFeedback(sceneHasVehicle: boolean): boolean {
  return !sceneHasVehicle
}
