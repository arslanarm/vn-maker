import { describe, expect, it } from "vitest";
import { pickerNames } from "./assetNames";

describe("files in the picker", () => {
  it("are listed without their ending, unless two would be called the same", () => {
    const names = pickerNames(["assets/images/roof.png", "assets/images/roof.webp", "assets/images/my.old.hall.png", "assets/images/wave.anim.json"]);
    expect([...names.values()]).toEqual(["roof.png", "roof.webp", "my.old.hall", "wave"]);
  });
});
