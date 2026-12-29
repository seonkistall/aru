import { tIn } from "@/lib/i18n/server";
import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { openReportTab } from "./support/quiz";
import { fontsReady } from "./support/fonts";

/**
 * The phone layout, measured in a browser: every control big enough, inside the screen,
 * showing its whole label, and not under something else.
 *
 * 2026-12 redesign. The old landing callout, the /studio text editor and the report's
 * two-button commerce row no longer exist. What each case held moved with the thing it was
 * about: the first tap on `/`, the two buttons under the card on /studio, the shop link on
 * each product card, the first shop button on /care. The tab bar is new, fixed over every
 * screen someone comes back to, so it has cases of its own.
 */
const languages = ["ko", "en", "ja", "zh", "ar"] as const;
const survey = {
  type: "복합성",
  concerns: ["모공", "유분"],
  budget: 29000,
  avoid: [],
  category: "토너",
  feel: { bare: 1, noon: 3, react: 1 },
};
/** Breakouts put the consultation link and its line above the products on /care. */
const breakouts = { ...survey, concerns: ["트러블", "민감"], category: "세럼", budget: 999999 };
const DAY = 86_400_000;

type Seed = { lang?: string; survey?: object | null; startedDaysAgo?: number | null; logged?: boolean };

/** Device storage as a visitor would have it. With a survey they also have a last result,
 *  which is what /log and the landing page read. */
const seed = (target: Page | BrowserContext, { lang = "ko", survey: answers = null, startedDaysAgo = null, logged = false }: Seed = {}) =>
  target.addInitScript(
    ({ l, s, started, now, week }) => {
      if (sessionStorage.getItem("__seeded")) return;
      sessionStorage.setItem("__seeded", "1");
      localStorage.setItem("aru.lang", l);
      if (s) {
        sessionStorage.setItem("gyeol_survey", JSON.stringify(s));
        localStorage.setItem("aru_last_result", JSON.stringify({ survey: s, scan: null, reads: null, ts: now }));
      }
      if (started) {
        localStorage.setItem("gyeol_purchases", JSON.stringify([{ id: "layout-use", sku_id: "cr3", name: "레드 블레미쉬 수분 크림", confirmedUse: true, ts: started }]));
      }
      if (week) {
        const row = { base: "jelly", shine: 1, thirst: 1, quick: 1 };
        localStorage.setItem("aru_skin_log_v1", JSON.stringify([2, 1, 0].map((ago) => ({ ...row, ts: now - ago * week }))));
      }
    },
    { l: lang, s: answers, started: startedDaysAgo === null ? 0 : Date.now() - startedDaysAgo * DAY, now: Date.now(), week: logged ? 7 * DAY : 0 },
  );

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box, `${locator} has no box`).not.toBeNull();
  return box!;
}

async function expectInsideViewport(page: Page, locator: Locator) {
  const box = await boxOf(locator);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
}

async function expectTapHeight(locator: Locator) {
  expect((await boxOf(locator)).height).toBeGreaterThanOrEqual(44);
}

/** The label fits the box it is drawn in: nothing overflows the screen when it does not,
 *  the words are just cut. */
async function expectWholeLabel(locator: Locator, what: string) {
  const { scrollWidth, clientWidth, text } = await locator.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
    text: element.textContent?.trim().slice(0, 40) ?? "",
  }));
  expect(scrollWidth, `${what} "${text}" is clipped: content ${scrollWidth}px in a ${clientWidth}px box`).toBeLessThanOrEqual(clientWidth + 1);
}

/** Waits for a screen that is empty until the device store has been read. */
async function open(page: Page, route: string) {
  await page.goto(route);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  await fontsReady(page);
}

