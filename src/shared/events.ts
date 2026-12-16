export const FAMILY_EVENTS: ReadonlySet<string> = new Set([
  "session.created",
  "session.deleted",
  "session.archived",
  "session.unarchived",
  "session.moved",
  "session.renamed",
  "session.forked",
])

export const CONTENT_EVENT =
  /^session\.(step|text|tool|compaction|reasoning|message|revert)\./

export function isFamilyEvent(type: string): boolean {
  return FAMILY_EVENTS.has(type)
}

export function isContentEvent(type: string): boolean {
  return CONTENT_EVENT.test(type)
}
