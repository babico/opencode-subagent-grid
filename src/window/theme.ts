export type ThemeStyleSource = {
  readonly textContent?: string | null
  readonly plugin?: string | null
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function themeSelectorPattern(themeId: string): RegExp {
  const id = escapeRegExp(themeId)
  return new RegExp(`data-theme\\s*=\\s*(?:"${id}"|'${id}'|${id}(?=[\\s\\])>,]|$))`)
}

export function collectPluginStyles(
  sources: Iterable<ThemeStyleSource>,
  ownPluginId: string,
  themeId: string,
): string[] {
  const activeTheme = typeof themeId === "string" ? themeId.trim() : ""
  if (!activeTheme) return []
  const selector = themeSelectorPattern(activeTheme)
  const styles: string[] = []
  for (const source of sources) {
    if (source.plugin === ownPluginId) continue
    const css = source.textContent ?? ""
    if (!css.trim()) continue
    const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, "")
    if (!selector.test(withoutComments)) continue
    styles.push(css)
  }
  return styles
}

export function composeThemeCss(input: {
  readonly theme: string | null | undefined
  readonly declarations: readonly string[]
  readonly pluginStyles: readonly string[]
}): string {
  const parts: string[] = []
  if (input.theme?.trim()) parts.push(input.theme)
  if (input.declarations.length > 0) parts.push(`:root { ${input.declarations.join(" ")} }`)
  for (const style of input.pluginStyles) {
    if (style.trim()) parts.push(style)
  }
  return parts.join("\n")
}