test("the landing page fits, and its first tap is on the first screen", async ({ browser }) => {
  test.setTimeout(120_000);
  for (const width of [320, 360, 393, 768]) {
    for (const lang of languages) {
      const context = await browser.newContext({ viewport: { width, height: width === 768 ? 1024 : 800 } });
      await seed(context, { lang });
      const page = await context.newPage();
      await open(page, "/");
      await expect(page.locator("html")).toHaveAttribute("lang", lang === "zh" ? "zh-CN" : lang);
      const headline = page.getByRole("heading", { level: 1 });
      await expectInsideViewport(page, headline);
      // The coloured block clips what leaves it, so a headline too wide for it never widens
      // the page: it is only cut.
      await expectWholeLabel(headline, `${lang} at ${width}`);
      const primary = page.locator("[data-primary-action='scan']");
      await expectInsideViewport(page, primary);
      await expectTapHeight(primary);
      const { y, height } = await boxOf(primary);
      expect(y + height, `${lang} at ${width}: the button that opens the camera is below the first screen`).toBeLessThanOrEqual(page.viewportSize()!.height);

      // The dabs on the drawn face, which shrinks with the screen: each stays a full target,
      // and no two of them share a pixel.
      const dabs = page.locator("main section").first().getByRole("group").getByRole("button");
      await expect(dabs).toHaveCount(3);
      const boxes = await Promise.all((await dabs.all()).map(async (dab) => {
        await expectInsideViewport(page, dab);
        await expectTapHeight(dab);
        return boxOf(dab);
      }));
      for (const box of boxes) expect(box.width).toBeGreaterThanOrEqual(44);
      for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) {
        const apart = Math.hypot(boxes[a].x - boxes[b].x, boxes[a].y - boxes[b].y);
        expect(apart, `${lang} at ${width}: dabs ${a} and ${b}`).toBeGreaterThanOrEqual((boxes[a].width + boxes[b].width) / 2);
      }

      const layout = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        offenders: [...document.querySelectorAll("body *")]
          .map((element) => ({
            element: element.tagName.toLowerCase(),
            text: element.textContent?.trim().slice(0, 80),
            rect: element.getBoundingClientRect().toJSON(),
          }))
          .filter(({ rect }) => rect.left < -1 || rect.right > document.documentElement.clientWidth + 1),
      }));
      expect(
        layout.scrollWidth,
        JSON.stringify({ width, lang, offenders: layout.offenders }, null, 2),
      ).toBeLessThanOrEqual(width);
      await context.close();
    }
  }
});

test("camera fallback remains an accessible touch target", async ({ page }) => {
  await seed(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: () => Promise.reject(new DOMException("Denied for test", "NotAllowedError")),
      },
    });
  });
  await open(page, "/scan");
  await page.getByTestId("scan-start").click();
  await expect(page.getByTestId("scan-start")).toHaveCount(0);
  const fallback = page.getByRole("main").locator('a[href="/survey"]');
  await expect(fallback).toBeVisible();
  await expectTapHeight(fallback);
});

test("studio shows the whole card with both its buttons, without scrolling, in every locale", async ({ browser }) => {
  test.setTimeout(90_000);
  for (const lang of languages) {
    const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
    await seed(context, { lang, survey });
    const page = await context.newPage();
    await open(page, "/studio");
    const card = page.getByTestId("share-card");
    const controls = page.getByRole("main").getByRole("button");
    await expect(controls, `${lang}: two formats, share and save`).toHaveCount(4);

    for (const format of [0, 1]) {
      await controls.nth(format).click();
      await expect(controls.nth(format)).toHaveAttribute("aria-pressed", "true");
      await expectInsideViewport(page, card);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
      for (const control of await controls.all()) {
        await expectInsideViewport(page, control);
        await expectTapHeight(control);
        await expectWholeLabel(control, lang);
        const { y, height } = await boxOf(control);
        expect(y + height, `${lang}, format ${format}: a button is below the first screen`).toBeLessThanOrEqual(800);
      }
    }
    await context.close();
  }
});

test("routine reminder and privacy path are usable in the TWA viewport", async ({ page }) => {
  await seed(page, { survey });
  await open(page, "/report");
  await openReportTab(page, 2);

  const form = page.locator("form", { has: page.locator('input[type="email"]') });
  await expectTapHeight(form.getByRole("textbox"));
  await expectTapHeight(form.getByRole("button"));
  await expectTapHeight(form.locator("label", { has: page.getByRole("checkbox") }));

  const privacy = page.getByRole("main").locator('a[href="/privacy"]');
  await expect(privacy).toHaveCount(1);
  await expectTapHeight(privacy);
  await privacy.click();
  await expect(page).toHaveURL(/\/privacy$/);
});

