import { expect, test } from "bun:test"
import { messages, viewLabels } from "../src/i18n"

test("en and tr catalogs have identical key sets", () => {
  expect(Object.keys(messages.tr).sort()).toEqual(Object.keys(messages.en).sort())
})

test("viewLabels returns non-empty labels for every key and falls back to English", () => {
  for (const locale of ["en", "tr", "tr-TR", "de-DE"]) {
    for (const value of Object.values(viewLabels(locale))) {
      expect(typeof value).toBe("string")
      expect(value.length).toBeGreaterThan(0)
    }
  }
  expect(viewLabels("de-DE").empty).toBe(messages.en["view.empty"])
  expect(viewLabels("TR").empty).toBe(messages.tr["view.empty"])
})
