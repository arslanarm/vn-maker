import type { Issue } from "../gen/Issue";
import { t } from "../i18n";
import type { Theme } from "../theme/defaults";
import {
  BUILTIN_OPTION_SETTINGS,
  addOptionGroup,
  addOptionSetting,
  addOptionTab,
  availableOptionSettings,
  moveOptionGroup,
  moveOptionSetting,
  moveOptionTab,
  optionsForEditing,
  removeOptionGroup,
  removeOptionSetting,
  removeOptionTab,
  updateOptionGroup,
  updateOptionTab,
  useDefaultOptions,
  type OptionGroup,
  type OptionsLayout,
  type OptionTab,
} from "../theme/designMapping";
import { ThemeIssues } from "./ThemeIssues";

function MoveButtons({
  index,
  count,
  label,
  onMove,
}: {
  index: number;
  count: number;
  label: string;
  onMove: (from: number, to: number) => void;
}) {
  return (
    <span className="theme-move">
      <button
        type="button"
        className="icon"
        disabled={index === 0}
        title={t("design.moveUp")}
        aria-label={`${t("design.moveUp")}: ${label}`}
        data-move="up"
        onClick={() => onMove(index, index - 1)}
      >
        ↑
      </button>
      <button
        type="button"
        className="icon"
        disabled={index >= count - 1}
        title={t("design.moveDown")}
        aria-label={`${t("design.moveDown")}: ${label}`}
        data-move="down"
        onClick={() => onMove(index, index + 1)}
      >
        ↓
      </button>
    </span>
  );
}

