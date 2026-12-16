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

export function ToolIcon(props: { name: string }) {
  const kind = () => toolIconKind(props.name)
  return (
    <svg
      class="osg-tool-svg"
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      stroke-width="1.4"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {kind() === "terminal" ? (
        <>
          <rect x="2" y="3" width="12" height="10" rx="1.5" />
          <path d="M4.5 6.5 6.5 8l-2 1.5M8 9.5h3.5" />
        </>
      ) : kind() === "file" ? (
        <>
          <path d="M4 2.5h5l3 3v8H4z" />
          <path d="M9 2.5v3h3M6 8.5h4M6 10.5h4" />
        </>
      ) : kind() === "edit" ? (
        <>
          <path d="M3 13l.7-3 6.6-6.6 2.3 2.3L6 12.3z" />
          <path d="M9.5 4.2 11.8 6.5" />
        </>
      ) : kind() === "search" ? (
        <>
          <circle cx="7" cy="7" r="3.8" />
          <path d="M10 10l3.5 3.5" />
        </>
      ) : kind() === "web" ? (
        <>
          <circle cx="8" cy="8" r="5.5" />
          <path d="M2.5 8h11M8 2.5c2 1.7 2 9.3 0 11M8 2.5c-2 1.7-2 9.3 0 11" />
        </>
      ) : kind() === "agent" ? (
        <>
          <circle cx="8" cy="5" r="2.2" />
          <path d="M4 13c0-2.2 1.8-3.5 4-3.5s4 1.3 4 3.5" />
        </>
      ) : kind() === "todo" ? (
        <>
          <path d="M3 5l1.2 1.2L6.5 3.8M8 5h5M3 10.5l1.2 1.2 2.3-2.4M8 10.5h5" />
        </>
      ) : (
        <>
          <path d="M10.5 2.8a3.2 3.2 0 0 0-4 4L3 10.3a1.4 1.4 0 0 0 2 2l3.5-3.5a3.2 3.2 0 0 0 4-4l-1.9 1.9-1.7-1.7z" />
        </>
      )}
    </svg>
  )
}
