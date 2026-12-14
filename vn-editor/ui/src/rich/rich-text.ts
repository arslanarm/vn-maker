import init, {
  parse_rich_text,
  validate_rich_text,
} from "../wasm/vn_core_wasm.js";
import type { Issue } from "../gen/Issue";

export interface RichSpan {
  start_byte: number;
  end_byte: number;
  start_char: number;
  end_char: number;
}

export interface RichRun {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  color?: string;
  size?: number;
  font?: string;
  shake?: number;
  wave?: number;
  span: RichSpan;
}

export interface RichControl {
  kind: "wait" | "speed";
  value: number;
  char_index: number;
  span: RichSpan;
}

export interface RichTag {
  name: string;
  value?: string;
  closing: boolean;
  span: RichSpan;
}

export interface RichDiagnostic {
  kind: "syntax" | "unknown_tag" | "bad_value";
  reason: string;
  tag?: string;
  value?: string;
  span: RichSpan;
  line: number;
  column: number;
}

export interface RichText {
  runs: RichRun[];
  controls: RichControl[];
  plain_text: string;
  tags: RichTag[];
  diagnostics: RichDiagnostic[];
}

export interface RichIssue {
  kind: Issue["kind"];
  severity: "error";
  message: string;
  params: Record<string, string>;
}

let ready: Promise<unknown> | null = null;

async function ensureWasm() {
  if (!ready) ready = init();
  await ready;
}

export async function parseRichText(text: string): Promise<RichText> {
  await ensureWasm();
  const value = JSON.parse(parse_rich_text(text)) as RichText | { error: string };
  if (value && typeof value === "object" && "error" in value) {
    throw new Error(value.error);
  }
  return value as RichText;
}

export async function validateRichText(
  text: string,
  choice: boolean,
  fontChoices: string[] = [],
): Promise<RichIssue[]> {
  await ensureWasm();
  const value = JSON.parse(validate_rich_text(text, choice, fontChoices)) as
    | RichIssue[]
    | { error: string };
  if (!Array.isArray(value)) throw new Error(value.error ?? "rich text validation failed");
  return value;
}

export function richIssueToIssue(issue: RichIssue, field: string): Issue {
  return {
    severity: issue.severity,
    kind: issue.kind,
    field,
    message: issue.message,
    params: issue.params,
  } as Issue;
}
