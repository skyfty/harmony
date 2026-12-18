export async function runWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => void | Promise<void>,
): Promise<void> {
  if (!items.length) {
    return
  }
  const workerCount = Math.max(1, Math.min(items.length, Math.floor(concurrency) || 1))
  let nextIndex = 0
  let stopped = false
  const runWorker = async (): Promise<void> => {
    while (!stopped) {
      const index = nextIndex
      nextIndex += 1
      if (index >= items.length) {
        return
      }
      try {
        await worker(items[index], index)
      } catch (error) {
        stopped = true
        throw error
      }
    }
  }
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()))
}
