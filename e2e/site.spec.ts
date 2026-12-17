import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { featured, locales, routes } from "./pages";

test.describe("routing", () => {
  test("the root sends an English browser to /en/", async ({ browser }) => {
    const context = await browser.newContext({ locale: "en-US" });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page).toHaveURL(/\/en\/$/);
    await context.close();
  });

  test("the root sends a Portuguese browser to /pt-br/", async ({ browser }) => {
    const context = await browser.newContext({ locale: "pt-BR" });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page).toHaveURL(/\/pt-br\/$/);
    await context.close();
  });

  for (const locale of locales) {
    test(`every ${locale} page answers 200 with the right lang`, async ({ page }) => {
      for (const route of routes) {
        const response = await page.goto(`/${locale}/${route}`);
        expect(response?.status(), route).toBe(200);
        await expect(page.locator("html")).toHaveAttribute("lang", locale === "en" ? "en" : "pt-BR");
        await expect(page.locator("main h1").first(), route).toBeVisible();
      }
    });
  }

  test("an unknown page shows the 404", async ({ page }) => {
    const response = await page.goto("/en/this-page-does-not-exist/");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  test("an unknown page under /pt-br/ shows the 404 in Portuguese", async ({ page }) => {
    const response = await page.goto("/pt-br/projects/this-page-does-not-exist/");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Página não encontrada" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    await expect(page.getByRole("link", { name: "Voltar ao início" })).toHaveAttribute("href", "/pt-br/");
  });

  test("the 404 has the site header, and its language switch keeps the address", async ({ page }) => {
    await page.goto("/pt-br/projects/this-page-does-not-exist/");
    const header = page.locator("header");
    await expect(header.getByRole("link", { name: /caio\.barilli/ })).toHaveAttribute("href", "/pt-br/");
    await expect(header.getByRole("link", { name: "EN", exact: true })).toHaveAttribute("href", "/en/projects/this-page-does-not-exist/");
  });
});

test.describe("home", () => {
  test("shows the featured projects in the chosen order", async ({ page }) => {
    await page.goto("/en/");
    const titles = page.locator("section[aria-labelledby=h-featured] article h3");
    await expect(titles).toHaveText(featured);
  });

  test("the garden hero renders localized title, text, 2 shelves, 14 interactive plants, and decorative items without horizontal overflow", async ({ page, isMobile }) => {
    const cases: [string, string, string, string][] = [
      [
        "/en/",
        "Agentic Full Stack & DevOps Engineer",
        "Beyond technology, I have a deep appreciation for nature.",
        "Interactive plant garden",
      ],
      [
        "/pt-br/",
        "Agentic Full Stack · Engenheiro DevOps",
        "Além da tecnologia, sou um admirador da natureza.",
        "Jardim interativo de plantas",
      ],
    ];
    for (const [path, title, textSnippet, ariaLabel] of cases) {
      await page.goto(path);
      const hero = page.locator("main section").first();
      await expect(hero.getByRole("heading", { level: 1, name: title })).toBeVisible();
      await expect(hero.getByText(textSnippet, { exact: false })).toBeVisible();

      const scene = hero.locator(".scene");
      await expect(scene).toHaveAttribute("aria-label", ariaLabel);
      await expect(scene.locator("img.glass")).toHaveCount(2);

      const interactivePlants = scene.locator("button[data-plant]");
      await expect(interactivePlants).toHaveCount(14);
      await expect(interactivePlants.first()).toBeVisible();

      const piteco = scene.locator('[data-plant="piteco"]');
      await expect(piteco).toHaveCount(1);
      await expect(piteco).toHaveAttribute("aria-hidden", "true");

      const tablet = scene.locator('button[data-garden-tablet="true"]');
      const mobileTabletCta = hero.getByTestId("garden-tablet-mobile-cta");
      if (isMobile) {
        await expect(tablet).toHaveCount(0);
        await expect(mobileTabletCta).toBeVisible();
        const ctaBox = await mobileTabletCta.boundingBox();
        expect(ctaBox).not.toBeNull();
        expect(ctaBox!.height).toBeGreaterThanOrEqual(44);
      } else {
        await expect(tablet).toHaveCount(1);
        await expect(tablet).toHaveAttribute("aria-haspopup", "dialog");
        await expect(scene.getByTestId("tablet-screen-glow")).toHaveCount(1);
        await expect(mobileTabletCta).toBeHidden();
      }

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow).toBe(false);
    }
  });

  test("clicking a garden plant opens a localized balloon with paragraphs, and Escape closes it", async ({ page }) => {
    const cases: [string, string, string, string][] = [
      ["/en/", "Lavender", "PHP", "Close card"],
      ["/pt-br/", "Lavanda", "PHP", "Fechar cartão"],
    ];
    for (const [path, name, subtitle, closeLabel] of cases) {
      await page.goto(path);
      const plant = page.locator('button[data-plant="lavanda"]');
      await expect(plant).toHaveAttribute("aria-expanded", "false");
      await plant.click();
      await expect(plant).toHaveAttribute("aria-expanded", "true");

      const dialog = page.getByRole("dialog", { name: `${name} — ${subtitle}` });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("heading", { level: 2, name })).toBeVisible();
      await expect(dialog.getByText(subtitle, { exact: true })).toBeVisible();
      expect(await dialog.locator("p").count()).toBeGreaterThan(0);
      await expect(dialog.locator("strong").first()).toBeVisible();
      await expect(dialog.getByRole("button", { name: closeLabel })).toBeVisible();

      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(plant).toHaveAttribute("aria-expanded", "false");
    }
  });

  test("on mobile, clicking a garden plant opens a fixed bottom-sheet balloon", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 720 });
    await page.goto("/pt-br/");
    const plant = page.locator('button[data-plant="lavanda"]');
    await plant.click();
    const dialog = page.getByRole("dialog", { name: "Lavanda — PHP" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveClass(/is-mobile/);
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog).toHaveAttribute("data-state", "open");
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeGreaterThanOrEqual(690);
    await page.locator(".balloon-backdrop").click({ position: { x: 10, y: 10 } });
    await expect(dialog).toHaveCount(0);
  });

  test("plant hitboxes use alpha clip-path masks so transparent corners do not capture hover and adjacent plants stay distinct", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop mouse hover test");
    await page.goto("/pt-br/");

    const buttons = page.locator(".scene button[data-plant]");
    await expect(buttons).toHaveCount(14);

    // Every interactive plant button has a valid SVG clip-path reference.
    const clipInfo = await buttons.evaluateAll((els) =>
      els.map((el) => {
        const clip = getComputedStyle(el).clipPath;
        const match = clip.match(/url\(["']?#([^"')]+)["']?\)/);
        const clipId = match?.[1];
        return {
          id: el.getAttribute("data-plant"),
          clip,
          hasDef: clipId ? Boolean(document.getElementById(clipId)) : false,
        };
      }),
    );
    for (const info of clipInfo) {
      expect(info.hasDef, `clipPath def for ${info.id}: ${info.clip}`).toBe(true);
    }

    // Transparent top-left corner of lavanda must not hit the button or open the modal.
    const lavanda = page.locator('button[data-plant="lavanda"]');
    const lavBox = await lavanda.boundingBox();
    expect(lavBox).not.toBeNull();
    const cornerHit = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.getAttribute("data-plant") ?? null,
      { x: lavBox!.x + 3, y: lavBox!.y + 3 },
    );
    expect(cornerHit).not.toBe("lavanda");
    await page.mouse.move(lavBox!.x + 3, lavBox!.y + 3);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Adjacent bottom-shelf plants with large transparent margins (oregano & salvia)
    // must keep distinct hitboxes and each open its own modal when hovering its opaque area.
    const oregano = page.locator('button[data-plant="oregano"]');
    const salvia = page.locator('button[data-plant="salvia"]');
    const oreganoBox = await oregano.boundingBox();
    const salviaBox = await salvia.boundingBox();
    expect(oreganoBox).not.toBeNull();
    expect(salviaBox).not.toBeNull();

    const oreganoPt = { x: oreganoBox!.x + oreganoBox!.width * 0.51, y: oreganoBox!.y + oreganoBox!.height * 0.41 };
    const salviaPt = { x: salviaBox!.x + salviaBox!.width * 0.61, y: salviaBox!.y + salviaBox!.height * 0.43 };

    expect(
      await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.getAttribute("data-plant") ?? null, oreganoPt),
    ).toBe("oregano");
    expect(
      await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.getAttribute("data-plant") ?? null, salviaPt),
    ).toBe("salvia");

    await page.mouse.move(oreganoPt.x, oreganoPt.y);
    const oreganoDialog = page.getByRole("dialog", { name: /^Orégano — / });
    await expect(oreganoDialog).toBeVisible();
    await expect(oreganoDialog).toHaveAttribute("data-state", "open");
    await expect(oreganoDialog).toHaveAttribute("data-pinned", "false");

    // Move away so the oregano balloon closes cleanly, then hover salvia.
    await page.mouse.move(10, 10);
    await expect(oreganoDialog).toHaveCount(0);

    await page.mouse.move(salviaPt.x, salviaPt.y);
    const salviaDialog = page.getByRole("dialog", { name: /^Sálvia — / });
    await expect(salviaDialog).toBeVisible();
    await expect(salviaDialog).toHaveAttribute("data-state", "open");
  });

  test("hover keeps hitbox stable, moves marker with plant, click pins modal, hover keeps pin, and clicking another plant switches pin", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop mouse interaction test");
    await page.goto("/pt-br/");

    const lavanda = page.locator('button[data-plant="lavanda"]');
    const girassol = page.locator('button[data-plant="girassol"]');
    const boxBefore = await lavanda.boundingBox();
    expect(boxBefore).not.toBeNull();

    // Hover over opaque center of lavanda.
    await page.mouse.move(boxBefore!.x + boxBefore!.width * 0.52, boxBefore!.y + boxBefore!.height * 0.55);
    const lavDialog = page.getByRole("dialog", { name: "Lavanda — PHP" });
    await expect(lavDialog).toBeVisible();
    await expect(lavDialog).toHaveAttribute("data-state", "open");
    await expect(lavDialog).toHaveAttribute("data-pinned", "false");

    // Hitbox stays geometrically stable while the visual layer + marker translate together.
    const boxDuringHover = await lavanda.boundingBox();
    expect(boxDuringHover).toEqual(boxBefore);
    const markerInsideTranslatedWrapper = await page.evaluate(() => {
      const visual = document.querySelector('[data-plant-visual="lavanda"]');
      const marker = visual?.querySelector(".marker");
      const img = visual?.querySelector("img.plant-img");
      return Boolean(marker && img && marker.parentElement === img.parentElement);
    });
    expect(markerInsideTranslatedWrapper).toBe(true);

    // Click pins lavanda.
    await page.mouse.click(boxBefore!.x + boxBefore!.width * 0.52, boxBefore!.y + boxBefore!.height * 0.55);
    await expect(lavDialog).toHaveAttribute("data-pinned", "true");

    // Hovering another plant keeps the pinned modal open.
    const bromelia = page.locator('button[data-plant="bromelia"]');
    const bromBox = await bromelia.boundingBox();
    expect(bromBox).not.toBeNull();
    await page.mouse.move(bromBox!.x + bromBox!.width * 0.45, bromBox!.y + bromBox!.height * 0.31);
    await expect(lavDialog).toBeVisible();
    await expect(lavDialog).toHaveAttribute("data-pinned", "true");

    // Clicking another plant switches the pinned modal.
    await page.mouse.click(bromBox!.x + bromBox!.width * 0.45, bromBox!.y + bromBox!.height * 0.31);
    const bromDialog = page.getByRole("dialog", { name: /^Bromélia — / });
    await expect(bromDialog).toBeVisible();
    await expect(bromDialog).toHaveAttribute("data-pinned", "true");
    await expect(lavDialog).toHaveCount(0);

    // Escape closes and restores focus to the trigger plant.
    await page.keyboard.press("Escape");
    await expect(bromDialog).toHaveCount(0);
    await expect(bromelia).toBeFocused();
    await expect(girassol).toHaveAttribute("aria-expanded", "false");
  });

  test("narrow desktop viewport (<= 720px) ignores mouse hover so bottom-sheet does not flicker", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop narrow viewport test");
    await page.setViewportSize({ width: 640, height: 720 });
    await page.goto("/pt-br/");

    const lavanda = page.locator('button[data-plant="lavanda"]');
    const box = await lavanda.boundingBox();
    expect(box).not.toBeNull();

    await page.mouse.move(box!.x + box!.width * 0.52, box!.y + box!.height * 0.55);
    await page.waitForTimeout(220);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.mouse.click(box!.x + box!.width * 0.52, box!.y + box!.height * 0.55);
    const dialog = page.getByRole("dialog", { name: "Lavanda — PHP" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveClass(/is-mobile/);
    await expect(dialog).toHaveAttribute("aria-modal", "true");
  });

  test("desktop interactive tablet uses alpha hitbox, glows on hover without opening, opens on click/keyboard with 3 localized tabs, no phone, no PDF link", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop tablet interaction test");

    const cases = [
      {
        path: "/pt-br/",
        triggerLabel: "Abrir currículo interativo",
        tabs: ["Resumo", "Experiência", "Formação"] as const,
        closeLabel: "Fechar currículo",
      },
      {
        path: "/en/",
        triggerLabel: "Open interactive résumé",
        tabs: ["Summary", "Experience", "Education"] as const,
        closeLabel: "Close résumé",
      },
    ];

    for (const c of cases) {
      await page.goto(c.path);
      const tabletBtn = page.locator('button[data-garden-tablet="true"]');
      const tabletVisual = page.locator('[data-tablet-visual="true"]');
      await expect(tabletBtn).toHaveAttribute("aria-label", c.triggerLabel);

      // Alpha clip-path mask is attached and transparent top-left corner does not hit the tablet.
      const hasClip = await tabletBtn.evaluate((el) => {
        const match = getComputedStyle(el).clipPath.match(/url\(["']?#([^"')]+)["']?\)/);
        return Boolean(match?.[1] && document.getElementById(match[1]));
      });
      expect(hasClip).toBe(true);

      const box = await tabletBtn.boundingBox();
      expect(box).not.toBeNull();
      const cornerHit = await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.hasAttribute("data-garden-tablet") ?? false,
        { x: box!.x + 2, y: box!.y + 2 },
      );
      expect(cornerHit).toBe(false);

      // Hovering opaque center lights up the subtle screen glow but NEVER opens the modal.
      const center = { x: box!.x + box!.width * 0.5, y: box!.y + box!.height * 0.5 };
      await page.mouse.move(center.x, center.y);
      await expect(tabletVisual).toHaveClass(/is-hovered/);
      await page.waitForTimeout(200);
      const dialog = page.getByTestId("resume-tablet-dialog");
      await expect(dialog).not.toBeVisible();

      // Clicking opens the native <dialog> modal.
      await page.mouse.click(center.x, center.y);
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("heading", { level: 2, name: "Caio Barilli" })).toBeVisible();

      // No phone number and no /cv/ PDF link inside the tablet modal.
      await expect(dialog).not.toContainText("93759-9166");
      await expect(dialog.locator('a[href^="tel:"]')).toHaveCount(0);
      await expect(dialog.locator('a[href^="/cv/"]')).toHaveCount(0);

      // Verify all 3 tabs and keyboard navigation between them.
      const tabSummary = dialog.getByRole("tab", { name: c.tabs[0] });
      const tabExp = dialog.getByRole("tab", { name: c.tabs[1] });
      const tabEdu = dialog.getByRole("tab", { name: c.tabs[2] });
      await expect(tabSummary).toHaveAttribute("aria-selected", "true");

      await tabSummary.focus();
      await page.keyboard.press("ArrowRight");
      await expect(tabExp).toHaveAttribute("aria-selected", "true");
      await expect(tabExp).toBeFocused();
      await expect(dialog.getByRole("tabpanel")).toContainText("KeepCloud");

      await page.keyboard.press("ArrowRight");
      await expect(tabEdu).toHaveAttribute("aria-selected", "true");
      await expect(dialog.getByRole("tabpanel")).toContainText("FIAP");

      // Escape closes and restores focus to the tablet trigger.
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();
      await expect(tabletBtn).toBeFocused();

      // Keyboard Enter also opens the dialog, and the close button closes it.
      await page.keyboard.press("Enter");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: c.closeLabel }).click();
      await expect(dialog).not.toBeVisible();
    }
  });

  test("mobile shows discreet resume trigger below the garden and opens vertical tablet modal", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 720 });
    await page.goto("/pt-br/");

    await expect(page.locator('button[data-garden-tablet="true"]')).toHaveCount(0);
    const mobileCta = page.getByTestId("garden-tablet-mobile-cta");
    await expect(mobileCta).toBeVisible();
    await expect(mobileCta).toContainText("Ver currículo");

    await mobileCta.click();
    const dialog = page.getByTestId("resume-tablet-dialog");
    await expect(dialog).toBeVisible();

    const frameBox = await dialog.locator("> div").boundingBox();
    expect(frameBox).not.toBeNull();
    expect(frameBox!.height).toBeGreaterThan(frameBox!.width);

    await dialog.getByRole("tab", { name: "Experiência" }).click();
    await expect(dialog.getByRole("tabpanel")).toContainText("KeepCloud");
    await expect(dialog).not.toContainText("93759-9166");
    await expect(dialog.locator('a[href^="/cv/"]')).toHaveCount(0);

    await dialog.getByRole("button", { name: "Fechar currículo" }).click();
    await expect(dialog).not.toBeVisible();
    await expect(mobileCta).toBeFocused();
  });

  test("pinned plant modal closes smoothly when the garden section leaves the viewport and does not reopen on scroll back", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop scroll auto-close test");
    await page.goto("/pt-br/");

    const lavanda = page.locator('button[data-plant="lavanda"]');
    const box = await lavanda.boundingBox();
    expect(box).not.toBeNull();

    // Click to pin the plant modal open.
    await page.mouse.click(box!.x + box!.width * 0.52, box!.y + box!.height * 0.55);
    const dialog = page.getByRole("dialog", { name: "Lavanda — PHP" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("data-pinned", "true");

    // Scroll far past the garden section so #inicio leaves the viewport completely.
    await page.evaluate(() => {
      const target = document.getElementById("h-featured");
      target?.scrollIntoView({ behavior: "instant" });
      window.scrollBy(0, 400);
    });
    await expect(dialog).toHaveCount(0);

    // Scroll back to the top of the garden: modal must NOT reopen automatically.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(260);
    await expect(dialog).toHaveCount(0);
    await expect(lavanda).toHaveAttribute("aria-expanded", "false");
  });

  test("the contact page links each language to its own résumé PDF, above the e-mail row and only once", async ({ page, request }) => {
    const links: [string, string, string][] = [
      ["/en/contact/", "Download résumé", "/cv/caio-barilli-cv-en.pdf"],
      ["/pt-br/contact/", "Baixar currículo", "/cv/caio-barilli-cv-pt-br.pdf"],
    ];
    for (const [path, name, file] of links) {
      await page.goto(path);
      const link = page.getByRole("link", { name: `${name} PDF`, exact: true });
      await expect(link).toHaveAttribute("href", file);
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", /noopener/);
      await expect(link).not.toHaveAttribute("download");
      await expect(page.locator('a[href^="/cv/"]')).toHaveCount(1);
      expect((await request.get(file)).status()).toBe(200);
      const cv = await link.boundingBox();
      const mail = await page.getByText("caiobarilli@gmail.com", { exact: true }).locator("visible=true").boundingBox();
      expect(cv!.y + cv!.height).toBeLessThanOrEqual(mail!.y);
      expect(cv!.height).toBeGreaterThanOrEqual(44);
    }
    await page.goto("/en/");
    await expect(page.locator('a[href^="/cv/"]')).toHaveCount(0);
  });

  const contactCases: [string, string][] = [["/pt-br/contact/", "Copiado!"], ["/en/contact/", "Copied!"]];
  for (const [path, copied] of contactCases) {
    test(`on ${path} the address itself is the e-mail control, with no separate button`, async ({ page, context, isMobile }) => {
      await page.goto(path);
      const address = page.getByText("caiobarilli@gmail.com", { exact: true }).locator("visible=true");
      await expect(address).toBeVisible();
      // No standalone "E-mail" button or link: the row is the control.
      await expect(page.getByRole("button", { name: "E-mail", exact: true })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "E-mail", exact: true })).toHaveCount(0);
      if (isMobile) {
        const link = page.getByRole("link", { name: /caiobarilli@gmail.com/ });
        await expect(link).toBeVisible();
        await expect(link).toContainText("↗");
        await expect(link.locator("svg")).toHaveCount(0);
        await expect(link).toHaveAttribute("href", "mailto:caiobarilli@gmail.com");
        await expect(page.getByRole("button", { name: /caiobarilli@gmail.com/ })).toHaveCount(0);
        return;
      }
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const row = page.getByRole("button", { name: /caiobarilli@gmail.com/ });
      // Desktop: a copy icon, not the "opens a link" arrow.
      await expect(row).not.toContainText("↗");
      await expect(row.locator('svg[data-icon="copy"]')).toBeVisible();
      const before = await address.boundingBox();
      // The page is static: retry the click until React has hydrated the handler.
      await expect(async () => {
        await row.click();
        await expect(page.locator("[aria-live=polite]").first()).toHaveText(copied, { timeout: 500 });
      }).toPass();
      await expect(row.getByText(copied, { exact: true })).toBeVisible();
      await expect(row.locator('svg[data-icon="check"]')).toBeVisible();
      expect(await address.boundingBox()).toEqual(before);
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("caiobarilli@gmail.com");
      await expect(row.getByText(copied, { exact: true })).toBeHidden({ timeout: 4000 });
      expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    });
  }

  for (const width of [375, 320]) {
    test(`on a ${width}px phone every contact address sits on one line`, async ({ page, isMobile }) => {
      test.skip(!isMobile, "phone layout");
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/pt-br/contact/");
      for (const text of ["caiobarilli@gmail.com", "github.com/caiobarilli", "linkedin.com/in/caio-barilli", "medium.com/@caiobarilli"]) {
        const address = page.getByText(text, { exact: true }).locator("visible=true");
        await expect(address).toBeVisible();
        const lines = await address.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
        });
        expect(lines, text).toBe(1);
        const row = await address.locator("xpath=ancestor::*[self::a or self::button][1]").boundingBox();
        expect(row!.height).toBeGreaterThanOrEqual(44);
      }
    });
  }

  test("on the contact page a blocked clipboard leaves the address selected", async ({ page, isMobile }) => {
    test.skip(isMobile, "phones use the mailto: link");
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("blocked")) } });
    });
    await page.goto("/en/contact/");
    await expect(async () => {
      await page.getByRole("button", { name: /caiobarilli@gmail.com/ }).click();
      expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("caiobarilli@gmail.com");
    }).toPass();
  });


  test("pages carry a link preview, and the sitemap and robots exist", async ({ page, request }) => {
    const pages: [string, string][] = [["/pt-br/projects/keeptask/", "og-pt-br.png"], ["/en/", "og-en.png"]];
    for (const [path, image] of pages) {
      await page.goto(path);
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", `https://caiobarilli.github.io/${image}`);
      await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://caiobarilli.github.io${path}`);
    }
    const root = await (await request.get("/index.html")).text();
    expect(root).toContain('property="og:image" content="https://caiobarilli.github.io/og-en.png"');
    for (const file of ["/og-en.png", "/og-pt-br.png", "/icon.svg", "/apple-icon.png", "/robots.txt"]) {
      expect((await request.get(file)).status(), file).toBe(200);
    }
    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).toContain("https://caiobarilli.github.io/en/projects/info4all/");
  });

  test("the home title carries the role, numbers follow the language and articles say they are in Portuguese", async ({ page }) => {
    await page.goto("/en/");
    await expect(page).toHaveTitle("Caio Barilli · Full Stack Engineer");
    await expect(page.getByText("Sep 4, 2026 · In Portuguese")).toBeVisible();
    await page.goto("/pt-br/");
    await expect(page.getByText("4 set 2026", { exact: true })).toBeVisible();
    await page.goto("/pt-br/projects/keeptask/");
    await expect(page.getByText("~2.000", { exact: true })).toBeVisible();
    await page.goto("/en/projects/keeptask/");
    await expect(page.getByText("~2,000", { exact: true })).toBeVisible();
  });

  test("a phone downloads the smaller copies of the screenshots", async ({ browser }) => {
    // Same screen as the Lighthouse mobile run (Moto G Power: 412px wide, 1.75x).
    const context = await browser.newContext({ viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true });
    const page = await context.newPage();
    await page.goto("/en/");
    const card = page.locator("section[aria-labelledby=h-featured] article img").nth(1);
    await card.scrollIntoViewIfNeeded();
    await expect.poll(() => card.evaluate((img: HTMLImageElement) => img.currentSrc)).toMatch(/\/images\/projects\/w\/.+-720\.webp$/);
    await context.close();
  });

  test("the AWS project title follows the language and PHParrot shows it is still in development", async ({ page }) => {
    await page.goto("/pt-br/projects/aws-terraform/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Plataforma AWS com Terraform");
    await page.goto("/en/projects/aws-terraform/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("AWS platform with Terraform");
    await page.goto("/pt-br/projects/phparrot/");
    await expect(page.getByText("Em desenvolvimento", { exact: true })).toBeVisible();
  });

  test("the static 404 never links to the internal _not-found route", async ({ request }) => {
    const html = await (await request.get("/404.html")).text();
    expect(html).not.toContain('href="/_not-found');
  });

  test("every section page has its own title", async ({ page }) => {
    const titles = new Set<string>();
    for (const path of ["/pt-br/", "/pt-br/projects/", "/pt-br/experience/", "/pt-br/about/", "/pt-br/contact/"]) {
      await page.goto(path);
      titles.add(await page.title());
    }
    expect(titles.size).toBe(5);
    await page.goto("/pt-br/projects/");
    await expect(page).toHaveTitle("Projetos · Caio Barilli");
  });
});

