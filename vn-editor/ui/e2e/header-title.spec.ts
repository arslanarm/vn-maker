import { expect, test, type Page } from "@playwright/test";

const rename = (page: Page, title: string) =>
  page.evaluate((next) => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { mutateProject: (fn: (p: any) => any) => void } } }).__VN_EDITOR_STORE__.getState();
    store.mutateProject((project) => ({ ...project, meta: { ...project.meta, title: next } }));
  }, title);

for (const lang of ["en", "ru"] as const) {
  test(`${lang}: a truncated project title in the ru tutorial header shows the full name on hover`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/");
    // The ru tutorial project; in the en run only the editor UI switches to English.
    await page.getByTestId("language-switch").selectOption("ru");
    await page.getByTestId("welcome-start-tutorial").click();
    const title = page.getByTestId("project-title");
    await expect(title).toBeVisible();
    if (lang === "en") await page.getByTestId("language-switch").selectOption("en");

    await expect(title).toHaveText("Ваша первая новелла");
    await expect.poll(() => title.evaluate((n) => n.scrollWidth > n.clientWidth)).toBe(true);
    await expect(title).toHaveAttribute("title", "Ваша первая новелла");
    await expect(page.getByRole("heading", { level: 1, name: "Ваша первая новелла" })).toBeVisible();
    await title.hover();
    await expect(title).toHaveAttribute("title", "Ваша первая новелла");
    // The keyboard reaches it as the project menu's button, under its full name.
    await expect(page.getByTestId("project-menu-button")).toHaveAccessibleName("Ваша первая новелла");
    // The layout is unchanged: the header title keeps its ellipsis box.
    expect(await title.evaluate((n) => getComputedStyle(n).textOverflow)).toBe("ellipsis");

    // When the name fits, no hover tooltip is added.
    await rename(page, "VN");
    await expect(title).toHaveText("VN");
    await expect.poll(() => title.evaluate((n) => n.scrollWidth <= n.clientWidth)).toBe(true);
    await expect(title).not.toHaveAttribute("title", /.+/);
  });
}
