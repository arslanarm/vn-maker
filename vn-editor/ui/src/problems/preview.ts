import type { Issue } from "../gen/Issue";

/** Whether an issue stops the editor's preview from building a frame. An
 * empty hotspots step is skipped in the preview; export still refuses it. */
export function issueBlocksPreview(issue: Pick<Issue, "kind" | "reason">): boolean {
  return !(issue.kind === "hotspot_invalid" && issue.reason === "empty_hotspots");
}
