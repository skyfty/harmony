#!/usr/bin/env node

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

function usage() {
  return [
    'Usage:',
    '  node tools/optimize-scene.mjs --input <scene.zip> [--output <optimized.zip>]',
    '    [--report <report.json>] [--cell-size <meters>]',
  ].join('\n')
}

function parseArguments(argv) {
  const values = new Map()
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index]
    if (!key?.startsWith('--')) {
      throw new Error(`Unexpected argument: ${key ?? ''}`)
    }
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) {
      throw new Error(`Missing value for ${key}`)
    }
    values.set(key.slice(2), value)
    index += 1
  }
  return values
}

async function main() {
  const args = parseArguments(process.argv.slice(2))
  const inputPath = args.get('input')
  if (!inputPath) {
    throw new Error(usage())
  }
  const resolvedInput = path.resolve(inputPath)
  const parsed = path.parse(resolvedInput)
  const outputPath = path.resolve(
    args.get('output') ?? path.join(parsed.dir, `${parsed.name}.optimized.harmony.zip`),
  )
  const reportPath = path.resolve(
    args.get('report') ?? outputPath.replace(/\.zip$/i, '.report.json'),
  )
  const cellSizeMeters = args.has('cell-size') ? Number(args.get('cell-size')) : undefined
  if (cellSizeMeters !== undefined && (!Number.isFinite(cellSizeMeters) || cellSizeMeters <= 0)) {
    throw new Error('--cell-size must be a positive number in meters')
  }

  const startedAt = Date.now()
  const input = new Uint8Array(await readFile(resolvedInput))
  // Schema sources use bundler-style extensionless imports. Loading the core
  // through Vite keeps this CLI independent from browser globals while also
  // letting the exporter run directly from a fresh checkout without a build.
  const schemaRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../schema')
  const server = await createServer({
    root: schemaRoot,
    appType: 'custom',
    logLevel: 'silent',
    server: { middlewareMode: true },
  })
  let result
  try {
    const core = await server.ssrLoadModule('/sceneOptimizer.ts')
    result = core.buildOptimizedScenePackage(input, { cellSizeMeters })
  } finally {
    await server.close()
  }
  await mkdir(path.dirname(outputPath), { recursive: true })
  await mkdir(path.dirname(reportPath), { recursive: true })
  await writeFile(outputPath, result.bytes)
  const report = {
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - startedAt,
    input: resolvedInput,
    inputBytes: input.byteLength,
    output: outputPath,
    outputBytes: result.bytes.byteLength,
    packageId: result.manifest.packageId,
    diagnostics: result.diagnostics,
    regions: result.manifest.regions.map((region) => ({
      id: region.id,
      neighbors: region.neighborIds.length,
      drawGroups: region.staticDrawGroupIds.length,
      dynamicNodes: region.dynamicNodeIds.length,
      resources: region.resourceIds.length,
      estimatedResourceBytes: region.estimatedResourceBytes,
    })),
  }
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`)
  process.stdout.write(`${JSON.stringify({
    output: outputPath,
    report: reportPath,
    packageId: result.manifest.packageId,
    inputBytes: input.byteLength,
    outputBytes: result.bytes.byteLength,
    diagnostics: result.diagnostics,
  }, null, 2)}\n`)
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
})
