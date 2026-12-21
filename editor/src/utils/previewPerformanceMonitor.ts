import type {
  HarmonyPreviewFrameTimingSummary,
} from '@schema/editorAgentProtocol'

export type PreviewPerformancePhase =
  | 'simulation'
  | 'component'
  | 'character'
  | 'animation'
  | 'footIK'
  | 'cameraSystems'
  | 'signboardSync'
  | 'physicsStep'
  | 'renderOptimization'
  | 'render'

const FRAME_SAMPLE_CAPACITY = 120
const LONG_FRAME_THRESHOLD_MS = 50

function summarize(values: number[]): HarmonyPreviewFrameTimingSummary {
  if (!values.length) {
    return {
      avgMs: 0,
      p50Ms: 0,
      p95Ms: 0,
      maxMs: 0,
      longFrameCount: 0,
    }
  }
  const sorted = [...values].sort((left, right) => left - right)
  const pick = (percentile: number): number => (
    sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * percentile)))] ?? 0
  )
  const sum = values.reduce((total, value) => total + value, 0)
  return {
    avgMs: sum / values.length,
    p50Ms: pick(0.5),
    p95Ms: pick(0.95),
    maxMs: sorted[sorted.length - 1] ?? 0,
    longFrameCount: values.filter((value) => value > LONG_FRAME_THRESHOLD_MS).length,
  }
}

export class PreviewPerformanceMonitor {
  private readonly frameTimes = new Float64Array(FRAME_SAMPLE_CAPACITY)
  private readonly presentationIntervals = new Float64Array(FRAME_SAMPLE_CAPACITY)
  private readonly phaseTimes: Record<PreviewPerformancePhase, number> = {
    simulation: 0,
    component: 0,
    character: 0,
    animation: 0,
    footIK: 0,
    cameraSystems: 0,
    signboardSync: 0,
    physicsStep: 0,
    renderOptimization: 0,
    render: 0,
  }
  private frameCursor = 0
  private frameCount = 0
  private intervalCursor = 0
  private intervalCount = 0
  private frameStartedAt = 0
  private lastPresentationTimestampMs = 0
  private lastFrameMs = 0

  beginFrame(
    nowMs = performance.now(),
    presentationTimestampMs = nowMs,
  ): void {
    this.frameStartedAt = nowMs
    if (
      this.lastPresentationTimestampMs > 0
      && Number.isFinite(presentationTimestampMs)
      && presentationTimestampMs >= this.lastPresentationTimestampMs
    ) {
      this.presentationIntervals[this.intervalCursor] = (
        presentationTimestampMs - this.lastPresentationTimestampMs
      )
      this.intervalCursor = (this.intervalCursor + 1) % FRAME_SAMPLE_CAPACITY
      this.intervalCount = Math.min(FRAME_SAMPLE_CAPACITY, this.intervalCount + 1)
    }
    if (Number.isFinite(presentationTimestampMs)) {
      this.lastPresentationTimestampMs = presentationTimestampMs
    }
  }

  endFrame(nowMs = performance.now()): number {
    if (!(this.frameStartedAt > 0) || !Number.isFinite(nowMs)) {
      return 0
    }
    this.lastFrameMs = Math.max(0, nowMs - this.frameStartedAt)
    this.frameTimes[this.frameCursor] = this.lastFrameMs
    this.frameCursor = (this.frameCursor + 1) % FRAME_SAMPLE_CAPACITY
    this.frameCount = Math.min(FRAME_SAMPLE_CAPACITY, this.frameCount + 1)
    return this.lastFrameMs
  }

  setPhase(phase: PreviewPerformancePhase, durationMs: number): void {
    this.phaseTimes[phase] = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0
  }

  reset(): void {
    this.frameTimes.fill(0)
    this.presentationIntervals.fill(0)
    this.frameCursor = 0
    this.frameCount = 0
    this.intervalCursor = 0
    this.intervalCount = 0
    this.frameStartedAt = 0
    this.lastPresentationTimestampMs = 0
    this.lastFrameMs = 0
    for (const phase of Object.keys(this.phaseTimes) as PreviewPerformancePhase[]) {
      this.phaseTimes[phase] = 0
    }
  }

  getFrameSummary(): {
    sampleCount: number
    fps: number
    lastFrameMs: number
    frame: HarmonyPreviewFrameTimingSummary
  } {
    const samples: number[] = []
    for (let index = 0; index < this.frameCount; index += 1) {
      samples.push(this.frameTimes[index] ?? 0)
    }
    const frame = summarize(samples)
    return {
      sampleCount: this.frameCount,
      fps: frame.avgMs > 0 ? 1000 / frame.avgMs : 0,
      lastFrameMs: this.lastFrameMs,
      frame,
    }
  }

  getPhaseTimes(): Record<PreviewPerformancePhase, number> {
    return { ...this.phaseTimes }
  }

  getPresentationSummary(): {
    sampleCount: number
    fps: number
    interval: HarmonyPreviewFrameTimingSummary
  } {
    const samples: number[] = []
    for (let index = 0; index < this.intervalCount; index += 1) {
      samples.push(this.presentationIntervals[index] ?? 0)
    }
    const interval = summarize(samples)
    return {
      sampleCount: this.intervalCount,
      fps: interval.avgMs > 0 ? 1000 / interval.avgMs : 0,
      interval,
    }
  }
}
