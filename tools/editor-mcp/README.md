# Harmony Editor MCP Bridge

The bridge lets Codex and other local agents inspect and edit the currently open Harmony Editor scene through semantic operations instead of mouse automation.

## MCP-first policy

All Harmony-related Agent work must use the semantic MCP tools first:

- Do not use mouse or coordinate automation when an MCP operation can perform the change.
- Do not bypass the bridge by editing persisted scene JSON, running arbitrary page JavaScript, or submitting raw JSON Patch.
- If the required operation is missing, first extend the typed MCP/editor command and add validation, transaction/undo behavior, and tests.
- UI automation is a last resort for an external blocker or an explicit user request, and the reason must be explained.

The same policy is delivered in the MCP server initialization instructions, the Editor bridge capabilities, and the repository [AGENTS.md](../../AGENTS.md). Codex through the MCP bridge is the supported Agent editing path.

## Start

Build the shared protocol and the v2 editor once:

```powershell
pnpm --dir D:\harmony\schema build
pnpm --dir D:\harmony\editor exec vue-tsc -b
pnpm --dir D:\harmony\tools mcp:editor
```

Register the MCP server with Codex:

```powershell
codex mcp add harmonyEditor -- node D:\harmony\tools\editor-mcp\mcp.mjs
```

Restart or open a new Codex task after registering the server. Start the Editor at `http://localhost:8088`. The bottom-right Editor badge shows `Agent connected` when the WebSocket bridge is ready.

## Local JSON-RPC

The bridge listens only on `127.0.0.1:8790`.

```powershell
$token = pnpm --dir D:\harmony\tools mcp:editor:token
$body = @{
  jsonrpc = "2.0"
  id = "status"
  method = "editor.status"
  params = @{}
} | ConvertTo-Json -Depth 10

Invoke-RestMethod `
  -Method Post `
  -Uri http://127.0.0.1:8790/rpc `
  -Headers @{ Authorization = "Bearer $token"; "Content-Type" = "application/json" } `
  -Body $body
```

## Tools

Read and verification:

- `harmony_editor_status`
- `harmony_editor_wait`
- `harmony_scene_query`
- `harmony_catalog_search`
- `harmony_component_schema`
- `harmony_viewport_screenshot`
- `harmony_camera_control`
- `harmony_tool_control`

Generic writes:

- `harmony_apply_operations`
- `harmony_asset_import_local`
- `harmony_asset_reference_repair`
- `harmony_asset_delete`
- `harmony_history`
- `harmony_save_scene`
- `harmony_preview_refresh`
- `harmony_preview_state`
- `harmony_preview_performance`
- `harmony_preview_control`
- `harmony_preview_screenshot`

`harmony_asset_reference_repair` runs in `preview` mode by default and lists safe derived-reference repairs without changing the scene. `apply` requires `expectedRevision` and atomically updates stale Surface Image albedo references or instanced-node source references in one undoable revision. References with no resolved authoritative asset remain listed as unresolved instead of being guessed.

Domain writes:

- `harmony_builder_edit`
- `harmony_behavior_edit`
- `harmony_guide_route_edit`
- `harmony_terrain_edit`
- `harmony_actor_edit`
- `harmony_house_rig_edit`

`harmony_behavior_edit` action `configure_pose_exit` atomically creates or
reuses a floor anchor and binds it to a `playAnimation` step with
`holdCharacterPose=true`. The character is moved to this anchor before movement
resumes, preventing its collision capsule from being released inside a seat.

Behavior sequences also support the `setCameraFromNode` script with
`params.targetNodeId` (or `null` for the behavior owner). At trigger time it
samples that node's world origin and orientation, places the main camera at the
origin, aligns camera forward with the node's local X+ axis and camera up with
its local Y+ axis, then holds the pose until `restoreCamera` or another camera
owner takes over. Projection settings are preserved and the target node does not
need a `viewPoint` component.

Component schemas report whether a component uses generic or domain editing. Generic writes reject protected complex fields with `FIELD_REQUIRES_DOMAIN_TOOL`.

`harmony_asset_import_local` imports absolute local file paths into the current scene AssetsPanel catalog. It supports images, textures, models, and generic files, reuses the Editor's local cache and thumbnail pipeline, de-duplicates by content hash, and records a successful batch as one undoable asset-catalog revision. The limits are 20 files, 16 MB per file, and 32 MB decoded per batch. This imports scene-local assets only; it does not upload them to the resource server.

`harmony_asset_delete` atomically removes up to 20 unreferenced local assets from the current scene catalog. It rejects stale revisions, internal assets, and assets still referenced by nodes, components, materials, or registry paths. Cache data is retained so scene-history undo can restore the catalog entry, and callers must invoke `harmony_save_scene` explicitly after verification.

`harmony_preview_refresh` broadcasts the current in-memory scene to open Preview and SceneViewer tabs without changing the scene revision. Use it before runtime-only interaction checks when the browser cannot enter Preview through the Editor button.

