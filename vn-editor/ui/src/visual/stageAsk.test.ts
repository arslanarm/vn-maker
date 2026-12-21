import { describe, expect, it } from "vitest";
import { askAction } from "./stageAsk";

const line = { scene: "welcome", stepId: "intro_line", answer: null };
const answer = { scene: "workshop", stepId: "branch", answer: 1 };

describe("Show me asks the stage to type (QA M1)", () => {
  it("types the asked line once the stage is live on its moment and shows it", () => {
    const hits = [{ id: "game.background" }, { id: "game.dialogue.text", step_id: "intro_line" }];
    expect(askAction(line, { scene: "welcome", stepId: "intro_line", live: true, hits })).toEqual({ select: "game.dialogue.text", line: "intro_line" });
    // Not yet: still, another moment or scene, or the words of another line.
    expect(askAction(line, { scene: "welcome", stepId: "intro_line", live: false, hits })).toBeNull();
    expect(askAction(line, { scene: "welcome", stepId: "bg", live: true, hits })).toBeNull();
    expect(askAction(line, { scene: "workshop", stepId: "intro_line", live: true, hits })).toBeNull();
    expect(askAction(line, { scene: "welcome", stepId: "intro_line", live: true, hits: [{ id: "game.dialogue.text", step_id: "other" }] })).toBeNull();
    expect(askAction(null, { scene: "welcome", stepId: "intro_line", live: true, hits })).toBeNull();
  });

  it("types the asked answer once its button is on the stage", () => {
    const hits = [{ id: "game.choices" }, { id: "game.choice.0" }, { id: "game.choice.1" }];
    expect(askAction(answer, { scene: "workshop", stepId: "branch", live: true, hits })).toEqual({ select: "game.choice.1", answer: 1, fresh: false });
    // A new choice (QA P2-8): its default word is selected.
    expect(askAction({ ...answer, fresh: true }, { scene: "workshop", stepId: "branch", live: true, hits })).toEqual({ select: "game.choice.1", answer: 1, fresh: true });
    expect(askAction(answer, { scene: "workshop", stepId: "branch", live: true, hits: hits.slice(0, 2) })).toBeNull();
  });
});
