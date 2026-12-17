import { expect, test } from "bun:test"
import { tileColumns, tileRows } from "../src/shared/tiling"

test("exact square breakpoints with roomy width", () => {
  expect([1, 2, 3, 4, 5, 9, 10, 13].map((n) => tileColumns(n, 1400))).toEqual([1, 2, 2, 2, 3, 3, 4, 4])
})

test("tileColumns accounts for inter-pane gaps when enforcing minPaneWidth", () => {
  expect(tileColumns(16, 1600, 400, 4, 0)).toBe(4)
  expect(tileColumns(16, 1600, 400, 4, 8)).toBe(3)
  expect(tileRows(16, 1600, 400, 4, 8)).toEqual([3, 3, 3, 3, 2, 2])
})

test("narrow/zero width falls back to one column", () => {
  expect(tileColumns(5, 0)).toBe(1)
  expect(tileColumns(5, 100)).toBe(1)
  expect(tileColumns(5, 500)).toBe(2)
  expect(tileColumns(16, 2000)).toBe(4)
  expect(tileColumns(0, 1000)).toBe(1)
})

test("respects custom settings bounds and treats invalid maxColumns consistently", () => {
  expect(tileColumns(5, 1400, 240, 2)).toBe(2)
  expect(tileColumns(5, 1400, 400, 4)).toBe(3)
  expect(tileColumns(5, 500, 400, 4)).toBe(1)
  expect(tileColumns(5, 1400, 0, 4)).toBe(3)
  expect(tileColumns(5, 1400, 240, Number.NaN)).toBe(3)
  expect(tileColumns(5, 1400, 240, 0)).toBe(3)
  expect(tileColumns(5, 1400, 240, 1.5)).toBe(1)
})

test("tileRows balances rows with no empty cells", () => {
  expect(tileRows(0, 1400)).toEqual([])
  expect(tileRows(1, 1400)).toEqual([1])
  expect(tileRows(2, 1400)).toEqual([2])
  expect(tileRows(3, 1400)).toEqual([2, 1])
  expect(tileRows(4, 1400)).toEqual([2, 2])
  expect(tileRows(5, 1400)).toEqual([3, 2])
  expect(tileRows(6, 1400)).toEqual([3, 3])
  expect(tileRows(7, 1400)).toEqual([3, 2, 2])
  expect(tileRows(8, 1400)).toEqual([3, 3, 2])
  expect(tileRows(9, 1400)).toEqual([3, 3, 3])
  expect(tileRows(10, 1400)).toEqual([4, 3, 3])
  expect(tileRows(11, 1400)).toEqual([4, 4, 3])
  expect(tileRows(12, 1400)).toEqual([4, 4, 4])
  expect(tileRows(13, 1400)).toEqual([4, 3, 3, 3])
  expect(tileRows(14, 1400)).toEqual([4, 4, 3, 3])
  expect(tileRows(15, 1400)).toEqual([4, 4, 4, 3])
})

test("tileRows adapts to narrow widths and maxColumns", () => {
  expect(tileRows(5, 0)).toEqual([1, 1, 1, 1, 1])
  expect(tileRows(5, 500)).toEqual([2, 2, 1])
  expect(tileRows(5, 1400, 240, 2)).toEqual([2, 2, 1])
  expect(tileRows(3, 1400, 240, 1)).toEqual([1, 1, 1])
  expect(tileRows(5, 1400, 240, 1)).toEqual([1, 1, 1, 1, 1])
})

test("tileRows invariant: rows sum to count and never exceed maxColumns", () => {
  for (const count of [1, 2, 3, 5, 7, 10, 15, 25, 60]) {
    for (const width of [0, 120, 480, 900, 1400, 2000]) {
      for (const minPaneWidth of [120, 240, 480]) {
        for (const maxColumns of [1, 2, 3, 4]) {
          const rows = tileRows(count, width, minPaneWidth, maxColumns)
          expect(rows.reduce((sum, value) => sum + value, 0)).toBe(count)
          expect(rows.every((value) => value >= 1 && value <= maxColumns)).toBe(true)
        }
      }
    }
  }
})
