export type SyncPhysicsOptions = {
  repoRoot: string;
  viewerRoot: string;
}

/**
 * Retained as a no-op so old bootstrap scripts fail neither at parse time nor
 * while reusing cached command lines. There are no engine mirrors to copy.
 */
export function syncPhysicsToViewerSubpackage(_options: SyncPhysicsOptions): void {}
