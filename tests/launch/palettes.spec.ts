import { test, expect } from "./fixtures";

test("@smoke saving in a second tab keeps both custom palettes", async ({ page, context }) => {
  const other = await context.newPage();
  await other.route("https://**/*", route => route.abort());
  for (const tab of [page, other]) {
    await tab.goto("/");
    await tab.getByRole("button", { name: /Seed & Palette/ }).click();
    await tab.getByRole("button", { name: "New palette" }).click();
  }

  for (const [tab, name] of [[page, "Dusk"], [other, "Dawn"]] as const) {
    await tab.getByPlaceholder("Custom palette").fill(name);
    await tab.getByRole("button", { name: "Save", exact: true }).click();
  }

  const names = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("strata-custom-palettes") ?? "{}");
    return Object.values<{ name: string }>(saved).map(entry => entry.name);
  });
  expect(names.sort()).toEqual(["Dawn", "Dusk"]);
});