/**
 * The live-camera screen, measured in a browser rather than asserted from source.
 *
 * Everything above this point visits `/scan` only in the camera-DENIED state, because
 * reaching `phase === "ready"` needs a real MediaStream. So the one screen a scanning
 * user actually looks at — the quality checklist, the consent toggles, the capture
 * button — had no pixel-level coverage at all, and the clipping fixed in cycle 22 was
 * caught by hand in a browser and pinned afterwards by a SOURCE contract
 * (`tests/mobile-layout-contract.test.ts`), which cannot see a laid-out box.
 *
 * `getUserMedia` is shimmed to a canvas `captureStream()`: a real MediaStream with a
 * live video track, so `openCamera` resolves on its first attempt, `watchCameraStream`
 * finds tracks to listen on, `stopMediaStream` has something to stop, and the page
 * reaches `ready` the same way it does on a phone. The landmarker is not mocked — it
 * may well fail to load here, and it does not have to succeed: the checklist, the
 * toggles and the capture button all render on `phase === "ready"` alone.
 *
 * 2026-12 redesign: the capture button is sticky at the bottom of the screen, so the last
 * control under it is checked too.
 */
const FAKE_CAMERA = () => {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 480;
  const context = canvas.getContext("2d")!;
  let tick = 0;
  const paint = () => {
    tick += 1;
    context.fillStyle = "#c98b6b";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = `rgb(${210 + (tick % 8)}, 176, 152)`;
    context.beginPath();
    context.ellipse(320, 240, 130, 170, 0, 0, Math.PI * 2);
    context.fill();
  };
  paint();
  setInterval(paint, 100);
  const stream = (canvas as HTMLCanvasElement & { captureStream(fps?: number): MediaStream })
    .captureStream(10);
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: async () => stream },
  });
};

test("the live camera screen does not clip or shrink its controls in any locale", async ({ browser }) => {
  test.setTimeout(180_000);
  for (const lang of languages) {
    const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
    await seed(context, { lang });
    await context.addInitScript(FAKE_CAMERA);
    const page = await context.newPage();
    await open(page, "/scan");

    await page.getByTestId("scan-start").click();
    // The quality checklist is the first thing `phase === "ready"` renders that has
    // text in it, and it is the element cycle 22 found clipped.
    const checklist = page.locator("main [data-quality-checklist]");
    await expect(checklist).toBeVisible({ timeout: 20_000 });

    const layout = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      offenders: [...document.querySelectorAll("main *")]
        .map((element) => ({
          element: element.tagName.toLowerCase(),
          text: element.textContent?.trim().slice(0, 60),
          rect: element.getBoundingClientRect().toJSON(),
        }))
        .filter(({ rect }) => rect.width > 0 && (rect.left < -1 || rect.right > document.documentElement.clientWidth + 1)),
      clipped: [...document.querySelectorAll("main *")]
        .filter((element) => element.children.length === 0 && (element.textContent || "").trim().length > 0)
        .map((element) => ({
          text: (element.textContent || "").trim().slice(0, 60),
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
        }))
        // A text node laid out wider than the box it sits in is the shape of the
        // cycle-22 defect: nothing overflows the viewport, the label is just cut. A box
        // one pixel wide is the screen-reader-only heading, which is cut on purpose.
        .filter((box) => box.clientWidth > 1 && box.scrollWidth > box.clientWidth + 1),
    }));

    expect(layout.scrollWidth, JSON.stringify({ lang, offenders: layout.offenders }, null, 2))
      .toBeLessThanOrEqual(360);
    expect(layout.clipped, `${lang}: text clipped inside its own box`).toEqual([]);

    const controls = page.locator("main button:visible, main a:visible, main input:visible");
    const count = await controls.count();
    expect(count, `${lang}: the ready screen rendered no controls to measure`).toBeGreaterThan(0);
    const small: string[] = [];
    for (let index = 0; index < count; index += 1) {
      const control = controls.nth(index);
      const box = await control.boundingBox();
      if (!box) continue;
      await expectInsideViewport(page, control);
      // A checkbox inside a <label> is not the tap target — the label is, and
      // `ScanControls`'s toggle rows are 52px tall for exactly that reason. Measuring
      // the 18px input instead would report three defects that do not exist, so the
      // control is judged on the box a finger actually lands on.
      const target = await control.evaluate((element) => {
        const label = element.closest("label");
        const rect = (label ?? element).getBoundingClientRect();
        return { width: rect.width, height: rect.height, wrapped: Boolean(label) };
      });
      if (target.height < 44 || target.width < 44) {
        small.push(`${(await control.textContent())?.trim().slice(0, 30)} ${target.width.toFixed(1)}x${target.height.toFixed(1)}`);
      }
    }
    expect(small, `${lang}: controls under 44px`).toEqual([]);
    expect(await lastControlAtTheEnd(page), `${lang}: the end of the screen`).toMatchObject({ reachable: true });
    await context.close();
  }
});