test.describe("header", () => {
  test("keyboard focus keeps a pill button round", async ({ page, isMobile }) => {
    test.skip(isMobile, "needs a keyboard");
    await page.goto("/pt-br/");
    const target = page.getByTestId("ask-toggle");
    for (let i = 0; i < 40 && !(await target.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(target).toBeFocused();
    const { radius, height } = await target.evaluate((el) => ({
      radius: parseFloat(getComputedStyle(el).borderTopLeftRadius),
      height: el.getBoundingClientRect().height,
    }));
    expect(radius).toBeGreaterThanOrEqual(height / 2);
  });

  test("the language switch keeps the current page", async ({ page }) => {
    await page.goto("/en/about/");
    await page.getByRole("link", { name: "PT", exact: true }).click();
    await expect(page).toHaveURL(/\/pt-br\/about\/$/);
    await expect(page.getByRole("heading", { level: 1, name: "Sobre" })).toBeVisible();
  });

  test("new visitors default to light theme when no preference is saved", async ({ page }) => {
    await page.goto("/en/");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "light");
    expect(await page.evaluate(() => localStorage.getItem("cb-theme"))).toBeNull();
  });

  test("light mode stays active even when dark theme is stored or preferred by the OS", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(() => localStorage.setItem("cb-theme", "dark"));
    await page.goto("/en/");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "light");
    await page.reload();
    await expect(html).toHaveAttribute("data-theme", "light");
  });

  test("light mode stays active across language switches (PT-BR and EN)", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("cb-theme", "dark"));
    await page.goto("/pt-br/projects/");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "light");
    await page.getByRole("link", { name: "EN", exact: true }).click();
    await expect(page).toHaveURL(/\/en\/projects\/$/);
    await expect(html).toHaveAttribute("data-theme", "light");
  });

  test("the mobile menu opens and navigates", async ({ page, isMobile }) => {
    test.skip(!isMobile, "the menu button only exists on small screens");
    await page.goto("/en/");
    await page.getByRole("button", { name: "Menu" }).click();
    await page.locator("#mobile-nav").getByRole("link", { name: "Experience" }).click();
    await expect(page).toHaveURL(/\/en\/experience\/$/);
  });

  test("the desktop nav indicator tracks the active link, hover, and focus", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop nav indicator only");
    await page.goto("/en/about/");
    const nav = page.getByRole("navigation", { name: "Main" });
    const indicator = nav.getByTestId("nav-indicator");
    const aboutLink = nav.getByRole("link", { name: "About" });
    const projectsLink = nav.getByRole("link", { name: "Projects" });
    const experienceLink = nav.getByRole("link", { name: "Experience" });

    await expect(indicator).toHaveCSS("opacity", "1");

    const expectUnder = async (link: typeof aboutLink) => {
      await expect(async () => {
        const indBox = await indicator.boundingBox();
        const linkBox = await link.boundingBox();
        expect(indBox).not.toBeNull();
        expect(linkBox).not.toBeNull();
        expect(indBox!.width).toBeGreaterThan(0);
        expect(indBox!.x).toBeGreaterThanOrEqual(linkBox!.x - 1);
        expect(indBox!.x + indBox!.width).toBeLessThanOrEqual(linkBox!.x + linkBox!.width + 1);
      }).toPass();
    };

    await expectUnder(aboutLink);

    await projectsLink.hover();
    await expectUnder(projectsLink);

    await experienceLink.focus();
    await expectUnder(experienceLink);
  });

  test("theme toggle stays hidden while home-only garden audio toggle and PT/EN switcher work", async ({ page, isMobile }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    for (const localeCase of [
      { path: "/en/", projectsPath: "/en/projects/", themeLabel: "Switch theme", audioEnable: "Enable audio", audioDisable: "Disable audio", menuLabel: "Menu" },
      { path: "/pt-br/", projectsPath: "/pt-br/projects/", themeLabel: "Trocar tema", audioEnable: "Ativar áudio", audioDisable: "Desativar áudio", menuLabel: "Menu" },
    ]) {
      await page.goto(localeCase.path);
      await expect(page.getByRole("button", { name: localeCase.themeLabel })).toHaveCount(0);
      await expect(page.locator("header").getByText("EN", { exact: true })).toBeVisible();
      await expect(page.locator("header").getByText("PT", { exact: true })).toBeVisible();

      let audioBtn = page.locator("header > div").getByRole("button", { name: localeCase.audioEnable });
      if (isMobile) {
        const visibleInBar = await audioBtn.isVisible().catch(() => false);
        if (!visibleInBar) {
          await page.getByRole("button", { name: localeCase.menuLabel }).click();
          await expect(page.locator("#mobile-nav").getByRole("button", { name: localeCase.themeLabel })).toHaveCount(0);
          audioBtn = page.locator("#mobile-nav").getByRole("button", { name: localeCase.audioEnable });
        }
      }

      await expect(audioBtn).toBeVisible();
      await expect(audioBtn).toHaveAttribute("aria-pressed", "false");
      const box = await audioBtn.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);

      await audioBtn.click();
      const activeAudioBtn = isMobile && (await page.locator("#mobile-nav").isVisible().catch(() => false))
        ? page.locator("#mobile-nav").getByRole("button", { name: localeCase.audioDisable })
        : page.locator("header > div").getByRole("button", { name: localeCase.audioDisable });
      await expect(activeAudioBtn).toBeVisible();
      await expect(activeAudioBtn).toHaveAttribute("aria-pressed", "true");

      await activeAudioBtn.click();
      await expect(audioBtn).toHaveAttribute("aria-pressed", "false");

      // Outside the Home page, audio toggle is hidden (playback restricted to Portfolio Garden).
      await page.goto(localeCase.projectsPath);
      await expect(page.getByRole("button", { name: localeCase.audioEnable })).toHaveCount(0);
      await expect(page.getByRole("button", { name: localeCase.audioDisable })).toHaveCount(0);
    }

    expect(errors).toEqual([]);
  });

  test("audio volume popover opens on desktop hover and keyboard focus, updates percentage live, and persists volume while keeping audio off by default", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop hover and keyboard popover test");
    await page.goto("/pt-br/");

    const audioBtn = page.locator("header > div").getByRole("button", { name: "Ativar áudio" });
    await expect(audioBtn).toBeVisible();
    await expect(page.getByTestId("audio-volume-popover")).toHaveCount(0);

    // Mouse-over reveals the minimalist volume popover with live percentage.
    await audioBtn.hover();
    const popover = page.getByTestId("audio-volume-popover");
    await expect(popover).toBeVisible();
    const slider = popover.getByRole("slider");
    const pct = popover.getByTestId("audio-volume-value");
    await expect(pct).toHaveText("75%");

    // Adjust slider to 35% and verify real-time update + localStorage persistence.
    await slider.fill("35");
    await expect(pct).toHaveText("35%");
    expect(await page.evaluate(() => localStorage.getItem("cb-garden-volume"))).toBe("35");

    // Escape closes popover and returns focus to audio button.
    await slider.focus();
    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);
    await expect(audioBtn).toBeFocused();

    // Reloading preserves saved volume while keeping audio off by default.
    await page.reload();
    const reloadedBtn = page.locator("header > div").getByRole("button", { name: "Ativar áudio" });
    await expect(reloadedBtn).toHaveAttribute("aria-pressed", "false");
    await reloadedBtn.focus();
    await expect(page.getByTestId("audio-volume-value")).toHaveText("35%");
  });
});

