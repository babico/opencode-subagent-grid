import { expect, test } from "bun:test"
import { createLatestRunner } from "../src/shared/latest"

test("superseded run is aborted and its late result dropped; only latest publishes", async () => {
  const runner = createLatestRunner()
  let firstSignal: AbortSignal | undefined
  const first = runner.run((signal) => {
    firstSignal = signal
    return new Promise((resolve) => setTimeout(() => resolve("old"), 20))
  })
  const second = runner.run(() => Promise.resolve("new"))
  expect(await second).toBe("new")
  expect(await first).toBeUndefined()
  expect(firstSignal?.aborted).toBe(true)
})

test("cancel drops in-flight result and aborts the signal", async () => {
  const runner = createLatestRunner()
  let signal: AbortSignal | undefined
  const pending = runner.run((local) => {
    signal = local
    return new Promise((resolve) => setTimeout(() => resolve("late"), 10))
  })
  runner.cancel()
  expect(await pending).toBeUndefined()
  expect(signal?.aborted).toBe(true)
})

test("current run errors reject; superseded errors are swallowed", async () => {
  const runner = createLatestRunner()
  await expect(runner.run(() => Promise.reject(new Error("boom")))).rejects.toThrow("boom")

  const stale = runner.run(
    (signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")))
      }),
  )
  const fresh = runner.run(() => Promise.resolve(42))
  expect(await fresh).toBe(42)
  expect(await stale).toBeUndefined()
})