/** The runtime or the model, whichever is asked for first. */
const FACE_FILES = /vision_wasm|face_landmarker/;

test("the face files start loading while the browser is still asking for the camera", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 393, height: 852 } });
  await seed(context, { lang: "en" });
  // The prompt nobody has answered yet.
  await context.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => new Promise(() => {});
  });
  const page = await context.newPage();
  await open(page, "/scan");
  const asked = page.waitForRequest(FACE_FILES);
  await page.getByTestId("scan-start").click();
  await asked;
  await context.close();
});

test("a camera that is already refused downloads no face files", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 393, height: 852 } });
  await seed(context, { lang: "en" });
  await context.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("refused", "NotAllowedError");
    };
  });
  const page = await context.newPage();
  const asked: string[] = [];
  page.on("request", (request) => FACE_FILES.test(request.url()) && asked.push(request.url()));
  await open(page, "/scan");
  await page.getByTestId("scan-start").click();
  await expect(page.locator('main a[href="/survey"]')).toBeVisible();
  // Longer than the head start the files would have been given.
  await page.waitForTimeout(600);
  expect(asked).toEqual([]);
  await context.close();
});

test("a browser with WebGL off is told the guide failed, and not to fit a face into it for ever", async ({ browser }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({ viewport: { width: 393, height: 852 } });
  await seed(context, { lang: "en" });
  await context.addInitScript(FAKE_CAMERA);
  await context.addInitScript(() => {
    for (const kind of [HTMLCanvasElement, OffscreenCanvas]) {
      const original = kind.prototype.getContext as (...args: unknown[]) => unknown;
      kind.prototype.getContext = function (this: unknown, type: string, ...rest: unknown[]) {
        return /webgl/i.test(type) ? null : original.call(this, type, ...rest);
      } as never;
    }
  });
  const page = await context.newPage();
  await open(page, "/scan");
  // The comparison's numbers come with the camera, not with the photo: on a slow line they
  // came after the result was drawn, and the comparison was missing from it.
  const numbers = page.waitForResponse(async (response) => response.url().includes(".js") && /wobble"?:\{/.test(await response.text().catch(() => "")));
  await page.getByTestId("scan-start").click();
  await numbers;
  await expect(page.getByText(tIn("en", "얼굴 가이드를 불러오지 못했어요."))).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('main a[href="/survey"]').first()).toBeVisible();
  await context.close();
});

/**
 * The shop link on each product card, measured in a browser rather than asserted from source.
 *
 * This replaces the case about the report's commerce row (`placement=report_summary`),
 * whose out-link had once collapsed to a sliver beside the link to /care, in the paler
 * colour of the two. The row is gone and the card's own link (`placement=report_product`)
 * is now the only way out of /report that can earn anything, so it holds the same three
 * things: wide enough to tap, its whole label showing, and the loudest control in its card.
 * A width floor alone passes a box that cuts its label mid-word; a clipping check alone
 * passes a box that shows its whole label at 20px wide.
 */
test("the shop link on every product card is tappable, legible and the loudest thing on it", async ({ browser }) => {
  test.setTimeout(180_000);
  for (const width of [320, 360]) {
    for (const lang of languages) {
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      await seed(context, { lang, survey: breakouts });
      const page = await context.newPage();
      await open(page, "/report");
      await openReportTab(page, 1);

      const cards = page.getByTestId("product-card");
      await expect(cards, `${lang}: this seed gives three picks`).toHaveCount(3);
      for (const card of await cards.all()) {
        const buy = card.locator('a[href*="placement=report_product"]');
        const use = card.getByRole("button");
        await expect(buy).toHaveCount(1);
        await expect(use).toHaveCount(1);
        const what = `${lang} at ${width}`;
        for (const control of [buy, use]) {
          expect((await boxOf(control)).width, what).toBeGreaterThanOrEqual(44);
          await expectWholeLabel(control, what);
          await expectTapHeight(control);
          await expectInsideViewport(page, control);
        }
        expect((await boxOf(buy)).width, `${what}: the shop link is narrower than the button under it`).toBeGreaterThanOrEqual((await boxOf(use)).width);
        expect(await loudness(buy), `${what}: the shop link is not the loudest control on its card`).toBeGreaterThan(await loudness(use));
      }
      await context.close();
    }
  }
});

