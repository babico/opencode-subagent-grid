import { expect, test } from "bun:test"
import { createSerial } from "../src/main/serial"

async function flush(rounds = 10): Promise<void> {
  for (let i = 0; i < rounds; i++) await Promise.resolve()
}

test("serial: runs requested tasks strictly in call order, one at a time, returning each result", async () => {
  const serial = createSerial()
  const events: string[] = []
  const releases: Array<() => void> = []
  let active = 0
  let maxActive = 0

  const task = (name: string, value: number) =>
    serial.run(async () => {
      active++
      maxActive = Math.max(maxActive, active)
      events.push(`start:${name}`)
      await new Promise<void>((resolve) => releases.push(resolve))
      events.push(`end:${name}`)
      active--
      return value
    })

  const p1 = task("a", 1)
  const p2 = task("b", 2)
  const p3 = task("c", 3)

  await flush()
  expect(events).toEqual(["start:a"])
  expect(active).toBe(1)

  releases.shift()!()
  await flush()
  expect(events).toEqual(["start:a", "end:a", "start:b"])
  expect(active).toBe(1)

  releases.shift()!()
  await flush()
  expect(events).toEqual(["start:a", "end:a", "start:b", "end:b", "start:c"])
  expect(active).toBe(1)

  releases.shift()!()
  await flush()
  expect(events).toEqual(["start:a", "end:a", "start:b", "end:b", "start:c", "end:c"])
  expect(active).toBe(0)

  expect(await Promise.all([p1, p2, p3])).toEqual([1, 2, 3])
  expect(maxActive).toBe(1)
})

test("serial: a rejected task does not block later tasks and each caller gets its own outcome", async () => {
  const serial = createSerial()
  const order: string[] = []

  const p1 = serial.run(async () => {
    order.push("one")
    await Promise.resolve()
    throw new Error("boom")
  })
  const p2 = serial.run(async () => {
    order.push("two")
    return "ok"
  })
  const p3 = serial.run(async () => {
    order.push("three")
    return 3
  })

  await expect(p1).rejects.toThrow("boom")
  expect(await p2).toBe("ok")
  expect(await p3).toBe(3)
  expect(order).toEqual(["one", "two", "three"])
})
