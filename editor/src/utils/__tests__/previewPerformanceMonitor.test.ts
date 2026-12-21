import { describe, expect, it } from 'vitest'
import { PreviewPerformanceMonitor } from '@/utils/previewPerformanceMonitor'

describe('PreviewPerformanceMonitor', () => {
  it('records frame and phase timings in a rolling window', () => {
    const monitor = new PreviewPerformanceMonitor()
    monitor.beginFrame(10)
    monitor.setPhase('simulation', 3)
    monitor.endFrame(25)
    monitor.beginFrame(30)
    monitor.setPhase('render', 4)
    monitor.endFrame(35)

    const summary = monitor.getFrameSummary()
    expect(summary.sampleCount).toBe(2)
    expect(summary.frame.avgMs).toBe(10)
    expect(summary.frame.maxMs).toBe(15)
    expect(summary.fps).toBe(100)
    expect(monitor.getPhaseTimes()).toMatchObject({
      simulation: 3,
      render: 4,
    })
  })

  it('clears timing state on reset', () => {
    const monitor = new PreviewPerformanceMonitor()
    monitor.beginFrame(1)
    monitor.setPhase('character', 8)
    monitor.endFrame(20)
    monitor.reset()

    expect(monitor.getFrameSummary().sampleCount).toBe(0)
    expect(monitor.getPhaseTimes().character).toBe(0)
  })

  it('counts frames over the long-frame threshold', () => {
    const monitor = new PreviewPerformanceMonitor()
    monitor.beginFrame(1)
    monitor.endFrame(61)

    expect(monitor.getFrameSummary().frame.longFrameCount).toBe(1)
  })

  it('separates presented frame cadence from main-thread work time', () => {
    const monitor = new PreviewPerformanceMonitor()
    monitor.beginFrame(100, 1000)
    monitor.endFrame(106)
    monitor.beginFrame(120, 1016.67)
    monitor.endFrame(124)
    monitor.beginFrame(140, 1033.34)
    monitor.endFrame(145)

    const work = monitor.getFrameSummary()
    const presentation = monitor.getPresentationSummary()

    expect(work.frame.avgMs).toBeCloseTo(5)
    expect(work.fps).toBeCloseTo(200)
    expect(presentation.sampleCount).toBe(2)
    expect(presentation.interval.avgMs).toBeCloseTo(16.67)
    expect(presentation.fps).toBeCloseTo(60, 1)
  })
})