/** How far a control's fill stands from white paper, 0 to 1. An unfilled one is 0. */
const loudness = (locator: Locator) =>
  locator.evaluate((element) => {
    const [r, g, b, a = 1] = getComputedStyle(element).backgroundColor.match(/[\d.]+/g)!.map(Number);
    return a * (1 - (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255);
  });

test("/care puts the first shop on the first screen, and every shop button says it leads out", async ({ browser }) => {
  test.setTimeout(180_000);
  // Found at 360px on the old page: the clinic rows, which earn nothing, carried the
  // go-arrow while the merchant out-link carried none. The first shop is also the page's
  // reason to exist, so it has to be there before any scrolling, clear of the tab bar, and
  // with the longest text above it (a visitor who named breakouts).
  for (const lang of languages) {
    for (const [name, answers] of [["plain", survey], ["breakouts", breakouts]] as const) {
      const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
      await seed(context, { lang, survey: answers });
      const page = await context.newPage();
      await open(page, "/care");

      const products = page.getByTestId("care-product");
      // Auto-waiting before the count: /care builds its picks in a mount effect.
      await expect(products.first()).toBeVisible();
      const what = `${lang}, ${name}`;
      for (const product of await products.all()) {
        const shop = product.locator('[id^="care-merchants-"] button');
        await expect(shop, `${what}: one shop per product until more are asked for`).toHaveCount(1);
        await expect(shop.locator(".aru-dir-arrow"), `${what}: the shop button has no go-arrow`).toHaveCount(1);
        // Drawn in the label's colour, so it cannot vanish into the button.
        const [arrow, label] = await shop.evaluate((element) => [getComputedStyle(element.querySelector(".aru-dir-arrow svg")!).stroke, getComputedStyle(element).color]);
        expect(arrow, `${what}: the arrow is not the colour of the words beside it`).toBe(label);
        await expectTapHeight(shop);
        await expectWholeLabel(shop, what);
      }
      const clinic = page.locator("#care-clinic button");
      expect(await clinic.count()).toBeGreaterThan(0);
      for (const row of await clinic.all()) await expect(row.locator(".aru-dir-arrow")).toHaveCount(1);

      const first = await boxOf(products.first().locator('[id^="care-merchants-"] button'));
      const bar = await boxOf(page.locator("nav.tabbar"));
      expect(first.y + first.height, `${what}: the first shop button is not clear of the tab bar on the first screen`).toBeLessThanOrEqual(bar.y);
      await context.close();
    }
  }
});

/* ── The tab bar ──────────────────────────────────────────────────────── */

const CONTROLS = "main a[href], main button, main input, main summary";

/** Scrolls to the very end and reports the last control there: how much of it is left
 *  uncovered by anything fixed or sticky, and whether a tap in its middle would land. */
async function lastControlAtTheEnd(page: Page) {
  return page.evaluate(async (selector) => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const shown = [...document.querySelectorAll<HTMLElement>(selector)].filter((element) => {
      const rect = element.getBoundingClientRect();
      return rect.width > 1 && rect.height > 1 && getComputedStyle(element).visibility !== "hidden";
    });
    const last = shown.reduce((lowest, element) => (element.getBoundingClientRect().bottom > lowest.getBoundingClientRect().bottom ? element : lowest));
    const rect = last.getBoundingClientRect();
    const bar = document.querySelector("nav.tabbar")?.getBoundingClientRect();
    const floor = bar ? bar.top : window.innerHeight;
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return {
      control: (last.textContent || last.getAttribute("aria-label") || last.tagName).trim().slice(0, 40),
      bottom: Math.round(rect.bottom),
      floor: Math.round(floor),
      reachable: rect.bottom <= floor + 0.5 && Boolean(hit && (last.contains(hit) || hit.contains(last))),
    };
  }, CONTROLS);
}

