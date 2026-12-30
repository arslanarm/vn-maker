import { expect, it } from "vitest";
import { folderName, recentsToOffer } from "./recents";

const entry = (path: string, title: string) => ({ path, title, last_opened: 1 });

it("offers the last five projects without the open one", () => {
  const recent = ["a", "b", "c", "d", "e", "f", "g"].map((name) => entry(`/p/${name}`, name));
  expect(recentsToOffer(recent, "b", ["/p/b/", null]).map((item) => item.title)).toEqual(["a", "c", "d", "e", "f"]);
  expect(recentsToOffer([entry("/p/a", "a")], "a", ["/p/a"])).toEqual([]);
});

it("tells projects of one name apart, the open one included", () => {
  const recent = [entry("/p/one", "Roof"), entry("/p/two", "Roof"), entry("/p/sea", "Sea"), entry("/p/road", "Road")];
  expect(recentsToOffer(recent, "Road", ["/q/road"]).map((item) => item.sameName)).toEqual([true, true, false, true]);
});

it("names a folder on every system", () => {
  expect(["/home/me/VN-Maker/roof/", "C:\\Users\\me\\roof", "demo"].map(folderName)).toEqual(["roof", "roof", "demo"]);
});