test.describe("narrow header", () => {
  test("at 320px nothing in the header passes the window and the page does not scroll sideways", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone layout");
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/pt-br/");
    const { rights, width, scroll } = await page.evaluate(() => ({
      rights: [...document.querySelectorAll("header a, header button")].filter((e) => (e as HTMLElement).offsetParent).map((e) => e.getBoundingClientRect().right),
      width: window.innerWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    expect(rights.length).toBeGreaterThan(0);
    for (const right of rights) expect(right).toBeLessThanOrEqual(width);
    expect(scroll).toBeLessThanOrEqual(width);
  });

  for (const width of [320, 360, 375]) {
    test(`at ${width}px theme stays hidden and audio moves cleanly into the mobile menu`, async ({ page, isMobile }) => {
      test.skip(!isMobile, "phone layout");
      await page.setViewportSize({ width, height: 700 });
      await page.goto("/en/");
      await expect(page.locator("header > div").getByRole("button", { name: "Switch theme" })).toHaveCount(0);
      await expect(page.locator("header > div").getByRole("button", { name: "Enable audio" })).toBeHidden();
      await page.getByRole("button", { name: "Menu" }).click();
      await expect(page.locator("#mobile-nav").getByRole("button", { name: "Switch theme" })).toHaveCount(0);
      await expect(page.locator("#mobile-nav").getByRole("button", { name: "Enable audio" })).toBeVisible();
    });
  }

  // The right gap should equal the left padding at every phone width.
  for (const width of [320, 321, 323, 360, 374, 375, 414]) {
    test(`at ${width}px the header's right gap is at least its left padding`, async ({ page, isMobile }) => {
      test.skip(!isMobile, "phone layout");
      await page.setViewportSize({ width, height: 700 });
      await page.goto("/pt-br/");
      const { pad, gap } = await page.evaluate(() => {
        const header = document.querySelector("header > div") as HTMLElement;
        const right = Math.max(...[...header.querySelectorAll("a, button, span[aria-current]")].filter((e) => (e as HTMLElement).offsetParent).map((e) => e.getBoundingClientRect().right));
        return { pad: parseFloat(getComputedStyle(header).paddingLeft), gap: window.innerWidth - right };
      });
      expect(gap).toBeGreaterThanOrEqual(pad - 0.5);
    });
  }
});

test.describe("projects", () => {
  test("the TypeScript filter shows only TypeScript projects", async ({ page }) => {
    await page.goto("/en/projects/");
    await page.getByRole("button", { name: "TypeScript", exact: true }).click();
    await expect(page.getByText(/^\d+ projects$/)).toHaveText("4 projects");
  });

  test("the card image and title open the case study", async ({ page }) => {
    await page.goto("/en/projects/");
    await page.getByRole("heading", { name: "PHPorto" }).getByRole("link").click();
    await expect(page).toHaveURL(/\/en\/projects\/phporto\/$/);
  });

  test("each case study link names its project", async ({ page }) => {
    await page.goto("/pt-br/projects/");
    await expect(page.getByRole("link", { name: "Ler o estudo de caso: Keeptask" })).toHaveAttribute("href", "/pt-br/projects/keeptask/");
    await page.goto("/en/");
    await expect(page.getByRole("link", { name: "Read the case study: Keeptask" })).toBeVisible();
  });

  test("the Keeptask case states the author's role, between the description and the problem", async ({ page }) => {
    await page.goto("/pt-br/projects/keeptask/");
    const role = page.getByText(/^Meu papel: do design e da arquitetura/);
    await expect(role).toBeVisible();
    await expect(role).toContainText("O deploy e a operação em produção ficaram com o time.");
    await page.goto("/en/projects/keeptask/");
    await expect(page.getByText(/^My role: from design and architecture/)).toBeVisible();
    await page.goto("/pt-br/projects/phporto/");
    await expect(page.getByText(/^Meu papel:/)).toHaveCount(0);
  });

  test("the product and source links sit in the page header, above the case study", async ({ page }) => {
    await page.goto("/en/projects/keeptask/");
    const header = page.locator("article > header");
    await expect(header.getByRole("link", { name: "Product site ↗" })).toHaveAttribute("href", "https://keeptask.io");
    await page.goto("/en/projects/phporto/");
    await expect(header.getByRole("link", { name: "Source on GitHub ↗" })).toHaveAttribute("href", /^https:\/\/github\.com\/caiobarilli\//);
  });

  test("a tap on the lightbox image zooms it in and out", async ({ page }) => {
    await page.goto("/en/projects/keeptask/");
    await page.getByRole("button", { name: /^Expand/ }).first().click();
    const dialog = page.getByRole("dialog");
    const box = dialog.locator("[data-zoomed]");
    const img = box.locator("img");
    const before = (await img.boundingBox())?.width ?? 0;
    await img.click();
    await expect(box).toHaveAttribute("data-zoomed", "true");
    expect((await img.boundingBox())?.width ?? 0).toBeGreaterThan(before * 1.5);
    await img.click();
    await expect(box).toHaveAttribute("data-zoomed", "false");
  });

  test("the lightbox opens, moves with the arrows and closes with Esc", async ({ page }) => {
    await page.goto("/en/projects/keeptask/");
    const dialog = page.getByRole("dialog");
    await page.getByRole("button", { name: /^Expand image:/ }).first().click();
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/1 \/ \d+/);
    await page.keyboard.press("ArrowRight");
    await expect(dialog).toContainText(/2 \/ \d+/);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
});

test.describe("experience", () => {
  const pages: [string, string, string, string[]][] = [
    [
      "/en/experience/",
      "Earlier experience",
      "Internship · VAD Estúdio Multimídia",
      [
        "Short contracts and freelance work (Layer Up, Zebra Deluxe, Meeta Solutions, QuikDev)",
        "Full Stack Developer · CTC (formerly Interaktiv)",
        "Front-end developer and front-end tech lead · Zebra Deluxe Comunicação",
        "Full Stack WordPress Developer · 3xceler",
        "Full Stack Developer · Shape Web",
        "Front-end developer and front-end tech lead · 123Carros",
        "Front-end developer (freelance) · WebSide",
        "Developer and tech lead · Capital Mídia",
        "Internship · VAD Estúdio Multimídia",
      ],
    ],
    [
      "/pt-br/experience/",
      "Experiência anterior",
      "Estágio · VAD Estúdio Multimídia",
      [
        "Contratos curtos e freelances (Layer Up, Zebra Deluxe, Meeta Solutions, QuikDev)",
        "Desenvolvedor Full Stack · CTC (antiga Interaktiv)",
        "Desenvolvedor front-end e líder técnico do front · Zebra Deluxe Comunicação",
        "Desenvolvedor Full Stack WordPress · 3xceler",
        "Desenvolvedor Full Stack · Shape Web",
        "Desenvolvedor front-end e líder técnico do front · 123Carros",
        "Desenvolvedor front-end (freelance) · WebSide",
        "Programador e líder técnico · Capital Mídia",
        "Estágio · VAD Estúdio Multimídia",
      ],
    ],
  ];
  for (const [path, title, last, titles] of pages) {
    test(`${path} lists the 9 earlier jobs after the main ones, and Layer Up is not a main job`, async ({ page }) => {
      await page.goto(path);
      const items = page.getByTestId("earlier-experience").locator("> li");
      await expect(items).toHaveCount(9);
      await expect(items.last()).toContainText(last);
      expect(await items.getByTestId("earlier-role").allTextContents()).toEqual(titles);
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
      // The main timeline is the <ol>: only KeepCloud and AgroNegociar.
      const main = page.locator("main ol > li");
      await expect(main).toHaveCount(2);
      await expect(main.filter({ hasText: "Layer Up" })).toHaveCount(0);
      // Compact: no links inside the section.
      await expect(page.getByTestId("earlier-experience").locator("a")).toHaveCount(0);
      const order = await page.locator("main h2").allTextContents();
      expect(order.indexOf(title)).toBeGreaterThan(0);
    });

    test(`${path} keeps each earlier job in one block: title, then period, then a one-line note`, async ({ page }) => {
      await page.goto(path);
      const items = page.getByTestId("earlier-experience").locator("> li");
      await expect(items.locator("p")).toHaveCount(9);
      for (const li of await items.all()) {
        const text = ((await li.textContent()) ?? "").replace(/\s+/g, " ");
        const period = (await li.locator("span.font-mono").textContent()) ?? "";
        const title = ((await li.getByTestId("earlier-role").textContent()) ?? "").replace(/\s+/g, " ");
        expect(text.startsWith(title + period)).toBe(true);
      }
    });
  }
});

test.describe("experience, KeepCloud", () => {
  const cases: [string, string, string][] = [
    ["/en/experience/", "Remote", "I built Keeptask on my own"],
    ["/pt-br/experience/", "Remoto", "Construí sozinho o Keeptask"],
  ];
  for (const [path, mode, lead] of cases) {
    test(`${path} says remote and describes the job in one paragraph`, async ({ page }) => {
      await page.goto(path);
      const job = page.locator("main ol > li").first();
      await expect(job).toContainText(`KeepCloud ↗ · ${mode}`);
      await expect(job.getByTestId("experience-highlights")).toHaveCount(0);
      const text = job.locator("p").first();
      await expect(text).toHaveText(new RegExp(`^${lead.replace(/[()]/g, "\\$&")}`));
      await expect(text).toContainText("Keeptask");
    });
  }
});

test.describe("about", () => {
  const cases: [string, string][] = [
    ["/en/about/", "I started as an intern in 2013"],
    ["/pt-br/about/", "Comecei como estagiário em 2013"],
  ];
  for (const [path, start] of cases) {
    test(`${path} opens the story at 2013, not repeating the years in the intro`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByText(start, { exact: false })).toBeVisible();
      await expect(page.getByText(/dez anos|ten years/)).toHaveCount(0);
    });
  }
});

test.describe("short résumé address", () => {
  for (const [locale, pdf] of [["pt-BR", "caio-barilli-cv-pt-br.pdf"], ["en-US", "caio-barilli-cv-en.pdf"]]) {
    test(`/cv/ sends a ${locale} browser to ${pdf}`, async ({ browser }) => {
      const context = await browser.newContext({ locale });
      const page = await context.newPage();
      // Stand in for the PDF so the browser does not start a download.
      await page.route("**/*.pdf", (route) => route.fulfill({ contentType: "text/plain", body: "pdf" }));
      await page.goto("/cv/");
      await expect(page).toHaveURL(new RegExp(`/cv/${pdf}$`));
      await context.close();
    });
  }

  test("/cv/ without JavaScript shows both links and is noindex", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/cv/");
    await expect(page.getByRole("link", { name: "Download résumé (EN)" })).toHaveAttribute("href", "/cv/caio-barilli-cv-en.pdf");
    await expect(page.getByRole("link", { name: "Baixar currículo (PT)" })).toHaveAttribute("href", "/cv/caio-barilli-cv-pt-br.pdf");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
    await context.close();
  });

  test("the sitemap does not list /cv/", async ({ request }) => {
    expect(await (await request.get("/sitemap.xml")).text()).not.toContain("/cv/");
  });
});

test.describe("Ask about me & Connect MCP (home-only)", () => {
  test("renders the Ask section between the Hero and Featured work in PT-BR and EN", async ({ page }) => {
    for (const [path, heading, openCta, closeCta, shuffleLabel, aboutSnippet] of [
      ["/pt-br/", "Converse com minha IA", "Iniciar conversa ↓", "Fechar conversa ↑", "Trocar sugestões", "Desenvolvedor Full Stack e Engenheiro DevOps"],
      ["/en/", "Chat with my AI", "Start conversation ↓", "Close conversation ↑", "Shuffle suggestions", "Full Stack Developer and DevOps Engineer"],
    ] as const) {
      await page.goto(path);
      const hero = page.locator("main section").first();
      const ask = page.locator("section#ask");
      const featured = page.locator("section[aria-labelledby=h-featured]");

      await expect(ask.getByRole("heading", { name: heading })).toBeVisible();
      await expect(ask.getByText(aboutSnippet, { exact: false })).toBeVisible();
      await expect(ask.getByRole("link", { name: "caiobarilli@gmail.com" })).toBeVisible();
      await expect(ask.getByRole("link", { name: "GitHub ↗" })).toBeVisible();
      await expect(ask.getByRole("link", { name: "LinkedIn ↗" })).toBeVisible();

      const [heroBox, askBox, featuredBox] = await Promise.all([
        hero.boundingBox(),
        ask.boundingBox(),
        featured.boundingBox(),
      ]);
      expect(heroBox!.y + heroBox!.height).toBeLessThanOrEqual(askBox!.y + 2);
      expect(askBox!.y + askBox!.height).toBeLessThanOrEqual(featuredBox!.y + 2);

      const toggle = ask.getByTestId("ask-toggle");
      const drawer = ask.getByTestId("ask-drawer");
      await expect(toggle).toHaveText(openCta);
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(drawer).toHaveAttribute("aria-hidden", "true");

      await toggle.click();
      await expect(toggle).toHaveText(closeCta);
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(drawer).toHaveAttribute("aria-hidden", "false");

      const group = ask.getByRole("group");
      const buttons = group.getByRole("button");
      await expect(buttons).toHaveCount(7);
      await expect(group.getByRole("button", { name: shuffleLabel })).toBeVisible();

      await toggle.click();
      await expect(toggle).toHaveText(openCta);
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(drawer).toHaveAttribute("aria-hidden", "true");
    }
  });

  test("handles supported MCP answer, unsupported question, and error with retry", async ({ page }) => {
    await page.goto("/pt-br/");
    await page.getByTestId("ask-toggle").click();

    // 1. Unsupported question does not hit the MCP and explains the deterministic scope
    const input = page.locator("#ask-input");
    const submit = page.locator("section#ask button[type=submit]");
    await input.fill("Qual a receita de bolo de cenoura?");
    await submit.click();
    await expect(page.getByTestId("ask-output-unsupported")).toBeVisible();

    // 2. Network error shows error panel and retry recovers
    let calls = 0;
    await page.route("https://mcp.caiobarilli.workers.dev/mcp", async (route) => {
      calls += 1;
      if (calls === 1) {
        await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { message: "Unavailable" } }) });
        return;
      }
      const payload = {
        jsonrpc: "2.0",
        id: 2,
        result: {
          structuredContent: {
            meta: { lang: "pt-br", source_url: "https://caiobarilli.github.io/pt-br/projects/keeptask/" },
            data: {
              title: "Keeptask",
              year: "2024–2026",
              summary: "Plataforma B2B em Laravel com app nativo.",
              stack: ["PHP", "Laravel", "Livewire"],
              links: { case_study: "https://caiobarilli.github.io/pt-br/projects/keeptask/" },
            },
          },
        },
      };
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: `event: message\ndata: ${JSON.stringify(payload)}\n\n`,
      });
    });

    await input.fill("O que é o Keeptask?");
    await submit.click();
    const errorPanel = page.getByTestId("ask-output-error");
    await expect(errorPanel).toBeVisible();

    await errorPanel.getByRole("button", { name: "Tentar de novo" }).click();
    const answerPanel = page.getByTestId("ask-output-answer");
    await expect(answerPanel).toBeVisible();
    await expect(answerPanel).toContainText("mcp · get_project");
    await expect(answerPanel).toContainText("Keeptask");
    await expect(answerPanel).toContainText("Estudo de caso");
    await expect(answerPanel.getByRole("link")).toHaveCount(0);
  });

  const askLlmEnabled =
    process.env.NEXT_PUBLIC_ASK_LLM_ENABLED === "true" ||
    process.env.NEXT_PUBLIC_ASK_LLM_ENABLED === "1";

  test("provider selector --via keeps Static MCP default, shows AI providers unavailable, and is keyboard accessible", async ({ page }) => {
    test.skip(askLlmEnabled, "Covered by the flag-ON E2E test when NEXT_PUBLIC_ASK_LLM_ENABLED is active.");
    await page.goto("/pt-br/");
    await page.getByTestId("ask-toggle").click();
    const trigger = page.getByTestId("ask-via-trigger");
    await expect(trigger).toHaveAttribute("aria-label", "Provedor de resposta: Static MCP, --via=static");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");

    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    const menu = page.getByRole("listbox", { name: "provedor de resposta" });
    await expect(menu).toBeVisible();

    const options = menu.getByRole("option");
    await expect(options).toHaveCount(4);
    const staticOption = menu.getByTestId("ask-provider-static");
    await expect(staticOption).toBeFocused();
    await expect(staticOption).toHaveAttribute("aria-selected", "true");
    await expect(staticOption).toContainText("sempre disponível");
    await expect(staticOption).toContainText("sem IA, sem cota");
    await expect(menu).toContainText("// com IA · cota variável · fallback avisado");

    for (const id of ["cloudflare", "groq"]) {
      const option = menu.getByTestId(`ask-provider-${id}`);
      await expect(option).toHaveAttribute("aria-disabled", "true");
      await expect(option).toContainText("zero retenção");
      await expect(option).toContainText("indisponível");
    }

    const deepseekOption = menu.getByTestId("ask-provider-deepseek");
    await expect(deepseekOption).toHaveAttribute("aria-disabled", "true");
    await expect(deepseekOption).toContainText("roteado pela OrcaRouter");
    await expect(deepseekOption).toContainText("indisponível");

    // Teclado: End/Home, setas com wrap; indisponível recebe foco mas não é selecionado
    await page.keyboard.press("End");
    await expect(menu.getByTestId("ask-provider-deepseek")).toBeFocused();
    await page.keyboard.press("ArrowDown"); // wrap para o primeiro
    await expect(menu.getByTestId("ask-provider-static")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(menu.getByTestId("ask-provider-cloudflare")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(trigger).toHaveAttribute("aria-label", "Provedor de resposta: Static MCP, --via=static");

    await page.keyboard.press("Escape");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(trigger).toBeFocused();

    // Clique fora fecha sem trocar a escolha
    await trigger.click();
    await page.getByRole("heading", { name: "Converse com minha IA" }).click();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(trigger).toHaveAttribute("aria-label", "Provedor de resposta: Static MCP, --via=static");
  });

  test("provider selector menu labels match the EN locale", async ({ page }) => {
    test.skip(askLlmEnabled, "Covered by the flag-ON E2E test when NEXT_PUBLIC_ASK_LLM_ENABLED is active.");
    await page.goto("/en/");
    await page.getByTestId("ask-toggle").click();
    const trigger = page.getByTestId("ask-via-trigger");
    await expect(trigger).toHaveAttribute("aria-label", "Answer provider: Static MCP, --via=static");
    await trigger.click();
    const menu = page.getByRole("listbox", { name: "answer provider" });
    await expect(menu).toBeVisible();
    await expect(menu.getByTestId("ask-provider-static")).toContainText("always available");
    await expect(menu.getByTestId("ask-provider-static")).toContainText("deterministic routing");
    await expect(menu).toContainText("// with AI · variable quota · fallback announced");
    await expect(menu.getByTestId("ask-provider-groq")).toContainText("unavailable");
    await expect(menu.getByTestId("ask-provider-deepseek")).toContainText("routed via OrcaRouter");
    await expect(menu.getByTestId("ask-provider-deepseek")).toContainText("unavailable");
  });

  test("provider menu becomes a bottom sheet on mobile and static stays the default", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 720 });
    await page.goto("/pt-br/");
    await page.getByTestId("ask-toggle").click();
    await page.getByTestId("ask-via-trigger").click();
    const menu = page.getByTestId("ask-provider-menu");
    await expect(menu).toBeVisible();
    await page.waitForTimeout(250); // deixa o keyframe de entrada (140ms) terminar
    const box = await menu.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeGreaterThanOrEqual(718); // colada no fundo da viewport
    expect(box!.x).toBeLessThanOrEqual(1); // largura total
    expect(box!.width).toBe(390);
  });

  test("AI provider kept while unavailable answers via static with an announced fallback (mocked MCP)", async ({ page }) => {
    test.skip(askLlmEnabled, "Covered by the flag-ON E2E test when NEXT_PUBLIC_ASK_LLM_ENABLED is active.");
    await page.addInitScript(() => window.localStorage.setItem("ask-provider", "groq"));
    await page.goto("/pt-br/");
    await page.getByTestId("ask-toggle").click();
    const trigger = page.getByTestId("ask-via-trigger");
    await expect(trigger).toHaveAttribute("aria-label", "Provedor de resposta: Groq, --via=groq");

    // A escolha explícita é mantida e o estado de indisponibilidade fica visível
    await trigger.click();
    await expect(page.getByTestId("ask-provider-groq")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("ask-provider-groq")).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");

    // Mock local do MCP (não é chamada real) — o fluxo determinístico responde
    await page.route("https://mcp.caiobarilli.workers.dev/mcp", async (route) => {
      const payload = {
        jsonrpc: "2.0",
        id: 2,
        result: {
          structuredContent: {
            meta: { lang: "pt-br", source_url: "https://caiobarilli.github.io/pt-br/projects/keeptask/" },
            data: {
              title: "Keeptask",
              year: "2024–2026",
              summary: "Plataforma B2B em Laravel com app nativo.",
              stack: ["PHP", "Laravel", "Livewire"],
              links: { case_study: "https://caiobarilli.github.io/pt-br/projects/keeptask/" },
            },
          },
        },
      };
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: `event: message\ndata: ${JSON.stringify(payload)}\n\n`,
      });
    });

    await page.locator("#ask-input").fill("O que é o Keeptask?");
    await page.locator("section#ask button[type=submit]").click();
    const answerPanel = page.getByTestId("ask-output-answer");
    await expect(answerPanel).toBeVisible();
    await expect(answerPanel).toContainText("Keeptask");
    await expect(answerPanel).toContainText("mcp · get_project");

    // Fallback NUNCA silencioso: aviso permanente na resposta, sem trocar a escolha
    const fallback = page.getByTestId("ask-fallback");
    await expect(fallback).toBeVisible();
    await expect(fallback).toContainText("fallback: groq estava indisponível");
    await expect(fallback).toContainText("respondido via static mcp");
    await expect(fallback).toContainText("Sua escolha continua no seletor");
    await expect(trigger).toHaveAttribute("aria-label", "Provedor de resposta: Groq, --via=groq");
  });

  test("flag ON exposes all four selectable providers and calls production /ask endpoint (mocked)", async ({ page }) => {
    test.skip(!askLlmEnabled, "Runs when built with NEXT_PUBLIC_ASK_LLM_ENABLED=true.");
    await page.goto("/pt-br/");
    await page.getByTestId("ask-toggle").click();
    const trigger = page.getByTestId("ask-via-trigger");
    await expect(trigger).toHaveAttribute("aria-label", "Provedor de resposta: Static MCP, --via=static");

    await trigger.click();
    const menu = page.getByRole("listbox", { name: "provedor de resposta" });
    await expect(menu.getByRole("option")).toHaveCount(4);
    for (const id of ["static", "cloudflare", "groq", "deepseek"]) {
      const option = menu.getByTestId(`ask-provider-${id}`);
      await expect(option).not.toHaveAttribute("aria-disabled", "true");
    }

    await menu.getByTestId("ask-provider-deepseek").click();
    await expect(trigger).toHaveAttribute("aria-label", "Provedor de resposta: DeepSeek, --via=deepseek");

    let calledUrl = "";
    let calledBody: Record<string, unknown> | null = null;
    await page.route("https://mcp.caiobarilli.workers.dev/ask", async (route) => {
      calledUrl = route.request().url();
      calledBody = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          answer: "Resposta sintetizada via DeepSeek em produção (mock).",
          provider: "deepseek",
          sources: [{ tool: "get_project", ref: "https://caiobarilli.github.io/pt-br/projects/keeptask/" }],
          meta: { locale: "pt-br", model: "deepseek/deepseek-v4.1-flash-free" },
        }),
      });
    });

    await page.locator("#ask-input").fill("O que é o Keeptask?");
    await page.locator("section#ask button[type=submit]").click();

    const answerPanel = page.getByTestId("ask-output-answer");
    await expect(answerPanel).toBeVisible();
    await expect(answerPanel).toContainText("Resposta sintetizada via DeepSeek em produção (mock).");
    await expect(answerPanel).toContainText("get_project");
    await expect(answerPanel.getByRole("link")).toHaveCount(0);
    expect(calledUrl).toBe("https://mcp.caiobarilli.workers.dev/ask");
    expect(calledBody).toMatchObject({ provider: "deepseek", locale: "pt-br" });
  });

  test("flag ON announces fallback to static when production /ask returns 503 unavailable (mocked)", async ({ page }) => {
    test.skip(!askLlmEnabled, "Runs when built with NEXT_PUBLIC_ASK_LLM_ENABLED=true.");
    await page.addInitScript(() => window.localStorage.setItem("ask-provider", "groq"));
    await page.goto("/pt-br/");
    await page.getByTestId("ask-toggle").click();
    const trigger = page.getByTestId("ask-via-trigger");
    await expect(trigger).toHaveAttribute("aria-label", "Provedor de resposta: Groq, --via=groq");

    await page.route("https://mcp.caiobarilli.workers.dev/ask", async (route) => {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "provider_unavailable" }),
      });
    });
    await page.route("https://mcp.caiobarilli.workers.dev/mcp", async (route) => {
      const payload = {
        jsonrpc: "2.0",
        id: 2,
        result: {
          structuredContent: {
            meta: { lang: "pt-br", source_url: "https://caiobarilli.github.io/pt-br/projects/keeptask/" },
            data: {
              title: "Keeptask",
              year: "2024–2026",
              summary: "Plataforma B2B em Laravel com app nativo.",
              stack: ["PHP", "Laravel", "Livewire"],
              links: { case_study: "https://caiobarilli.github.io/pt-br/projects/keeptask/" },
            },
          },
        },
      };
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: `event: message\ndata: ${JSON.stringify(payload)}\n\n`,
      });
    });

    await page.locator("#ask-input").fill("O que é o Keeptask?");
    await page.locator("section#ask button[type=submit]").click();

    const answerPanel = page.getByTestId("ask-output-answer");
    await expect(answerPanel).toBeVisible();
    await expect(answerPanel).toContainText("Keeptask");
    const fallback = page.getByTestId("ask-fallback");
    await expect(fallback).toBeVisible();
    await expect(fallback).toContainText("fallback: groq estava indisponível");
    await expect(fallback).toContainText("respondido via static mcp");
    await expect(trigger).toHaveAttribute("aria-label", "Provedor de resposta: Groq, --via=groq");
  });

  test("Connect MCP floating menu is home-only, supports keyboard Escape, and copies endpoint", async ({ page, context, isMobile }) => {
    // Absent on non-home pages
    await page.goto("/pt-br/projects/");
    await expect(page.getByRole("button", { name: "Conectar MCP" })).toHaveCount(0);

    await page.goto("/en/about/");
    await expect(page.getByRole("button", { name: "Connect MCP" })).toHaveCount(0);

    // Present on home
    await page.goto("/pt-br/");
    const fab = page.getByRole("button", { name: "Conectar MCP" });
    await expect(fab).toBeVisible();
    await expect(fab).toHaveAttribute("aria-expanded", "false");

    await fab.click();
    await expect(fab).toHaveAttribute("aria-expanded", "true");
    const dialog = page.getByRole("dialog", { name: "Conectar o MCP a agentes de IA" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: /ChatGPT/ })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Claude/ })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Gemini/ })).toBeVisible();

    // Open Claude detail and copy endpoint
    await dialog.getByRole("button", { name: /Claude/ }).click();
    await expect(dialog.getByText("https://mcp.caiobarilli.workers.dev/mcp")).toBeVisible();
    await expect(dialog.getByRole("link", { name: "Documentação oficial" })).toHaveAttribute("target", "_blank");

    if (!isMobile) {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    }
    await dialog.getByRole("button", { name: "copiar" }).click();
    await expect(dialog.getByRole("button", { name: /copiado/ })).toBeVisible();

    // Escape closes panel and restores focus to FAB
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(fab).toHaveAttribute("aria-expanded", "false");
    await expect(fab).toBeFocused();
  });

  test("Connect MCP ChatGPT panel shows the current Plugins flow without Developer Mode in PT-BR and EN", async ({ page }) => {
    const cases = [
      {
        path: "/pt-br/",
        fabName: "Conectar MCP",
        dialogName: "Conectar o MCP a agentes de IA",
        docsName: "Documentação oficial",
        docsUrl: "https://help.openai.com/pt-br/articles/12584461-connecting-custom-mcp-servers-in-chatgpt",
        expectedSnippets: [
          "No ChatGPT Web, acesse Plugins.",
          "Adicionar servidor MCP personalizado",
          "aviso de risco",
          "Crie como plugin e revise as ferramentas detectadas.",
          "Business",
          "Enterprise/Edu",
          "A CONFIRMAR",
        ],
      },
      {
        path: "/en/",
        fabName: "Connect MCP",
        dialogName: "Connect the MCP to AI agents",
        docsName: "Official docs",
        docsUrl: "https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt",
        expectedSnippets: [
          "In ChatGPT on the web, open Plugins.",
          "Add custom MCP server",
          "risk warning",
          "Create it as a plugin and review the detected tools.",
          "Business",
          "Enterprise/Edu",
          "TO CONFIRM",
        ],
      },
    ];

    for (const c of cases) {
      await page.goto(c.path);
      await page.getByRole("button", { name: c.fabName }).click();
      const dialog = page.getByRole("dialog", { name: c.dialogName });
      await expect(dialog).toBeVisible();

      const gptBtn = dialog.getByRole("button", { name: /ChatGPT/ });
      await expect(gptBtn).not.toContainText(/Developer Mode/i);
      await gptBtn.click();

      await expect(dialog.locator("ol > li")).toHaveCount(7);
      await expect(dialog).not.toContainText(/Developer Mode/i);
      for (const snippet of c.expectedSnippets) {
        await expect(dialog).toContainText(snippet);
      }
      await expect(dialog.getByText("https://mcp.caiobarilli.workers.dev/mcp")).toBeVisible();
      await expect(dialog.getByRole("link", { name: c.docsName })).toHaveAttribute("href", c.docsUrl);
    }
  });

  test("Connect MCP Gemini panel shows connection instructions without the validated badge in PT-BR and EN", async ({ page }) => {
    const cases = [
      {
        path: "/pt-br/",
        fabName: "Conectar MCP",
        dialogName: "Conectar o MCP a agentes de IA",
        docsName: "Documentação oficial",
        docsUrl: "https://google-gemini.github.io/gemini-cli/docs/tools/mcp-server.html",
        forbiddenBadge: "VALIDADO",
        expectedSnippets: [
          "No Gemini Web, abra Mais → Personalizar → Conectores.",
          "Clique em + Personalizado.",
          "Gemini Web (app web) e Gemini CLI (gratuito).",
        ],
        forbiddenSnippets: [
          "VALIDADO",
          "Conexão validada:",
          "conectado e validado no Gemini Web (app web)",
          "A CONFIRMAR",
          "não foram verificadas",
        ],
      },
      {
        path: "/en/",
        fabName: "Connect MCP",
        dialogName: "Connect the MCP to AI agents",
        docsName: "Official docs",
        docsUrl: "https://google-gemini.github.io/gemini-cli/docs/tools/mcp-server.html",
        forbiddenBadge: "VALIDATED",
        expectedSnippets: [
          "In Gemini Web, open More → Personalize → Connectors.",
          "Click + Custom.",
          "Gemini Web (web app) and Gemini CLI (free).",
        ],
        forbiddenSnippets: [
          "VALIDATED",
          "Connection validated:",
          "connected and validated in the Gemini web app",
          "TO CONFIRM",
          "were not verified",
        ],
      },
    ];

    for (const c of cases) {
      await page.goto(c.path);
      await page.getByRole("button", { name: c.fabName }).click();
      const dialog = page.getByRole("dialog", { name: c.dialogName });
      await expect(dialog).toBeVisible();

      const geminiBtn = dialog.getByRole("button", { name: /Gemini/ });
      await expect(geminiBtn).not.toContainText(c.forbiddenBadge);
      await geminiBtn.click();

      await expect(dialog.locator("ol > li")).toHaveCount(5);
      for (const snippet of c.expectedSnippets) {
        await expect(dialog).toContainText(snippet);
      }
      for (const snippet of c.forbiddenSnippets) {
        await expect(dialog).not.toContainText(snippet);
      }
      await expect(dialog.getByText("https://mcp.caiobarilli.workers.dev/mcp")).toBeVisible();
      await expect(dialog.getByRole("link", { name: c.docsName })).toHaveAttribute("href", c.docsUrl);
    }
  });
});

