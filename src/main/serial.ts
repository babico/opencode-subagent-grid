export type Serial = {
  run<T>(fn: () => Promise<T>): Promise<T>
}

export function createSerial(): Serial {
  let tail: Promise<unknown> = Promise.resolve()

  return {
    run<T>(fn: () => Promise<T>): Promise<T> {
      const run = tail.then(
        () => fn(),
        () => fn(),
      )
      tail = run.then(
        () => undefined,
        () => undefined,
      )
      return run
    },
  }
}