`harmony_preview_state` requests a read-only runtime snapshot from an open Preview tab over the same BroadcastChannel. It reports scene readiness, playback and physics state, rolling performance timings, the controlled character's owner and kinematic position/velocity, recent ground/collision diagnostics, the actual Three.js camera pose, and the number of kinematic collision meshes. Active vehicle camera following also reports its raw and comfort-filtered vehicle anchor, forward vector, altitude/pitch rates, and snap counts. Use `harmony_preview_control` with `capture_trace` before a movement test; the bounded `collision.characterTrace` then includes input frames with support and collision node IDs, mesh names, normals, penetration depths, position deltas, and vertical corrections.

`harmony_preview_performance` reads rolling FPS/frame-time and render/simulation counters, resets the sample window, or enables rate-limited performance logging. `harmony_preview_control` can temporarily play/pause Preview, inject bounded character or vehicle test input (`set_input` and `set_vehicle_input`), arm character collision tracing, and toggle debug overlays without changing the scene revision. Vehicle test input expires automatically and can be released early with `clear_vehicle_input`. `harmony_preview_screenshot` returns the live Preview canvas directly.

`harmony_camera_control` can read the live Three.js camera or set position, target, FOV, distance, orbit angles, projection, navigation mode, and named presets. `harmony_tool_control` reads and activates the same transform and viewport build tools exposed by the Editor UI.

`harmony_builder_edit` supports `fit_flat_footprint` for an atomic, revision-checked batch resize of Wall chains and Floor polygons to a reference node's visible X/Z bounds while preserving each target node transform, height, cross-section, materials, openings, and center. `align_flat_footprint` rebuilds Wall and Floor footprints on the reference node's exact four world corners, including rotated Region outlines.

`harmony_house_rig_edit` exposes the House Rig component without arbitrary code execution:

- `inspect` returns imported mesh parts, inferred semantic roles, dimensions, handles, compatibility, materials, and script versions.
- `validate` builds a deformation plan and checks vertex counts, finite values, and plan completeness without changing the scene revision.
- `set_script`, `set_dimensions`, `set_material`, `set_texture_mapping`, and `reset` apply revision-checked atomic component updates. `set_texture_mapping` synchronizes repeat, wrapping, and physical tile size across every PBR texture slot on selected parts.

Codex uses this tool for model inspection and verification, then edits the typed scripts under `schema/houseRig/scripts` in the repository. House Rig scripts are compiled into the shared schema and are never downloaded or evaluated by the MCP bridge at runtime.

Examples:

```json
{
  "action": "set",
  "target": { "x": 0, "y": 0, "z": 0 },
  "preset": "isometric",
  "distance": 25,
  "fov": 55
}
```

```json
{
  "action": "set_active",
  "group": "build",
  "tool": "wall"
}
```

Build tool activation uses the Editor's normal cancellation and selection-context path. `tool.set_active` with group `build` and tool `null` deactivates the current build tool and returns to selection.

## Terrain Transition Fitting

`harmony_terrain_edit` supports a deterministic Floor/Region-to-DEM transition workflow:

1. `runtime_stats` checks whether the Procedural Landscape runtime is ready.
2. `analyze_transition` samples the original DEM around the owner polygon and simulates the current smoothstep profile.
3. `fit_transition` widens `edgeBlendWidth` to the smallest candidate that keeps the peak grade within the requested limit.
4. Wait for terrain compilation, read back `runtime_stats`, and capture the viewport.

Example:

```json
{
  "action": "analyze_transition",
  "args": {
    "ownerNodeId": "floor-or-region-node-id",
    "landscapeNodeId": "procedural-landscape-node-id",
    "maxGradeDegrees": 10
  }
}
```

Use the returned `analysis.recommendedBlendWidth` as evidence before calling `fit_transition` with the same arguments and the latest `expectedRevision`. The fit only changes the transition width; it does not move the owner or change its elevation mode.

## DEM Road Profile Regeneration

`harmony_terrain_edit` also supports `regenerate_road`. It validates the current editable road waypoints, commits a new route revision, bakes the DEM height profile used by preview, viewer, and export, and updates the automatic Guide Route.

```json
{
  "action": "regenerate_road",
  "expectedRevision": 12,
  "args": {
    "nodeId": "procedural-landscape-node-id",
    "guideRoutePolicy": "preserve"
  }
}
```

`guideRoutePolicy` defaults to `preserve`. Use `recreate` only when the user explicitly wants to clear automatic Guide Route stops and extension legs. A failed generation leaves the previous road committed and returns its structured `failureReason`.

## Verification

Read-only MCP smoke test:

```powershell
pnpm --dir D:\harmony\tools mcp:editor:smoke
```

The write smoke test creates a temporary group, reads it back, captures the viewport, undoes it, and saves:

```powershell
$env:HARMONY_EDITOR_MCP_SMOKE_WRITE = "1"
pnpm --dir D:\harmony\tools mcp:editor:smoke
```

## Security Defaults

- The bridge binds to `127.0.0.1` only.
- Editor WebSocket origins are allowlisted.
- JSON-RPC requests require the token stored under `%USERPROFILE%\.harmony-editor-agent\token`.
- Only one Editor session and one Agent write lease are active at a time.
- The Editor badge can pause Agent writes without disconnecting read access.
- Project/scene lifecycle, server asset upload, and asset generation are not exposed.
