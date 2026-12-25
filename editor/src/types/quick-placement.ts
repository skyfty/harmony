export type QuickPlacementFailureCode =
  | 'no-selection'
  | 'selection-locked'
  | 'node-missing'
  | 'source-not-ready'
  | 'source-has-no-surface'
  | 'target-not-found'
  | 'invalid-geometry'
  | 'scene-changed'
  | 'revision-changed'
  | 'invalid-delta'

export type QuickPlacementCommitResult =
  | {
      ok: true
      sceneRevision: number
      unchanged: boolean
    }
  | {
      ok: false
      code: QuickPlacementFailureCode
      message: string
    }