export function OptionsEditor({
  theme,
  issues,
  onChange,
  onPreview,
}: {
  theme: Theme;
  issues: Issue[];
  onChange: (path: string, value: unknown) => void;
  onPreview: () => void;
}) {
  const { options, custom } = optionsForEditing(theme);

  const change = (next: OptionsLayout) => {
    onChange("options", next);
    onPreview();
  };
  const update = (fn: (current: OptionsLayout) => OptionsLayout) => change(fn(options));

  const tabLabel = (tab: OptionTab, index: number) => tab.id || `#${index + 1}`;
  const groupLabel = (group: OptionGroup, index: number) => group.id || `#${index + 1}`;

  return (
    <div className="theme-subgroup design-block" data-design-block="options">
      <div className="row spread">
        <span className="theme-subtitle">{t("design.options.title")}</span>
        <div className="row">
          <button
            type="button"
            className="small"
            data-design-action="use-default-options"
            onClick={() => {
              onChange("options", useDefaultOptions(theme).options ?? null);
              onPreview();
            }}
          >
            {t("design.options.useDefault")}
          </button>
        </div>
      </div>
      <p className="muted">
        {custom ? t("design.options.customHint") : t("design.options.defaultHint")}
      </p>
      <ThemeIssues issues={issues} field="options" />

      <div className="design-row">
        <label className="theme-field" data-theme-path="options.tabs.orientation">
          <span>{t("design.options.orientation")}</span>
          <select
            value={options.tabs.orientation}
            onChange={(event) =>
              update((current) => ({
                ...current,
                tabs: { ...current.tabs, orientation: event.target.value as "horizontal" | "vertical" },
              }))
            }
          >
            <option value="horizontal">{t("design.options.orientation.horizontal")}</option>
            <option value="vertical">{t("design.options.orientation.vertical")}</option>
          </select>
        </label>
        <label className="theme-field">
          <span>{t("design.options.style")}</span>
          <select
            value={options.tabs.style.variant}
            onChange={(event) =>
              update((current) => ({
                ...current,
                tabs: {
                  ...current.tabs,
                  style: { ...current.tabs.style, variant: event.target.value as "box" | "text" | "image" },
                },
              }))
            }
          >
            <option value="box">{t("design.options.style.box")}</option>
            <option value="text">{t("design.options.style.text")}</option>
            <option value="image">{t("design.options.style.image")}</option>
          </select>
        </label>
        <label className="theme-field">
          <span>{t("design.options.gap")}</span>
          <input
            type="number"
            min={0}
            max={80}
            step={1}
            value={Number(options.tabs.gap)}
            onChange={(event) =>
              update((current) => ({
                ...current,
                tabs: { ...current.tabs, gap: Number(event.target.value) || 0 },
              }))
            }
          />
        </label>
      </div>

      <div className="design-list">
        <div className="row spread">
          <strong>{t("design.options.tabs")}</strong>
          <button
            type="button"
            className="small"
            data-design-action="add-option-tab"
            onClick={() => update(addOptionTab)}
          >
            {t("design.options.addTab")}
          </button>
        </div>
        {options.tabs.items.map((tab, index) => (
          <div className="design-item" key={index} data-options-tab={index}>
            <div className="row spread">
              <strong>{t("design.options.tab", { number: index + 1 })}</strong>
              <div className="row">
                <MoveButtons
                  index={index}
                  count={options.tabs.items.length}
                  label={tabLabel(tab, index)}
                  onMove={(from, to) => update((current) => moveOptionTab(current, from, to))}
                />
                <button
                  type="button"
                  className="small danger"
                  onClick={() => update((current) => removeOptionTab(current, index))}
                >
                  {t("design.remove")}
                </button>
              </div>
            </div>
            <div className="design-grid">
              <label className="theme-field">
                <span>{t("design.options.tabId")}</span>
                <input
                  value={tab.id}
                  data-options-field="tab-id"
                  onChange={(event) =>
                    update((current) => updateOptionTab(current, index, { id: event.target.value }))
                  }
                />
              </label>
              <label className="theme-field">
                <span>{t("design.options.labelKey")}</span>
                <input
                  value={tab.label_key}
                  data-options-field="label-key"
                  list="options-label-keys"
                  onChange={(event) =>
                    update((current) =>
                      updateOptionTab(current, index, { label_key: event.target.value }),
                    )
                  }
                />
              </label>
            </div>
            <ThemeIssues issues={issues} field={`options.tabs.items[${index}]`} />
          </div>
        ))}
        <datalist id="options-label-keys">
          <option value="options.tab.toggle" />
          <option value="options.tab.text" />
          <option value="options.tab.volume" />
        </datalist>
      </div>

      <div className="design-list">
        <div className="row spread">
          <strong>{t("design.options.groups")}</strong>
          <button
            type="button"
            className="small"
            data-design-action="add-option-group"
            onClick={() => update(addOptionGroup)}
          >
            {t("design.options.addGroup")}
          </button>
        </div>
        {options.groups.length === 0 && <p className="muted">{t("design.options.emptyGroups")}</p>}
        {options.groups.map((group, index) => {
          const available = availableOptionSettings(options, index);
          return (
            <div className="design-item" key={index} data-options-group={index}>
              <div className="row spread">
                <strong>{t("design.options.group", { number: index + 1 })}</strong>
                <div className="row">
                  <MoveButtons
                    index={index}
                    count={options.groups.length}
                    label={groupLabel(group, index)}
                    onMove={(from, to) => update((current) => moveOptionGroup(current, from, to))}
                  />
                  <button
                    type="button"
                    className="small danger"
                    onClick={() => update((current) => removeOptionGroup(current, index))}
                  >
                    {t("design.remove")}
                  </button>
                </div>
              </div>
              <div className="design-grid">
                <label className="theme-field">
                  <span>{t("design.options.groupId")}</span>
                  <input
                    value={group.id}
                    data-options-field="group-id"
                    onChange={(event) =>
                      update((current) =>
                        updateOptionGroup(current, index, { id: event.target.value }),
                      )
                    }
                  />
                </label>
                <label className="theme-field">
                  <span>{t("design.options.groupTab")}</span>
                  <select
                    value={group.tab}
                    data-options-field="group-tab"
                    onChange={(event) =>
                      update((current) =>
                        updateOptionGroup(current, index, { tab: event.target.value }),
                      )
                    }
                  >
                    <option value="">{t("design.options.chooseTab")}</option>
                    {options.tabs.items.map((tab) => (
                      <option key={tab.id} value={tab.id}>
                        {tab.id}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="theme-field">
                  <span>{t("design.options.titleKey")}</span>
                  <input
                    value={group.title_key}
                    data-options-field="title-key"
                    onChange={(event) =>
                      update((current) =>
                        updateOptionGroup(current, index, { title_key: event.target.value }),
                      )
                    }
                  />
                </label>
                <label className="theme-field">
                  <span>{t("design.options.column")}</span>
                  <select
                    value={group.column}
                    onChange={(event) =>
                      update((current) =>
                        updateOptionGroup(current, index, { column: Number(event.target.value) }),
                      )
                    }
                  >
                    <option value={0}>{t("design.options.column.left")}</option>
                    <option value={1}>{t("design.options.column.right")}</option>
                  </select>
                </label>
              </div>
              <div className="design-setting-list">
                <span className="muted">{t("design.options.settings")}</span>
                {group.items.length === 0 && <p className="muted">{t("design.options.noSettings")}</p>}
                {group.items.map((setting, itemIndex) => (
                  <div className="design-setting" key={setting} data-option-setting={setting}>
                    <span>{t(`design.setting.${setting}` as Parameters<typeof t>[0])}</span>
                    <MoveButtons
                      index={itemIndex}
                      count={group.items.length}
                      label={setting}
                      onMove={(from, to) =>
                        update((current) => moveOptionSetting(current, index, from, to))
                      }
                    />
                    <button
                      type="button"
                      className="icon danger"
                      title={t("design.remove")}
                      aria-label={`${t("design.remove")}: ${setting}`}
                      onClick={() =>
                        update((current) => removeOptionSetting(current, index, itemIndex))
                      }
                    >
                      ×
                    </button>
                  </div>
                ))}
                <div className="row">
                  <select
                    aria-label={t("design.options.addSettingLabel")}
                    data-options-setting-picker={index}
                    value=""
                    disabled={available.length === 0}
                    onChange={(event) => {
                      const setting = event.target.value;
                      if (!setting) return;
                      update((current) => addOptionSetting(current, index, setting));
                      event.target.value = "";
                    }}
                  >
                    <option value="">
                      {available.length === 0
                        ? t("design.options.allSettingsUsed")
                        : t("design.options.pickSetting")}
                    </option>
                    {available.map((setting) => (
                      <option key={setting} value={setting}>
                        {t(`design.setting.${setting}` as Parameters<typeof t>[0])}
                      </option>
                    ))}
                  </select>
                  <span className="muted">
                    {t("design.options.remaining", { count: available.length })}
                  </span>
                </div>
              </div>
              <ThemeIssues issues={issues} field={`options.groups[${index}]`} />
            </div>
          );
        })}
        <p className="muted">{t("design.options.omitHint")}</p>
      </div>
      <span className="muted">{t("design.options.builtinHint", { count: BUILTIN_OPTION_SETTINGS.length })}</span>
    </div>
  );
}