const STAGE_CHUNK_MARKER =
  /data-garden-canvas|autoDetectRenderer|GreenSock|WebGLRenderer|WebGPURenderer|TweenLite/;

function getGardenStageChunkNames(): Set<string> {
  const dir = join(process.cwd(), "out", "_next", "static", "chunks");
  const names = new Set<string>();
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".js")) continue;
    const text = readFileSync(join(dir, file), "utf8");
    if (STAGE_CHUNK_MARKER.test(text)) {
      names.add(file);
    }
  }
  return names;
}

function requestedStageChunkNames(urls: string[], stageChunks: Set<string>): string[] {
  return urls.filter((url) => {
    const file = url.split("?")[0]?.split("/").pop() ?? "";
    return stageChunks.has(file);
  });
}

async function getAnimationsToggle(page: Page, isMobile: boolean) {
  const inBar = page.locator("header > div").getByTestId("animations-toggle");
  if (isMobile) {
    if (!(await inBar.isVisible().catch(() => false))) {
      const mobileNav = page.locator("#mobile-nav");
      if (!(await mobileNav.isVisible().catch(() => false))) {
        await page.getByRole("button", { name: /^Menu$/i }).click();
      }
      return mobileNav.getByTestId("animations-toggle");
    }
  }
  return inBar;
}

