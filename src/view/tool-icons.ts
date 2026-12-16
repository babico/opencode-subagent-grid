export type ToolIconKind = "terminal" | "file" | "edit" | "search" | "web" | "agent" | "todo" | "tool"

export function toolIconKind(name: string): ToolIconKind {
  const lower = name.toLowerCase()
  if (/(todo|plan)/.test(lower)) return "todo"
  if (/(bash|shell|sh|exec|command|terminal)/.test(lower)) return "terminal"
  if (/(read|cat|view|file)/.test(lower)) return "file"
  if (/(write|edit|patch|replace)/.test(lower)) return "edit"
  if (/(glob|grep|search|find|list)/.test(lower)) return "search"
  if (/(web|fetch|browse|http|url)/.test(lower)) return "web"
  if (/(task|agent|subagent|skill)/.test(lower)) return "agent"
  return "tool"
}
