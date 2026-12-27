import { expect, test, type Page } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";
import { TEXTURE_COPY } from "@/lib/texture-copy";
import { openReportTab } from "./support/quiz";

/**
 * One malformed value in a device store takes the whole `/report` page down.
 *
 * `ScanHistoryStrip` renders on `/report`'s first step. It calls `getScanHistory()`,
 * which is `JSON.parse(localStorage.getItem(KEY) || "[]")` inside a try/catch — so a
 * TRUNCATED value returns `[]` and the strip renders nothing, while a value that
 * PARSES to the wrong shape is handed back as-is and reaches the component's own
 * expressions: `history.length < 2` is `undefined < 2` on an object (false, so the
 * early return does not fire) and `history.slice(-6)` then throws inside render.
 *
 * A throw in render is not a strip that fails to appear. React unmounts the segment
 * and `app/error.tsx` replaces the ENTIRE page with "앗, 잠깐 멈췄어요" — the report,
 * the product cards, and both `/api/out` links with them. The crash is deterministic
 * in the stored value, so `reset()` re-renders and throws again: the only escape is
 * leaving, and the page is dead on that device until the key is cleared.
 *
 * This is the same class as `tests/funnel-store-shape.test.ts` (cycle 29) one level
 * up: there the wrong shape switched analytics off silently, here it takes a user's
 * report with it. `/report` is also the surface the repository's only revenue path
 * runs through, which is why this is proved in a browser and not only at the store.
 *
 * 2026-12 redesign: the strip still renders on the first step, under the type. The step's
 * heading is the texture type now, so that is what says the report is really there, and a
 * valid history is opened as well, because a strip that no longer rendered would pass every
 * wrong shape. The same step reads one store that is new, the friend's type, and looks its
 * texts up by the stored word.
 */

const SCAN_HISTORY_KEY = "aru_scan_history_v1";
const FRIEND_TYPE_KEY = "aru_friend_type_v1";

const survey = {
  type: "복합성",
  concerns: ["모공", "유분"],
  budget: 25000,
  avoid: [],
  category: "토너",
};

const ERROR_BOUNDARY = tIn("ko", "앗, 잠깐 멈췄어요");

async function openReport(page: Page, stores: { local?: Record<string, string>; session?: Record<string, string> }) {
  await page.addInitScript(
    ({ local = {}, session = {}, seeded }) => {
      localStorage.setItem("aru.lang", "ko");
      sessionStorage.setItem("gyeol_survey", seeded);
      for (const [key, value] of Object.entries(local)) localStorage.setItem(key, value);
      for (const [key, value] of Object.entries(session)) sessionStorage.setItem(key, value);
    },
    { ...stores, seeded: JSON.stringify(survey) },
  );
  await page.goto("/report");
}

async function expectReport(page: Page, held: string) {
  const type = page.getByTestId("type-reveal").getByRole("heading", { level: 1 });
  // The type, or the error boundary: both put the page's h1 on the screen.
  await expect(page.locator("main h1")).toBeVisible();
  // The strip reads the store in a mount effect, so the FIRST paint is always clean
  // and an assertion made immediately passes while the crash is one commit away.
  // Two animation frames put both assertions after that effect and its re-render.
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );

  // The error boundary's heading is the one string that only appears when a render
  // threw, so it names the failure rather than reporting a missing element.
  await expect(
    page.getByText(ERROR_BOUNDARY),
    `/report fell into app/error.tsx because ${held} — a malformed device store took the whole report down`,
  ).toHaveCount(0);

  // And the page is actually the report, not a blank shell that merely avoided the
  // boundary: the type these answers give, on the step this strip renders on, and the
  // product cards the crash used to take with it. React finishes the effects of the first
  // step before it answers the press, so a crash that was still to come ends this here.
  await expect(type, `/report rendered no first step although ${held}`).toHaveText(tIn("ko", TEXTURE_COPY.watergel.name));
  await openReportTab(page, 1);
  await expect(page.getByTestId("product-card").first()).toBeVisible();
  await openReportTab(page, 0);
  await expect(type).toBeVisible();
}

const strip = (page: Page) => page.getByRole("heading", { name: tIn("ko", "촬영 기록") });

// Every one of these is valid JSON, so the try/catch at the read never sees it.
// `"abcdef"` is in the list because a string survives BOTH of the component's guards
// — `.length` is 6 and `.slice(-6)` returns a string — and dies one call later on
// `.map`, which an `Array.isArray` guard covers and a `.length` check does not.
const WRONG_SHAPES: [string, string][] = [
  ["null", "null"],
  ["a number", "5"],
  ["an object", '{"a":1}'],
  ["a string", '"abcdef"'],
  ["a boolean", "false"],
  ["a list of nulls", "[null,null]"],
];

for (const [name, raw] of WRONG_SHAPES) {
  test(`/report survives a scan history holding ${name}`, async ({ page }) => {
    await openReport(page, { local: { [SCAN_HISTORY_KEY]: raw } });
    await expectReport(page, `the scan history held ${name}`);
    await expect(strip(page)).toHaveCount(0);
  });
}

test("the strip these shapes reach does render on this step, from a history it can read", async ({ page }) => {
  const day = 24 * 60 * 60 * 1000;
  const entry = { oil: 1, redness: 0, pores: 2, confidence: 0.8 };
  await openReport(page, { local: { [SCAN_HISTORY_KEY]: JSON.stringify([{ ...entry, ts: Date.now() - 8 * day }, { ...entry, ts: Date.now() }]) } });
  await expectReport(page, "the scan history held two scans");
  await expect(strip(page)).toBeVisible();
  await expect(page.locator("section").filter({ has: strip(page) }).getByRole("img")).toHaveCount(2);
});

for (const [name, raw] of [["a type this build does not have", "lava"], ["JSON", '{"key":"dew"}'], ["an inherited name", "constructor"]]) {
  test(`/report survives a friend's type holding ${name}`, async ({ page }) => {
    await openReport(page, { session: { [FRIEND_TYPE_KEY]: raw } });
    await expectReport(page, `the friend's type held ${name}`);
    await expect(page.getByTestId("shared-shelf")).toHaveCount(0);
  });
}