async function closeMobileNavIfOpen(page: Page, isMobile: boolean) {
  if (!isMobile) return;
  const mobileNav = page.locator("#mobile-nav");
  if (await mobileNav.isVisible().catch(() => false)) {
    await page.getByRole("button", { name: /^Menu$/i }).click();
    await expect(mobileNav).toHaveCount(0);
  }
}

function attachGardenErrorCollectors(page: Page) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("response", (res) => {
    const url = res.url();
    if (res.status() >= 400 && (/\/images\/garden\//.test(url) || /\/_next\/static\//.test(url))) {
      consoleErrors.push(`HTTP ${res.status()} ${url}`);
    }
  });
  page.on("console", (msg) => {
    const text = msg.text();
    // Ignore Next.js static export RSC prefetch 404s (__PAGE__.txt?_rsc=...) logged by Chromium.
    if (/Failed to load resource: the server responded with a status of 404/i.test(text)) {
      return;
    }
    if (
      msg.type() === "error" ||
      /Missing loaded garden texture|was not found in the Cache|\[Assets\]|\[Cache\]/i.test(text)
    ) {
      consoleErrors.push(text);
    }
  });
  return { pageErrors, consoleErrors };
}

test.describe("garden adaptive animations", () => {
  test("initial OFF state on load downloads zero pixi/gsap chunks and keeps static garden interactive", async ({
    browser,
    page,
    request,
    isMobile,
  }) => {
    const stageChunks = getGardenStageChunkNames();
    expect(stageChunks.size).toBeGreaterThan(0);

    // Static HTML itself never links to lazy Pixi/GSAP chunks.
    const html = await (await request.get("/en/")).text();
    for (const chunk of stageChunks) {
      expect(html).not.toContain(chunk);
    }

    // Before idle on a fresh load without overrides, initial UI state is OFF with 0 stage chunks.
    const initialContext = await browser.newContext(
      isMobile ? { viewport: { width: 412, height: 915 }, isMobile: true } : {},
    );
    const initialPage = await initialContext.newPage();
    const initialReqs: string[] = [];
    initialPage.on("request", (req) => initialReqs.push(req.url()));
    await initialPage.goto("/en/", { waitUntil: "domcontentloaded" });
    await expect(
      initialPage.locator("header > div").getByTestId("animations-toggle"),
    ).toHaveAttribute("aria-pressed", "false");
    await expect(initialPage.locator("[data-garden-canvas]")).toHaveCount(0);
    expect(requestedStageChunkNames(initialReqs, stageChunks)).toEqual([]);
    await initialContext.close();

    // When device capability does not auto-enable, post-idle stays OFF with 0 stage chunks and working static garden.
    await page.addInitScript(() => {
      window.__GARDEN_TEST_OVERRIDES__ = {
        allowSoftwareWebGL: false,
        hardwareConcurrency: 2,
      };
    });
    const postIdleReqs: string[] = [];
    page.on("request", (req) => postIdleReqs.push(req.url()));
    await page.goto("/en/", { waitUntil: "networkidle" });
    await page.waitForTimeout(800);

    const toggle = await getAnimationsToggle(page, isMobile);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(0);
    await expect(page.locator(".scene img.glass").first()).toHaveCSS("opacity", "1");
    expect(requestedStageChunkNames(postIdleReqs, stageChunks)).toEqual([]);

    await closeMobileNavIfOpen(page, isMobile);
    await page.locator('button[data-plant="lavanda"]').click();
    const balloon = page.getByRole("dialog", { name: "Lavender — PHP" });
    await expect(balloon).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(balloon).toHaveCount(0);

    if (isMobile) {
      await page.getByTestId("garden-tablet-mobile-cta").click();
    } else {
      await page.locator('button[data-garden-tablet="true"]').click();
    }
    const tabletDialog = page.getByTestId("resume-tablet-dialog");
    await expect(tabletDialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tabletDialog).not.toBeVisible();
  });

  test("prefers-reduced-motion: reduce blocks auto-activation and downloads 0 animation chunks", async ({
    page,
    isMobile,
  }) => {
    const stageChunks = getGardenStageChunkNames();
    expect(stageChunks.size).toBeGreaterThan(0);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(() => {
      window.__GARDEN_TEST_OVERRIDES__ = {
        allowSoftwareWebGL: true,
        hardwareConcurrency: 8,
        deviceMemoryGb: 8,
        effectiveType: "4g",
        downlink: 10,
        rtt: 50,
        domInteractiveMs: 300,
        loadEventEndMs: 500,
        mainThreadMaxFrameMs: 16,
        mainThreadMedianFrameMs: 16,
      };
    });

    const requests: string[] = [];
    page.on("request", (req) => requests.push(req.url()));

    await page.goto("/en/", { waitUntil: "networkidle" });
    await page.waitForTimeout(900);

    const toggle = await getAnimationsToggle(page, isMobile);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(0);
    expect(requestedStageChunkNames(requests, stageChunks)).toEqual([]);
  });

  test("Save-Data: true blocks auto-activation and downloads 0 animation chunks", async ({
    page,
    isMobile,
  }) => {
    const stageChunks = getGardenStageChunkNames();
    expect(stageChunks.size).toBeGreaterThan(0);

    await page.addInitScript(() => {
      Object.defineProperty(navigator, "connection", {
        value: { saveData: true, effectiveType: "4g", downlink: 10, rtt: 50 },
        configurable: true,
      });
      window.__GARDEN_TEST_OVERRIDES__ = {
        allowSoftwareWebGL: true,
        hardwareConcurrency: 8,
        deviceMemoryGb: 8,
        domInteractiveMs: 300,
        loadEventEndMs: 500,
        mainThreadMaxFrameMs: 16,
        mainThreadMedianFrameMs: 16,
      };
    });

    const requests: string[] = [];
    page.on("request", (req) => requests.push(req.url()));

    await page.goto("/en/", { waitUntil: "networkidle" });
    await page.waitForTimeout(900);

    const toggle = await getAnimationsToggle(page, isMobile);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(0);
    expect(requestedStageChunkNames(requests, stageChunks)).toEqual([]);
  });

  test("toggle sits immediately left of AudioControl on Home (>= 480px), hides outside Home, and fits inside mobile menu at 320-414px", async ({
    page,
    isMobile,
  }) => {
    await page.addInitScript(() => {
      window.__GARDEN_TEST_OVERRIDES__ = {
        allowSoftwareWebGL: false,
        hardwareConcurrency: 2,
      };
    });

    if (!isMobile) {
      for (const width of [1280, 480]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto("/en/");

        const animBtn = page.locator("header > div").getByTestId("animations-toggle");
        const audioBtn = page.locator("header > div").getByRole("button", { name: "Enable audio" });
        await expect(animBtn).toBeVisible();
        await expect(audioBtn).toBeVisible();

        const animBox = await animBtn.boundingBox();
        const audioBox = await audioBtn.boundingBox();
        expect(animBox).not.toBeNull();
        expect(audioBox).not.toBeNull();
        expect(animBox!.width).toBeGreaterThanOrEqual(44);
        expect(animBox!.height).toBeGreaterThanOrEqual(44);
        expect(animBox!.x + animBox!.width).toBeLessThanOrEqual(audioBox!.x);

        const isPrecedingSibling = await page.evaluate(() => {
          const anim = document.querySelector("header > div [data-testid='animations-toggle']");
          const audio = document.querySelector("header > div [aria-label='Enable audio']");
          const audioWrap = audio?.parentElement;
          return Boolean(anim && audioWrap && anim.nextElementSibling === audioWrap);
        });
        expect(isPrecedingSibling).toBe(true);

        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        );
        expect(overflow).toBe(false);
      }

      await page.goto("/en/projects/");
      await expect(page.getByTestId("animations-toggle")).toHaveCount(0);
      return;
    }

    for (const width of [320, 375, 414]) {
      await page.setViewportSize({ width, height: 740 });
      await page.goto("/en/");

      await expect(page.locator("header > div").getByTestId("animations-toggle")).toBeHidden();
      await page.getByRole("button", { name: "Menu" }).click();

      const mobileNav = page.locator("#mobile-nav");
      const animBtn = mobileNav.getByTestId("animations-toggle");
      const audioBtn = mobileNav.getByRole("button", { name: "Enable audio" });
      await expect(animBtn).toBeVisible();
      await expect(audioBtn).toBeVisible();

      const animBox = await animBtn.boundingBox();
      const audioBox = await audioBtn.boundingBox();
      expect(animBox).not.toBeNull();
      expect(audioBox).not.toBeNull();
      expect(animBox!.width).toBeGreaterThanOrEqual(44);
      expect(animBox!.height).toBeGreaterThanOrEqual(44);
      expect(animBox!.x + animBox!.width).toBeLessThanOrEqual(audioBox!.x);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow).toBe(false);
    }

    await page.goto("/en/projects/");
    await expect(page.getByTestId("animations-toggle")).toHaveCount(0);
  });

  test("manual ON shows loader, activates canvas with CLS=0, OFF restores static DOM and persists across reload, and ON again cleans up cleanly", async ({
    page,
    isMobile,
  }) => {
    const stageChunks = getGardenStageChunkNames();
    expect(stageChunks.size).toBeGreaterThan(0);

    const { pageErrors, consoleErrors } = attachGardenErrorCollectors(page);

    await page.addInitScript(() => {
      window.__GARDEN_TEST_OVERRIDES__ = {
        allowSoftwareWebGL: true,
        hardwareConcurrency: 2,
      };
      (window as unknown as { __gardenCls: number }).__gardenCls = 0;
      if (typeof PerformanceObserver !== "undefined") {
        const obs = new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as Array<
            PerformanceEntry & { hadRecentInput?: boolean; value?: number }
          >) {
            if (!entry.hadRecentInput) {
              (window as unknown as { __gardenCls: number }).__gardenCls += entry.value ?? 0;
            }
          }
        });
        obs.observe({ type: "layout-shift", buffered: true });
      }
    });

    // Throttle lazy stage chunks on initial manual ON so aria-busy loader is observable.
    await page.route("**/_next/static/chunks/*.js", async (route) => {
      const file = route.request().url().split("?")[0]?.split("/").pop() ?? "";
      if (stageChunks.has(file)) {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      await route.continue();
    });

    await page.goto("/en/", { waitUntil: "networkidle" });
    const toggle = await getAnimationsToggle(page, isMobile);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");

    // Reset CLS baseline right before toggling animations ON.
    await page.evaluate(() => {
      (window as unknown as { __gardenCls: number }).__gardenCls = 0;
    });

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-busy", "true");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(toggle).toHaveAttribute("aria-label", "Loading animations");
    await expect(toggle).toBeEnabled();
    await expect(toggle.locator("svg.animate-spin")).toBeVisible();

    await expect(toggle).toHaveAttribute("aria-pressed", "true", { timeout: 10000 });
    await expect(toggle).toHaveAttribute("aria-label", "Disable animations");
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(1);
    await expect(page.locator("[data-garden-pixi-layer]")).toHaveCSS("opacity", "1");

    // Static DOM stays mounted and crossfaded to opacity 0 while markers stay intact.
    await expect(page.locator(".scene img.glass")).toHaveCount(2);
    await expect(page.locator(".scene img.glass").first()).toHaveCSS("opacity", "0");
    await expect(page.locator(".scene img.plant-img")).toHaveCount(isMobile ? 15 : 16);
    await expect(page.locator(".scene img.plant-img").first()).toHaveCSS("opacity", "0");
    const markerIntact = await page.evaluate(() => {
      const visual = document.querySelector('[data-plant-visual="lavanda"]');
      const marker = visual?.querySelector(".marker");
      const img = visual?.querySelector("img.plant-img");
      return Boolean(marker && img && marker.parentElement === img.parentElement);
    });
    expect(markerIntact).toBe(true);

    const clsAfterEnable = await page.evaluate(
      () => (window as unknown as { __gardenCls: number }).__gardenCls,
    );
    expect(clsAfterEnable).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem("cb-garden-animations"))).toBe("on");

    // Manual OFF restores static DOM and persists "off" in localStorage.
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(0);
    await expect(page.locator(".scene img.glass").first()).toHaveCSS("opacity", "1");
    await expect(page.locator(".scene img.plant-img").first()).toHaveCSS("opacity", "1");
    expect(await page.evaluate(() => localStorage.getItem("cb-garden-animations"))).toBe("off");

    // Reload keeps animations OFF and downloads 0 animation chunks.
    await page.unroute("**/_next/static/chunks/*.js");
    const reloadReqs: string[] = [];
    page.on("request", (req) => reloadReqs.push(req.url()));
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(700);

    const reloadedToggle = await getAnimationsToggle(page, isMobile);
    await expect(reloadedToggle).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(0);
    expect(requestedStageChunkNames(reloadReqs, stageChunks)).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem("cb-garden-animations"))).toBe("off");

    // Re-enable ON -> OFF -> ON cleanly in the same session.
    const expectedRectCount = isMobile ? 15 : 16;
    await reloadedToggle.click();
    await expect(reloadedToggle).toHaveAttribute("aria-pressed", "true", { timeout: 10000 });
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(1);
    await expect(page.locator("[data-garden-pixi-layer]")).toHaveCSS("opacity", "1");
    expect(
      await page.evaluate(() => Object.keys(window.__GARDEN_STAGE_RECTS__ ?? {}).length),
    ).toBe(expectedRectCount);

    await reloadedToggle.click();
    await expect(reloadedToggle).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(0);
    expect(await page.evaluate(() => window.__GARDEN_STAGE_RECTS__)).toBeUndefined();

    await reloadedToggle.click();
    await expect(reloadedToggle).toHaveAttribute("aria-pressed", "true", { timeout: 10000 });
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(1);
    await expect(page.locator("[data-garden-pixi-layer]")).toHaveCSS("opacity", "1");
    expect(
      await page.evaluate(() => Object.keys(window.__GARDEN_STAGE_RECTS__ ?? {}).length),
    ).toBe(expectedRectCount);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("forced ChunkLoadError and forced WEBGL_lose_context fall back cleanly to static garden with zero pageerror", async ({
    page,
    isMobile,
  }) => {
    const stageChunks = getGardenStageChunkNames();
    expect(stageChunks.size).toBeGreaterThan(0);

    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.addInitScript(() => {
      window.__GARDEN_TEST_OVERRIDES__ = {
        allowSoftwareWebGL: true,
        hardwareConcurrency: 2,
      };
    });

    // 1. Forced ChunkLoadError when clicking toggle ON.
    await page.route("**/_next/static/chunks/*.js", async (route) => {
      const file = route.request().url().split("?")[0]?.split("/").pop() ?? "";
      if (stageChunks.has(file)) {
        await route.abort("failed");
        return;
      }
      await route.continue();
    });

    await page.goto("/en/", { waitUntil: "networkidle" });
    const toggle = await getAnimationsToggle(page, isMobile);
    await toggle.click();

    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(toggle).toHaveAttribute(
      "aria-label",
      "Animations unavailable — click to retry",
    );
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(0);
    await expect(page.locator(".scene img.glass").first()).toHaveCSS("opacity", "1");

    await closeMobileNavIfOpen(page, isMobile);
    await page.locator('button[data-plant="lavanda"]').click();
    const balloon = page.getByRole("dialog", { name: "Lavender — PHP" });
    await expect(balloon).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(balloon).toHaveCount(0);

    // 2. Fresh page: mount stage, then force WEBGL_lose_context.
    await page.unroute("**/_next/static/chunks/*.js");
    await page.goto("/en/", { waitUntil: "networkidle" });

    const toggle2 = await getAnimationsToggle(page, isMobile);
    await toggle2.click();
    await expect(toggle2).toHaveAttribute("aria-pressed", "true", { timeout: 10000 });
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(1);

    await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>("[data-garden-canvas]");
      const gl = canvas?.getContext("webgl2");
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    });

    await expect(toggle2).toHaveAttribute("aria-pressed", "false");
    await expect(toggle2).toHaveAttribute(
      "aria-label",
      "Animations unavailable — click to retry",
    );
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(0);
    await expect(page.locator(".scene img.glass").first()).toHaveCSS("opacity", "1");
    await expect(page.locator(".scene img.plant-img").first()).toHaveCSS("opacity", "1");

    await closeMobileNavIfOpen(page, isMobile);
    await page.locator('button[data-plant="lavanda"]').click();
    await expect(page.getByRole("dialog", { name: "Lavender — PHP" })).toBeVisible();
    await page.keyboard.press("Escape");

    if (isMobile) {
      await page.getByTestId("garden-tablet-mobile-cta").click();
    } else {
      await page.locator('button[data-garden-tablet="true"]').click();
    }
    const tabletDialog = page.getByTestId("resume-tablet-dialog");
    await expect(tabletDialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tabletDialog).not.toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test("all 14 plants keep identical position and dimensions between static DOM (OFF) and PixiJS stage (ON), including bromelia", async ({
    page,
    isMobile,
  }) => {
    await page.addInitScript(() => {
      window.__GARDEN_TEST_OVERRIDES__ = {
        allowSoftwareWebGL: true,
        disablePerfWatchdog: true,
        hardwareConcurrency: 2,
      };
    });

    await page.goto("/pt-br/", { waitUntil: "networkidle" });

    const domRects = await page.evaluate(() => {
      const scene = document.querySelector<HTMLElement>(".garden-scene");
      if (!scene) return {};
      const sr = scene.getBoundingClientRect();
      const out: Record<string, { x: number; y: number; width: number; height: number }> = {};
      for (const visual of document.querySelectorAll<HTMLElement>("[data-plant-visual]")) {
        const id = visual.getAttribute("data-plant-visual");
        const img = visual.querySelector<HTMLImageElement>("img.plant-img");
        if (!id || !img) continue;
        const r = img.getBoundingClientRect();
        out[id] = {
          x: r.left - sr.left,
          y: r.top - sr.top,
          width: r.width,
          height: r.height,
        };
      }
      return out;
    });

    const plantIds = Object.keys(domRects);
    expect(plantIds).toHaveLength(14);
    expect(domRects.bromelia).toBeDefined();

    const toggle = await getAnimationsToggle(page, isMobile);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true", { timeout: 10000 });
    await expect(page.locator("[data-garden-pixi-layer]")).toHaveCSS("opacity", "1");

    const pixiRects = await page.evaluate(() => window.__GARDEN_STAGE_RECTS__ ?? {});

    for (const id of plantIds) {
      const dom = domRects[id]!;
      const pixi = pixiRects[id];
      expect(pixi, `missing Pixi sprite rect for ${id}`).toBeDefined();
      expect(Math.abs(pixi!.x - dom.x), `${id} x parity`).toBeLessThanOrEqual(1.5);
      expect(Math.abs(pixi!.y - dom.y), `${id} y parity`).toBeLessThanOrEqual(1.5);
      expect(Math.abs(pixi!.width - dom.width), `${id} width parity`).toBeLessThanOrEqual(1.5);
      expect(Math.abs(pixi!.height - dom.height), `${id} height parity`).toBeLessThanOrEqual(1.5);
    }
  });

  test("plant modal close works cleanly with animations OFF and ON (PixiJS + GSAP spores) across desktop and mobile", async ({
    page,
    isMobile,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.addInitScript(() => {
      window.__GARDEN_TEST_OVERRIDES__ = {
        allowSoftwareWebGL: true,
        disablePerfWatchdog: true,
        hardwareConcurrency: 2,
      };
    });

    await page.goto("/pt-br/", { waitUntil: "networkidle" });
    const toggle = await getAnimationsToggle(page, isMobile);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(0);
    await closeMobileNavIfOpen(page, isMobile);

    // 1. Animations OFF: CSS-only organic dissolution without PixiJS canvas.
    const lavanda = await getPlantAnchorPoint(page, "lavanda");
    await lavanda.btn.click({ position: { x: lavanda.relX, y: lavanda.relY } });
    const lavDialog = page.getByRole("dialog", { name: "Lavanda — PHP" });
    await expect(lavDialog).toBeVisible();
    await expect(lavDialog).toHaveAttribute("data-state", "open");
    await expect(lavDialog).toHaveCSS("filter", "none");
    await expect(lavDialog).toHaveCSS("mask-image", "none");

    await page.keyboard.press("Escape");
    await expect(lavDialog).toHaveCount(0);
    await expect(lavanda.btn).toHaveAttribute("aria-expanded", "false");

    // 2. Animations ON: PixiJS canvas + GSAP microparticle dissolution active.
    const toggleForOn = await getAnimationsToggle(page, isMobile);
    await toggleForOn.click();
    await expect(toggleForOn).toHaveAttribute("aria-pressed", "true", { timeout: 10000 });
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(1);
    await expect(page.locator("[data-garden-pixi-layer]")).toHaveCSS("opacity", "1");
    await closeMobileNavIfOpen(page, isMobile);
    await expect(page.locator(".scene img.plant-img").first()).toHaveCSS("opacity", "0");

    await lavanda.btn.click({ position: { x: lavanda.relX, y: lavanda.relY } });
    await expect(lavDialog).toBeVisible();
    await expect(lavDialog).toHaveAttribute("data-state", "open");
    await expect(lavDialog).toHaveCSS("filter", "none");
    await expect(lavDialog).toHaveCSS("mask-image", "none");
    await page.keyboard.press("Escape");
    await expect(lavDialog).toHaveCount(0);

    const girassol = await getPlantAnchorPoint(page, "girassol");
    const girDialog = page.getByRole("dialog", { name: /^Girassol — / });
    if (isMobile) {
      await girassol.btn.click({ position: { x: girassol.relX, y: girassol.relY } });
      await expect(girDialog).toBeVisible();
      await expect(girDialog).toHaveAttribute("data-state", "open");
      await girDialog.getByRole("button", { name: "Fechar cartão" }).click();
    } else {
      await page.mouse.move(girassol.x, girassol.y);
      await expect(girDialog).toBeVisible();
      await expect(girDialog).toHaveAttribute("data-state", "open");
      await page.mouse.move(10, 10);
    }
    await expect(girDialog).toHaveCount(0);

    // 3. Toggle animations back OFF after dissolution -> clean teardown & static visual parity.
    const toggleForOff = await getAnimationsToggle(page, isMobile);
    await toggleForOff.click();
    await expect(toggleForOff).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(0);
    await expect(page.locator(".scene img.plant-img").first()).toHaveCSS("opacity", "1");
    await expect(page.locator(".scene img.glass").first()).toHaveCSS("opacity", "1");

    expect(pageErrors).toEqual([]);
  });

  test("desktop organic leaf sway with animations ON preserves 14-plant parity, alpha hitboxes, hover reaction, and modals cleanly", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "desktop organic leaf sway test");

    const { pageErrors, consoleErrors } = attachGardenErrorCollectors(page);

    await page.addInitScript(() => {
      window.__GARDEN_TEST_OVERRIDES__ = {
        allowSoftwareWebGL: true,
        disablePerfWatchdog: true,
        hardwareConcurrency: 2,
      };
    });

    await page.goto("/pt-br/", { waitUntil: "networkidle" });

    const beforeData = await page.evaluate(() => {
      const scene = document.querySelector<HTMLElement>(".garden-scene");
      if (!scene) return { domRects: {}, buttonBoxes: {} };
      const sr = scene.getBoundingClientRect();
      const domRects: Record<string, { x: number; y: number; width: number; height: number }> = {};
      const buttonBoxes: Record<string, { x: number; y: number; width: number; height: number }> = {};
      for (const visual of document.querySelectorAll<HTMLElement>("[data-plant-visual]")) {
        const id = visual.getAttribute("data-plant-visual");
        const img = visual.querySelector<HTMLImageElement>("img.plant-img");
        if (!id || !img) continue;
        const r = img.getBoundingClientRect();
        domRects[id] = { x: r.left - sr.left, y: r.top - sr.top, width: r.width, height: r.height };
      }
      for (const btn of document.querySelectorAll<HTMLElement>("button[data-plant]")) {
        const id = btn.getAttribute("data-plant");
        if (!id) continue;
        const r = btn.getBoundingClientRect();
        buttonBoxes[id] = { x: r.x, y: r.y, width: r.width, height: r.height };
      }
      return { domRects, buttonBoxes };
    });

    const plantIds = Object.keys(beforeData.domRects);
    expect(plantIds).toHaveLength(14);

    const toggle = await getAnimationsToggle(page, isMobile);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true", { timeout: 10000 });
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(1);
    await expect(page.locator("[data-garden-pixi-layer]")).toHaveCSS("opacity", "1");

    // Let MeshPlane foliage sway ticker advance several frames.
    await page.waitForTimeout(220);

    const pixiRects = await page.evaluate(() => window.__GARDEN_STAGE_RECTS__ ?? {});
    for (const id of plantIds) {
      const dom = beforeData.domRects[id]!;
      const pixi = pixiRects[id];
      expect(pixi, `missing Pixi rect for ${id}`).toBeDefined();
      expect(Math.abs(pixi!.x - dom.x), `${id} x parity`).toBeLessThanOrEqual(1.5);
      expect(Math.abs(pixi!.y - dom.y), `${id} y parity`).toBeLessThanOrEqual(1.5);
      expect(Math.abs(pixi!.width - dom.width), `${id} width parity`).toBeLessThanOrEqual(1.5);
      expect(Math.abs(pixi!.height - dom.height), `${id} height parity`).toBeLessThanOrEqual(1.5);
    }

    // Interactive alpha hitboxes stay geometrically locked while foliage sways.
    const afterBoxes = await page.evaluate(() => {
      const out: Record<string, { x: number; y: number; width: number; height: number }> = {};
      for (const btn of document.querySelectorAll<HTMLElement>("button[data-plant]")) {
        const id = btn.getAttribute("data-plant");
        if (!id) continue;
        const r = btn.getBoundingClientRect();
        out[id] = { x: r.x, y: r.y, width: r.width, height: r.height };
      }
      return out;
    });
    expect(afterBoxes).toEqual(beforeData.buttonBoxes);

    // Transparent corner of lavanda must not trigger hover while animations are ON.
    const lavBox = beforeData.buttonBoxes.lavanda!;
    const cornerHit = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.getAttribute("data-plant") ?? null,
      { x: lavBox.x + 3, y: lavBox.y + 3 },
    );
    expect(cornerHit).not.toBe("lavanda");
    await page.mouse.move(lavBox.x + 3, lavBox.y + 3);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Hovering lavanda triggers plant foliage spring kick and opens modal cleanly.
    const lavanda = await getPlantAnchorPoint(page, "lavanda");
    await page.mouse.move(lavanda.x, lavanda.y);
    const lavDialog = page.getByRole("dialog", { name: "Lavanda — PHP" });
    await expect(lavDialog).toBeVisible();
    await expect(lavDialog).toHaveAttribute("data-state", "open");
    await page.mouse.move(10, 10);
    await expect(lavDialog).toHaveCount(0);

    // Clicking bromelia pins modal and Escape closes + restores focus.
    const bromelia = await getPlantAnchorPoint(page, "bromelia");
    await page.mouse.click(bromelia.x, bromelia.y);
    const bromDialog = page.getByRole("dialog", { name: /^Bromélia — / });
    await expect(bromDialog).toBeVisible();
    await expect(bromDialog).toHaveAttribute("data-pinned", "true");
    await page.keyboard.press("Escape");
    await expect(bromDialog).toHaveCount(0);
    await expect(bromelia.btn).toBeFocused();

    // Toggle OFF -> ON cleanly with MeshPlane + mipmaps and re-check parity.
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(0);

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true", { timeout: 10000 });
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(1);
    const reenabledRects = await page.evaluate(() => window.__GARDEN_STAGE_RECTS__ ?? {});
    for (const id of plantIds) {
      expect(reenabledRects[id], `missing Pixi rect after re-enable for ${id}`).toBeDefined();
    }

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("butterfly enters and lands initially on lavanda with aura, clears on OFF, and restarts cleanly on ON -> OFF -> ON", async ({
    page,
    isMobile,
  }) => {
    const { pageErrors, consoleErrors } = attachGardenErrorCollectors(page);

    await page.addInitScript(() => {
      window.__GARDEN_TEST_OVERRIDES__ = {
        allowSoftwareWebGL: true,
        disablePerfWatchdog: true,
        hardwareConcurrency: 2,
      };
    });

    await page.goto("/pt-br/", { waitUntil: "networkidle" });
    const toggle = await getAnimationsToggle(page, isMobile);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(await page.evaluate(() => window.__GARDEN_BUTTERFLY_STATE__)).toBeUndefined();

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true", { timeout: 10000 });
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(1);
    await expect(page.locator("[data-garden-pixi-layer]")).toHaveCSS("opacity", "1");
    await closeMobileNavIfOpen(page, isMobile);

    const earlyState = await page.evaluate(() => window.__GARDEN_BUTTERFLY_STATE__);
    expect(earlyState?.active).toBe(true);
    expect(earlyState?.phase === "entering" ? earlyState.targetPlantId : earlyState?.landedPlantId).toBe(
      "lavanda",
    );

    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const s = window.__GARDEN_BUTTERFLY_STATE__;
            return Boolean(
              s?.active &&
                s.phase === "landed" &&
                s.landedPlantId === "lavanda" &&
                s.activeAuraPlants.includes("lavanda"),
            );
          }),
        { timeout: 10000 },
      )
      .toBe(true);

    // Toggle OFF: tears down stage and clears butterfly debug state.
    const toggleForOff = await getAnimationsToggle(page, isMobile);
    await toggleForOff.click();
    await expect(toggleForOff).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(0);
    expect(await page.evaluate(() => window.__GARDEN_BUTTERFLY_STATE__)).toBeUndefined();

    // Toggle back ON: restarts butterfly & aura cleanly with zero cache/texture errors.
    await toggleForOff.click();
    await expect(toggleForOff).toHaveAttribute("aria-pressed", "true", { timeout: 10000 });
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(1);
    await expect(page.locator("[data-garden-pixi-layer]")).toHaveCSS("opacity", "1");
    await closeMobileNavIfOpen(page, isMobile);

    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const s = window.__GARDEN_BUTTERFLY_STATE__;
            return Boolean(
              s?.active &&
                s.phase === "landed" &&
                s.landedPlantId === "lavanda" &&
                s.activeAuraPlants.includes("lavanda"),
            );
          }),
        { timeout: 10000 },
      )
      .toBe(true);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("desktop hover activates plant aura in activeAuraPlants alongside butterfly state and clears on hover exit", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "desktop mouse hover aura test");

    const { pageErrors, consoleErrors } = attachGardenErrorCollectors(page);

    await page.addInitScript(() => {
      window.__GARDEN_TEST_OVERRIDES__ = {
        allowSoftwareWebGL: true,
        disablePerfWatchdog: true,
        hardwareConcurrency: 2,
      };
    });

    await page.goto("/pt-br/", { waitUntil: "networkidle" });
    const toggle = await getAnimationsToggle(page, isMobile);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true", { timeout: 10000 });
    await expect(page.locator("[data-garden-pixi-layer]")).toHaveCSS("opacity", "1");

    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const s = window.__GARDEN_BUTTERFLY_STATE__;
            return Boolean(
              s?.active &&
                s.phase === "landed" &&
                s.landedPlantId === "lavanda" &&
                s.activeAuraPlants.includes("lavanda"),
            );
          }),
        { timeout: 10000 },
      )
      .toBe(true);

    const bromelia = await getPlantAnchorPoint(page, "bromelia");
    await page.mouse.move(bromelia.x, bromelia.y);

    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const s = window.__GARDEN_BUTTERFLY_STATE__;
            return Boolean(
              s?.active &&
                s.activeAuraPlants.includes("bromelia") &&
                (!s.landedPlantId || s.activeAuraPlants.includes(s.landedPlantId)),
            );
          }),
        { timeout: 5000 },
      )
      .toBe(true);

    const stateDuringHover = await page.evaluate(() => window.__GARDEN_BUTTERFLY_STATE__);
    expect(stateDuringHover?.active).toBe(true);
    expect(stateDuringHover?.activeAuraPlants).toContain("bromelia");
    if (stateDuringHover?.landedPlantId) {
      expect(stateDuringHover.activeAuraPlants).toContain(stateDuringHover.landedPlantId);
    }

    await page.mouse.move(10, 10);
    await expect
      .poll(() => page.evaluate(() => window.__GARDEN_BUTTERFLY_STATE__?.activeAuraPlants ?? []), {
        timeout: 5000,
      })
      .not.toContain("bromelia");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("prefers-reduced-motion: reduce keeps animations OFF and never activates butterfly or aura automatically", async ({
    page,
    isMobile,
  }) => {
    const { pageErrors, consoleErrors } = attachGardenErrorCollectors(page);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(() => {
      localStorage.setItem("cb-garden-animations", "on");
      window.__GARDEN_TEST_OVERRIDES__ = {
        allowSoftwareWebGL: true,
        hardwareConcurrency: 8,
        deviceMemoryGb: 8,
        effectiveType: "4g",
        downlink: 10,
        rtt: 50,
        domInteractiveMs: 300,
        loadEventEndMs: 500,
        mainThreadMaxFrameMs: 16,
        mainThreadMedianFrameMs: 16,
      };
    });

    await page.goto("/pt-br/", { waitUntil: "networkidle" });
    await page.waitForTimeout(900);

    const toggle = await getAnimationsToggle(page, isMobile);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("[data-garden-canvas]")).toHaveCount(0);
    expect(await page.evaluate(() => window.__GARDEN_BUTTERFLY_STATE__)).toBeUndefined();
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});

