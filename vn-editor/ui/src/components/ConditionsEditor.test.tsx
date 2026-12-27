// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Condition } from "../gen/Condition";
import type { Variable } from "../gen/Variable";
import { ConditionsEditor } from "./ConditionsEditor";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

const variables: Variable[] = [
  { id: "found_key", name: "Нашла ключ", kind: "bool", default: false },
  { id: "met_anna", kind: "bool", default: false },
];

function open(condition: Condition) {
  const onChange = vi.fn();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(ConditionsEditor, { variables, condition, onChange })));
  const chosen = [...host.querySelectorAll('[role="radio"][aria-checked="true"]')].map((radio) => radio.textContent);
  return { panel: host, onChange, chosen };
}

describe("ConditionsEditor with a saved yes/no condition", () => {
  it.each([
    ["= no", { variable: "found_key", op: "eq", value: false }, "no"],
    ["= yes", { variable: "found_key", op: "eq", value: true }, "yes"],
    ["≠ yes", { variable: "found_key", op: "ne", value: true }, "no"],
  ] as const)("opens %s as it was saved and writes nothing", (_name, comparison, shown) => {
    const { onChange, chosen } = open({ all: [{ ...comparison }] });
    expect(chosen).toEqual([shown]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("starts at yes only when another variable is chosen", () => {
    const { panel, onChange } = open({ all: [{ variable: "found_key", op: "eq", value: false }] });
    const select = panel.querySelector("select")!;
    act(() => {
      select.value = "met_anna";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange.mock.calls).toEqual([[{ all: [{ variable: "met_anna", op: "eq", value: true }] }]]);
  });
});