/** Every state of the four tabbed screens, and the landing page once there is a result. */
const TABBED: { name: string; route: string; seed: Seed; then?: (page: Page) => Promise<void> }[] = [
  { name: "/ coming back", route: "/", seed: { survey } },
  { name: "/report type", route: "/report", seed: { survey } },
  { name: "/report products", route: "/report", seed: { survey: breakouts }, then: (page) => openReportTab(page, 1) },
  { name: "/report routine", route: "/report", seed: { survey }, then: (page) => openReportTab(page, 2) },
  { name: "/care", route: "/care", seed: { survey: breakouts } },
  { name: "/care without a result", route: "/care", seed: {} },
  { name: "/log unanswered", route: "/log", seed: { survey, startedDaysAgo: 21 } },
  { name: "/log answered", route: "/log", seed: { survey, startedDaysAgo: 7, logged: true } },
  { name: "/log without a result", route: "/log", seed: {} },
  { name: "/checkin with nothing started", route: "/checkin", seed: {} },
  { name: "/checkin due", route: "/checkin", seed: { startedDaysAgo: 21 } },
];

for (const lang of languages) {
  test(`${lang}: the tab bar covers no last control, and its own five fit`, async ({ browser }) => {
    test.setTimeout(180_000);
    for (const viewport of [{ width: 320, height: 568 }, { width: 360, height: 800 }]) {
      for (const screen of TABBED) {
        const context = await browser.newContext({ viewport });
        await seed(context, { ...screen.seed, lang });
        const page = await context.newPage();
        await open(page, screen.route);
        await screen.then?.(page);
        const what = `${lang} at ${viewport.width}, ${screen.name}`;
        const bar = page.locator("nav.tabbar");
        await expect(bar, what).toBeVisible();
        expect(await lastControlAtTheEnd(page), what).toMatchObject({ reachable: true });

        const tabs = bar.getByRole("link");
        await expect(tabs, what).toHaveCount(5);
        await expect(bar.locator('[aria-current="page"]'), `${what}: one tab is the current one`).toHaveCount(1);
        for (const tab of await tabs.all()) {
          const box = await boxOf(tab);
          expect(Math.min(box.width, box.height), `${what}: a tab is under 44px`).toBeGreaterThanOrEqual(44);
          await expectInsideViewport(page, tab);
          await expectWholeLabel(tab, what);
        }
        await context.close();
      }
    }
  });
}

test("a single task carries no tab bar, and its last control can still be reached", async ({ browser }) => {
  test.setTimeout(90_000);
  for (const lang of ["ko", "ar"]) {
    for (const [route, state] of [["/", {}], ["/survey", {}], ["/scan", {}], ["/studio", { survey }], ["/privacy", { survey }], ["/unsubscribe", {}], [`/t/${lang}/dew`, { survey }]] as [string, Seed][]) {
      const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
      await seed(context, { ...state, lang });
      const page = await context.newPage();
      await open(page, route);
      await expect(page.locator("nav.tabbar"), `${lang} ${route}`).toHaveCount(0);
      expect(await lastControlAtTheEnd(page), `${lang} ${route}`).toMatchObject({ reachable: true });
      await context.close();
    }
  }
});

/**
 * Walking the page with Tab, the browser scrolls each control just into view, which for a
 * control further down means the bottom edge of the window: behind a fixed bar. WCAG 2.2
 * SC 2.4.11 (AA) fails when the focused control is entirely covered.
 */
test("a control reached by keyboard is never behind the tab bar", async ({ browser }) => {
  test.setTimeout(180_000);
  const covered: string[] = [];
  for (const screen of TABBED) {
    const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
    await seed(context, { ...screen.seed, lang: "en" });
    const page = await context.newPage();
    await open(page, screen.route);
    await screen.then?.(page);
    // From the top of the page, whatever the step above had focused.
    await page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur();
      window.scrollTo(0, 0);
      window.getSelection()?.collapse(document.body, 0);
    });
    let stops = 0;
    for (; stops < 80; stops += 1) {
      await page.keyboard.press("Tab");
      const at = await page.evaluate(() => {
        const element = document.activeElement as HTMLElement | null;
        const bar = document.querySelector("nav.tabbar")!;
        if (!element || element === document.body || bar.contains(element)) return null;
        const rect = element.getBoundingClientRect();
        return { text: (element.textContent || element.getAttribute("aria-label") || element.tagName).trim().slice(0, 40), top: rect.top, bar: bar.getBoundingClientRect().top };
      });
      if (!at) break;
      if (at.top >= at.bar) covered.push(`${screen.name}: "${at.text}" starts at ${Math.round(at.top)}, the bar at ${Math.round(at.bar)}`);
    }
    expect(stops, `${screen.name}: Tab walked through nothing`).toBeGreaterThan(1);
    await context.close();
  }
  expect(covered).toEqual([]);
});
