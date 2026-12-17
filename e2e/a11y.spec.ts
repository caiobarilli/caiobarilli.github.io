import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { locales, routes } from "./pages";

// WCAG 2.2 A and AA, checked on every page of the static export in the active Light Mode.
const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.describe("accessibility, light theme", () => {
  test.skip(({ isMobile }) => isMobile, "the desktop run covers the same markup");

  for (const locale of locales) {
    test(`every ${locale} page has no WCAG A/AA violations`, async ({ page }) => {
      // One axe pass per page adds up past the default 30 s when the whole suite runs in parallel.
      test.setTimeout(120_000);
      await page.addInitScript(() => localStorage.setItem("cb-theme", "dark"));
      for (const route of routes) {
        await page.goto(`/${locale}/${route}`);
        await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
        const { violations, passes } = await new AxeBuilder({ page }).withTags(tags).analyze();
        expect(passes.length, "axe evaluated rules").toBeGreaterThan(10);
        const summary = violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0]?.target.join(" ")}`);
        expect(summary, `/${locale}/${route}`).toEqual([]);
      }
    });

    test(`${locale} interactive resume tablet dialog has no WCAG A/AA violations`, async ({ page }) => {
      await page.goto(`/${locale}/`);
      const tabletBtn = page.locator('button[data-garden-tablet="true"]');
      const box = await tabletBtn.boundingBox();
      expect(box).not.toBeNull();
      await page.mouse.click(box!.x + box!.width * 0.5, box!.y + box!.height * 0.5);
      await expect(page.getByTestId("resume-tablet-dialog")).toBeVisible();
      const { violations, passes } = await new AxeBuilder({ page }).withTags(tags).analyze();
      expect(passes.length, "axe evaluated rules").toBeGreaterThan(10);
      const summary = violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0]?.target.join(" ")}`);
      expect(summary, `/${locale}/ tablet dialog`).toEqual([]);
    });
  }
});
