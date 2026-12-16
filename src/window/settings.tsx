import type { SetupContext } from "@opencode/plugin/gui"
import type { definition } from "../definition"
import { normalizeSettings } from "../shared/settings"
import type { GridSettings } from "../shared/types"

export function SubagentGridSettings(props: { ctx: SetupContext<typeof definition> }) {
  const ctx = props.ctx
  const ui = ctx.ui
  const settings = () => normalizeSettings(ctx.stores.settings.value)
  const update = (patch: Partial<GridSettings>) => {
    ctx.stores.settings.set({ ...settings(), ...patch })
  }

  const maxColumnOptions = ["1", "2", "3", "4"].map((value) => ({ value, label: value }))

  const minPaneOptions = () => {
    const base = [160, 200, 240, 320, 400]
    const current = settings().minPaneWidth
    const values = base.includes(current) ? base : [...base, current].sort((a, b) => a - b)
    return values.map((value) => ({ value: String(value), label: `${value} px` }))
  }

  return (
    <ui.SettingsLayout title={ctx.t("settings.title")} description={ctx.t("settings.description")}>
      <ui.SettingsSection title={ctx.t("settings.section.content")}>
        <ui.SettingsRow
          id="osg-show-idle"
          title={ctx.t("settings.showIdle.title")}
          description={ctx.t("settings.showIdle.description")}
        >
          <ui.Switch
            label={ctx.t("settings.showIdle.title")}
            hideLabel
            checked={settings().showIdleSubagents}
            onChange={(checked) => update({ showIdleSubagents: checked })}
          />
        </ui.SettingsRow>
        <ui.SettingsRow
          id="osg-verbose"
          title={ctx.t("settings.verbose.title")}
          description={ctx.t("settings.verbose.description")}
        >
          <ui.Switch
            label={ctx.t("settings.verbose.title")}
            hideLabel
            checked={settings().verbose}
            onChange={(checked) => update({ verbose: checked })}
          />
        </ui.SettingsRow>
      </ui.SettingsSection>
      <ui.SettingsSection title={ctx.t("settings.section.layout")}>
        <ui.SettingsRow
          id="osg-max-columns"
          title={ctx.t("settings.maxColumns.title")}
          description={ctx.t("settings.maxColumns.description")}
        >
          <ui.Select
            label={ctx.t("settings.maxColumns.title")}
            options={maxColumnOptions}
            value={String(settings().maxColumns)}
            onChange={(value) => update({ maxColumns: Number(value) })}
          />
        </ui.SettingsRow>
        <ui.SettingsRow
          id="osg-min-pane-width"
          title={ctx.t("settings.minPaneWidth.title")}
          description={ctx.t("settings.minPaneWidth.description")}
        >
          <ui.Select
            label={ctx.t("settings.minPaneWidth.title")}
            options={minPaneOptions()}
            value={String(settings().minPaneWidth)}
            onChange={(value) => update({ minPaneWidth: Number(value) })}
          />
        </ui.SettingsRow>
      </ui.SettingsSection>
    </ui.SettingsLayout>
  )
}
