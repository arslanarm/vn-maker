import type { Issue } from "../gen/Issue";

/** Whether an issue stops the editor's preview from building a frame, as
 * vn-core's `issue_blocks_preview`: a step that is not filled in yet does not;
 * export still refuses it. */
export function issueBlocksPreview(issue: Pick<Issue, "kind" | "reason"> & Partial<Pick<Issue, "field" | "step">>): boolean {
  if (issue.kind === "hotspot_invalid" && issue.reason === "empty_hotspots") return false;
  if (issue.kind === "dead_end" && issue.reason === "unset_target") return false;
  return !(issue.kind === "unknown_variable" && issue.reason === "unset" && issue.step != null && issue.field === "variable");
}