const PLANT_ANCHORS = {
  lavanda: [0.5259, 0.5472],
  girassol: [0.5037, 0.2694],
  rosa: [0.5519, 0.3583],
  orquidea: [0.437, 0.7083],
  bromelia: [0.4458, 0.3139],
  espada: [0.5, 0.7083],
} as const;

type TrackedBalloonTransition = {
  kind: "dialog" | "backdrop" | "connector";
  state: string;
  pointerEvents?: string;
  transitionDuration?: string;
  hasMask?: boolean;
  settledBorderColor?: string;
  settledBoxShadow?: string;
  settledBorderRadius?: string;
  settledFilter?: string;
};

async function getPlantAnchorPoint(page: Page, id: keyof typeof PLANT_ANCHORS) {
  const btn = page.locator(`button[data-plant="${id}"]`);
  const box = await btn.boundingBox();
  expect(box, `boundingBox for ${id}`).not.toBeNull();
  const [ax, ay] = PLANT_ANCHORS[id];
  return {
    btn,
    x: box!.x + box!.width * ax,
    y: box!.y + box!.height * ay,
    relX: box!.width * ax,
    relY: box!.height * ay,
  };
}

async function installBalloonTransitionTracker(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as {
      __balloonTransitions?: TrackedBalloonTransition[];
      __balloonObserver?: MutationObserver;
    };
    w.__balloonObserver?.disconnect();
    w.__balloonTransitions = [];

    const classify = (el: Element): "dialog" | "backdrop" | "connector" | null => {
      if (el.getAttribute("role") === "dialog") return "dialog";
      if (el.classList.contains("balloon-backdrop")) return "backdrop";
      if (el.classList.contains("garden-connector")) return "connector";
      return null;
    };

    const record = (el: Element) => {
      const kind = classify(el);
      if (!kind) return;
      const state = el.getAttribute("data-state") ?? "";
      if (state === "exiting") {
        const cs = getComputedStyle(el);
        const maskImage =
          cs.getPropertyValue("mask-image") ||
          cs.getPropertyValue("-webkit-mask-image") ||
          "none";
        const entry: TrackedBalloonTransition = {
          kind,
          state,
          pointerEvents: cs.pointerEvents,
          transitionDuration: cs.transitionDuration,
          hasMask: maskImage !== "none",
        };
        w.__balloonTransitions?.push(entry);

        if (kind === "dialog") {
          const sampleExiting = () => {
            if (!el.isConnected || el.getAttribute("data-state") !== "exiting") return false;
            const cur = getComputedStyle(el);
            entry.settledBorderColor = cur.borderColor;
            entry.settledBoxShadow = cur.boxShadow;
            entry.settledBorderRadius = cur.borderRadius;
            entry.settledFilter = cur.filter;
            return true;
          };
          const tick = () => {
            if (sampleExiting()) {
              requestAnimationFrame(tick);
            }
          };
          requestAnimationFrame(tick);
          window.setTimeout(() => {
            sampleExiting();
          }, 140);
        }
      } else {
        w.__balloonTransitions?.push({ kind, state });
      }
    };

    const root = document.querySelector(".scene");
    if (!root) return;
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === "attributes" && m.target instanceof Element) {
          record(m.target);
        } else if (m.type === "childList") {
          for (const node of m.addedNodes) {
            if (node instanceof Element) {
              record(node);
            }
          }
        }
      }
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-state"],
    });
    w.__balloonObserver = observer;
  });
}

