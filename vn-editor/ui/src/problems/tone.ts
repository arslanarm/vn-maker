/** The colour of every problem badge, by the gravest problem it counts: red
 * with an error, amber when all of them are only worth a look, none for none
 * (#9efjegsa). The colours stand in styles.css as `.of-error`, `.of-warning`. */
export type ProblemTone = "error" | "warning";

export function problemTone(issues: readonly { severity: string }[]): ProblemTone | null {
  if (issues.length === 0) return null;
  return issues.some((issue) => issue.severity === "error") ? "error" : "warning";
}
