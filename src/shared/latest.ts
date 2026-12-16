export type LatestRunner = {
  run<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T | undefined>
  cancel(): void
}

export function createLatestRunner(): LatestRunner {
  let generation = 0
  let controller: AbortController | undefined

  return {
    run<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T | undefined> {
      controller?.abort()
      const mine = ++generation
      const local = new AbortController()
      controller = local
      let started: Promise<T>
      try {
        started = Promise.resolve(fn(local.signal))
      } catch (error) {
        started = Promise.reject(error)
      }
      return started
        .then((value) => (mine === generation && !local.signal.aborted ? value : undefined))
        .catch((error) => {
          if (mine !== generation || local.signal.aborted) return undefined
          throw error
        })
    },
    cancel() {
      generation++
      controller?.abort()
      controller = undefined
    },
  }
}