async function clearTrackedTransitions(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __balloonTransitions?: TrackedBalloonTransition[] };
    w.__balloonTransitions = [];
  });
}

async function getTrackedTransitions(page: Page): Promise<TrackedBalloonTransition[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __balloonTransitions?: TrackedBalloonTransition[] };
    return w.__balloonTransitions ?? [];
  });
}

async function waitTwoFrames(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

test.describe("garden modal organic dissolution", () => {
  test("desktop modal transitions smoothly through organic exit on mouse-out, close button, Escape, and scroll auto-close with crisp open text", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "desktop organic dissolution test");

    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/pt-br/");
    await installBalloonTransitionTracker(page);

    const lavanda = await getPlantAnchorPoint(page, "lavanda");
    const girassol = await getPlantAnchorPoint(page, "girassol");
    const lavDialog = page.getByRole("dialog", { name: "Lavanda — PHP" });
    const girDialog = page.getByRole("dialog", { name: /^Girassol — / });
    const connector = page.locator(".garden-connector");

    // 1. Mouse-out after hover: crisp when open, feathered masked exit, full unmount.
    await clearTrackedTransitions(page);
    await page.mouse.move(lavanda.x, lavanda.y);
    await expect(lavDialog).toBeVisible();
    await expect(lavDialog).toHaveAttribute("data-state", "open");
    await expect(lavDialog).toHaveAttribute("data-pinned", "false");
    await expect(lavDialog).toHaveCSS("opacity", "1");
    await expect(lavDialog).toHaveCSS("filter", "none");
    await expect(lavDialog).toHaveCSS("mask-image", "none");

    await page.mouse.move(10, 10);
    await expect(lavDialog).toHaveCount(0);
    await expect(connector).toHaveCount(0);
    await expect(lavanda.btn).toHaveAttribute("aria-expanded", "false");

    let transitions = await getTrackedTransitions(page);
    const desktopExit = transitions.find((t) => t.kind === "dialog" && t.state === "exiting");
    expect(desktopExit).toBeDefined();
    expect(desktopExit?.pointerEvents).toBe("none");
    expect(desktopExit?.hasMask).toBe(true);
    expect(desktopExit?.settledBorderColor).toBe("rgba(0, 0, 0, 0)");
    expect(desktopExit?.settledBoxShadow).toBe("none");
    expect(desktopExit?.settledFilter).toContain("blur(");
    expect(parseFloat(desktopExit?.settledBorderRadius ?? "0")).toBeGreaterThan(20);
    expect(parseFloat(desktopExit?.transitionDuration ?? "0")).toBeGreaterThan(0);

    // 2. Click-pin + close button (×): must restore focus without re-opening via onFocus.
    await clearTrackedTransitions(page);
    await page.mouse.click(lavanda.x, lavanda.y);
    await expect(lavDialog).toBeVisible();
    await expect(lavDialog).toHaveAttribute("data-state", "open");
    await expect(lavDialog).toHaveAttribute("data-pinned", "true");

    await lavDialog.getByRole("button", { name: "Fechar cartão" }).click();
    await expect(lavDialog).toHaveCount(0);
    await expect(connector).toHaveCount(0);
    await waitTwoFrames(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(lavanda.btn).toBeFocused();
    await expect(lavanda.btn).toHaveAttribute("aria-expanded", "false");

    transitions = await getTrackedTransitions(page);
    expect(transitions.some((t) => t.kind === "dialog" && t.state === "exiting")).toBe(true);

    // 3. Hover (unpinned, focus elsewhere) + Escape: dissolves cleanly without re-opening.
    await clearTrackedTransitions(page);
    await page.mouse.move(girassol.x, girassol.y);
    await expect(girDialog).toBeVisible();
    await expect(girDialog).toHaveAttribute("data-state", "open");
    await expect(girDialog).toHaveAttribute("data-pinned", "false");

    await page.keyboard.press("Escape");
    await expect(girDialog).toHaveCount(0);
    await expect(connector).toHaveCount(0);
    await waitTwoFrames(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(girassol.btn).toHaveAttribute("aria-expanded", "false");

    transitions = await getTrackedTransitions(page);
    expect(transitions.some((t) => t.kind === "dialog" && t.state === "exiting")).toBe(true);

    // 4. Scroll IntersectionObserver auto-close on pinned plant: smooth exit, stays closed on scroll back.
    await clearTrackedTransitions(page);
    await page.mouse.click(lavanda.x, lavanda.y);
    await expect(lavDialog).toBeVisible();
    await expect(lavDialog).toHaveAttribute("data-state", "open");
    await expect(lavDialog).toHaveAttribute("data-pinned", "true");

    await page.evaluate(() => {
      document.getElementById("h-featured")?.scrollIntoView({ behavior: "instant" });
      window.scrollBy(0, 400);
    });
    await expect(lavDialog).toHaveCount(0);
    await expect(connector).toHaveCount(0);

    transitions = await getTrackedTransitions(page);
    expect(transitions.some((t) => t.kind === "dialog" && t.state === "exiting")).toBe(true);

    await page.evaluate(() => window.scrollTo(0, 0));
    await waitTwoFrames(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(lavanda.btn).toHaveAttribute("aria-expanded", "false");

    expect(pageErrors).toEqual([]);
  });

  test("mobile bottom-sheet dissolves smoothly on close button, Escape, and backdrop without leaving modal or backdrop stuck", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 390, height: 720 });
    await page.goto("/pt-br/");
    await installBalloonTransitionTracker(page);

    const lavanda = await getPlantAnchorPoint(page, "lavanda");
    const girassol = await getPlantAnchorPoint(page, "girassol");
    const rosa = await getPlantAnchorPoint(page, "rosa");
    const backdrop = page.locator(".balloon-backdrop");

    // 1. Close button
    await clearTrackedTransitions(page);
    await lavanda.btn.click({ position: { x: lavanda.relX, y: lavanda.relY } });
    const lavDialog = page.getByRole("dialog", { name: "Lavanda — PHP" });
    await expect(lavDialog).toBeVisible();
    await expect(lavDialog).toHaveClass(/is-mobile/);
    await expect(lavDialog).toHaveAttribute("data-state", "open");
    await expect(lavDialog).toHaveCSS("filter", "none");
    await expect(backdrop).toBeVisible();

    await lavDialog.getByRole("button", { name: "Fechar cartão" }).click();
    await expect(lavDialog).toHaveCount(0);
    await expect(backdrop).toHaveCount(0);
    expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe("hidden");

    let transitions = await getTrackedTransitions(page);
    const mobileExit = transitions.find((t) => t.kind === "dialog" && t.state === "exiting");
    expect(mobileExit).toBeDefined();
    expect(mobileExit?.pointerEvents).toBe("none");
    expect(mobileExit?.hasMask).toBe(true);
    expect(mobileExit?.settledBorderColor).toBe("rgba(0, 0, 0, 0)");
    expect(mobileExit?.settledBoxShadow).toBe("none");
    expect(mobileExit?.settledFilter).toContain("blur(");
    expect(parseFloat(mobileExit?.settledBorderRadius ?? "0")).toBeGreaterThan(20);
    expect(
      transitions.some(
        (t) => t.kind === "backdrop" && t.state === "exiting" && t.pointerEvents === "none",
      ),
    ).toBe(true);

    // 2. Escape
    await clearTrackedTransitions(page);
    await girassol.btn.click({ position: { x: girassol.relX, y: girassol.relY } });
    const girDialog = page.getByRole("dialog", { name: /^Girassol — / });
    await expect(girDialog).toBeVisible();
    await expect(girDialog).toHaveAttribute("data-state", "open");

    await page.keyboard.press("Escape");
    await expect(girDialog).toHaveCount(0);
    await expect(backdrop).toHaveCount(0);
    expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe("hidden");

    transitions = await getTrackedTransitions(page);
    expect(transitions.some((t) => t.kind === "dialog" && t.state === "exiting")).toBe(true);
    expect(transitions.some((t) => t.kind === "backdrop" && t.state === "exiting")).toBe(true);

    // 3. Backdrop tap
    await clearTrackedTransitions(page);
    await rosa.btn.click({ position: { x: rosa.relX, y: rosa.relY } });
    const rosaDialog = page.getByRole("dialog", { name: /^Rosa do Deserto — / });
    await expect(rosaDialog).toBeVisible();
    await expect(rosaDialog).toHaveAttribute("data-state", "open");

    await backdrop.click({ position: { x: 10, y: 10 } });
    await expect(rosaDialog).toHaveCount(0);
    await expect(backdrop).toHaveCount(0);
    expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe("hidden");

    transitions = await getTrackedTransitions(page);
    expect(transitions.some((t) => t.kind === "dialog" && t.state === "exiting")).toBe(true);
    expect(transitions.some((t) => t.kind === "backdrop" && t.state === "exiting")).toBe(true);

    expect(pageErrors).toEqual([]);
  });

  test("rapid plant switching on desktop (hover sequence, interrupting exit, and sequential click-pin) leaves no stuck dialogs or corrupted state", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "desktop rapid switch test");

    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/pt-br/");

    const lavanda = await getPlantAnchorPoint(page, "lavanda");
    const bromelia = await getPlantAnchorPoint(page, "bromelia");
    const girassol = await getPlantAnchorPoint(page, "girassol");
    const espada = await getPlantAnchorPoint(page, "espada");

    // Rapid hover sequence across 4 plants in alternating quadrants so each target
    // remains unobstructed by the previously opened balloon.
    await page.mouse.move(lavanda.x, lavanda.y);
    await page.mouse.move(bromelia.x, bromelia.y);
    await page.mouse.move(girassol.x, girassol.y);
    await page.mouse.move(espada.x, espada.y);

    const espadaHoverDialog = page.getByRole("dialog", { name: /^Espada-de-são-jorge — / });
    await expect(espadaHoverDialog).toBeVisible();
    await expect(espadaHoverDialog).toHaveAttribute("data-state", "open");
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await expect(espadaHoverDialog).toHaveCSS("filter", "none");
    await expect(espadaHoverDialog).toHaveCSS("mask-image", "none");

    // Sequential click-pins across multiple plants.
    await page.mouse.click(lavanda.x, lavanda.y);
    const lavDialog = page.getByRole("dialog", { name: "Lavanda — PHP" });
    await expect(lavDialog).toBeVisible();
    await expect(lavDialog).toHaveAttribute("data-pinned", "true");
    await expect(page.getByRole("dialog")).toHaveCount(1);

    await page.mouse.click(bromelia.x, bromelia.y);
    const bromDialog = page.getByRole("dialog", { name: /^Bromélia — / });
    await expect(bromDialog).toBeVisible();
    await expect(bromDialog).toHaveAttribute("data-pinned", "true");
    await expect(page.getByRole("dialog")).toHaveCount(1);

    await page.mouse.click(girassol.x, girassol.y);
    const girDialog = page.getByRole("dialog", { name: /^Girassol — / });
    await expect(girDialog).toBeVisible();
    await expect(girDialog).toHaveAttribute("data-pinned", "true");
    await expect(page.getByRole("dialog")).toHaveCount(1);

    await page.mouse.click(espada.x, espada.y);
    const espDialog = page.getByRole("dialog", { name: /^Espada-de-são-jorge — / });
    await expect(espDialog).toBeVisible();
    await expect(espDialog).toHaveAttribute("data-pinned", "true");
    await expect(page.getByRole("dialog")).toHaveCount(1);

    // Interrupt close immediately by clicking another plant before exit finishes.
    await espDialog.getByRole("button", { name: "Fechar cartão" }).click();
    await page.mouse.click(lavanda.x, lavanda.y);
    await expect(lavDialog).toBeVisible();
    await expect(lavDialog).toHaveAttribute("data-state", "open");
    await expect(lavDialog).toHaveAttribute("data-pinned", "true");
    await expect(lavDialog).toHaveCSS("opacity", "1");
    await expect(lavDialog).toHaveCSS("filter", "none");
    await expect(lavDialog).toHaveCSS("mask-image", "none");
    await expect(page.getByRole("dialog")).toHaveCount(1);

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(lavanda.btn).toHaveAttribute("aria-expanded", "false");
    await expect(espada.btn).toHaveAttribute("aria-expanded", "false");

    expect(pageErrors).toEqual([]);
  });

  test("prefers-reduced-motion: reduce closes plant modals immediately without entering exiting phase", async ({
    page,
    isMobile,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/pt-br/");
    await installBalloonTransitionTracker(page);

    const lavanda = await getPlantAnchorPoint(page, "lavanda");
    const lavDialog = page.getByRole("dialog", { name: "Lavanda — PHP" });

    // 1. Escape close skips exiting phase completely.
    await clearTrackedTransitions(page);
    await lavanda.btn.click({ position: { x: lavanda.relX, y: lavanda.relY } });
    await expect(lavDialog).toBeVisible();
    await expect(lavDialog).toHaveAttribute("data-state", "open");

    await page.keyboard.press("Escape");
    await expect(lavDialog).toHaveCount(0);

    let transitions = await getTrackedTransitions(page);
    expect(transitions.filter((t) => t.state === "exiting")).toEqual([]);

    // 2. Close button skips exiting phase completely.
    await clearTrackedTransitions(page);
    await lavanda.btn.click({ position: { x: lavanda.relX, y: lavanda.relY } });
    await expect(lavDialog).toBeVisible();
    await expect(lavDialog).toHaveAttribute("data-state", "open");

    await lavDialog.getByRole("button", { name: "Fechar cartão" }).click();
    await expect(lavDialog).toHaveCount(0);

    transitions = await getTrackedTransitions(page);
    expect(transitions.filter((t) => t.state === "exiting")).toEqual([]);

    // 3. Desktop mouse-out skips exiting phase completely.
    if (!isMobile) {
      await clearTrackedTransitions(page);
      const girassol = await getPlantAnchorPoint(page, "girassol");
      const girDialog = page.getByRole("dialog", { name: /^Girassol — / });
      await page.mouse.move(girassol.x, girassol.y);
      await expect(girDialog).toBeVisible();
      await expect(girDialog).toHaveAttribute("data-state", "open");

      await page.mouse.move(10, 10);
      await expect(girDialog).toHaveCount(0);

      transitions = await getTrackedTransitions(page);
      expect(transitions.filter((t) => t.state === "exiting")).toEqual([]);
    }

    expect(pageErrors).toEqual([]);
  });
});
