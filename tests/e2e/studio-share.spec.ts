import { expect, test, type Page } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";

/**
 * The share button on /studio, clicked in a browser under the app's real CSP.
 *
 * `shareCardImage` rasterized the card to a `data:image/png;base64,...` URL and then
 * did `await (await fetch(dataUrl)).blob()` to get a File for the share sheet. The
 * app's own header is `connect-src 'self'` (next.config.ts), which governs `fetch` and
 * allows neither `data:` nor `blob:` — so that line threw `TypeError: Failed to fetch`
 * for every user on every browser, before the `navigator.canShare` branch was reached.
 * The deliberate download fallback at the end of the function was therefore unreachable
 * too, and `onShare` never fired, so `share_clicked` was never recorded for this
 * surface at all.
 *
 * Three routes visit /studio already (mobile-layout, product-copy, product-copy-fit) and
 * none of them clicks this button, which is why a total failure of the product's only
 * image-share path went unseen.
 *
 * `navigator.share` is stubbed because a headless Chromium has no share sheet; the CSP
 * is NOT stubbed — it is the real header the dev and production configs both emit, which
 * is the whole point of testing this in a browser rather than with a mocked `fetch`.
 *
 * 2026-12 redesign: the card is the visitor's own type, so /studio needs a survey. A
 * download is a request nobody answers, and the browsers inside KakaoTalk, LINE and
 * Instagram can refuse one without a word, so the finished picture is laid over the
 * preview for a long press. The tests after the first one cover that, and what the page
 * says when a share does not happen.
 */

// Once the app's service worker controls the page, a route set here can miss its requests.
test.use({ serviceWorkers: "block" });

// Jelly.
const SURVEY = { type: "복합성", concerns: [], category: "세럼", budget: 999999, avoid: [], feel: { bare: 1, noon: 3, react: 1 } };

const ko = (key: string) => tIn("ko", key);
const CARD = ko("내 제형 카드");
const MADE = ko("이미지를 만들었어요. 사진 앱에 없으면 위 이미지를 길게 눌러 저장해 주세요.");
const NOT_SHARED = ko("공유하지 못했어요. 이미지로 저장한 다음 올려 주세요.");
const NOT_MADE = ko("이미지를 만들지 못했어요. 다시 시도해 주세요.");

type Sheet = "takes it" | "is closed" | "breaks" | "none";
type Shared = { url?: string; files: { name: string; type: string; size: number }[] };

/** /studio with a result, and a share sheet that behaves as told and records what it gets. */
async function openStudio(page: Page, sheet: Sheet) {
  await page.addInitScript(
    ([survey, behaviour]) => {
      localStorage.setItem("aru.lang", "ko");
      sessionStorage.setItem("gyeol_survey", survey);
      if (behaviour === "none") {
        Object.defineProperty(navigator, "canShare", { configurable: true, value: undefined });
        return;
      }
      Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: (data: ShareData) => {
          (window as unknown as { __shared?: Shared }).__shared = {
            url: data.url,
            files: (data.files ?? []).map((f) => ({ name: f.name, type: f.type, size: f.size })),
          };
          if (behaviour === "is closed") return Promise.reject(new DOMException("Share canceled", "AbortError"));
          if (behaviour === "breaks") return Promise.reject(new DOMException("Must be handling a user gesture", "NotAllowedError"));
          return Promise.resolve();
        },
      });
    },
    [JSON.stringify(SURVEY), sheet] as const,
  );
  await page.goto("/studio");
  await expect(page.getByRole("heading", { level: 1, name: CARD })).toBeVisible();
  const downloads: string[] = [];
  page.on("download", (download) => downloads.push(download.suggestedFilename()));
  return {
    downloads,
    share: page.getByRole("button", { name: ko("이미지 공유하기"), exact: true }),
    save: page.getByRole("button", { name: ko("이미지로 저장하기"), exact: true }),
    status: page.locator('main [role="status"]'),
    /** The finished picture. The texture inside the card is decorative and has no name. */
    finished: page.locator("main").getByRole("img", { name: CARD, exact: true }),
  };
}

const sharedWith = (page: Page) => page.evaluate(() => (window as unknown as { __shared?: Shared }).__shared);

/** share_clicked rows on this device, as {surface, mode}. */
const shareEvents = (page: Page) =>
  page.evaluate(() =>
    (JSON.parse(localStorage.getItem("aru_funnel_events_v1") ?? "[]") as { kind: string; props?: { surface?: string; mode?: string } }[])
      .filter((event) => event.kind === "share_clicked")
      .map((event) => ({ surface: event.props?.surface, mode: event.props?.mode })),
  );

test("the studio share button reaches the share sheet under the app's own CSP", async ({ page }) => {
  const refusals: string[] = [];
  page.on("console", (message) => {
    if (/Refused to connect/i.test(message.text())) refusals.push(message.text().slice(0, 120));
  });

  const { share, status, finished, downloads } = await openStudio(page, "takes it");
  await share.click();

  // Wait for the handler to settle before judging it: the button is disabled and reads
  // "making the image" while the raster runs, and asserting on the note before that clears
  // would pass against the broken build for a reason that has nothing to do with the fix.
  await expect.poll(() => sharedWith(page), {
    timeout: 20_000,
    message: "navigator.share was never reached, so the card never got to the share sheet",
  }).toBeTruthy();
  await expect(share, "the share handler never finished").toBeEnabled({ timeout: 30_000 });

  const shared = (await sharedWith(page))!;
  expect(shared.files.length, "no file was handed to the share sheet").toBe(1);
  expect(shared.files[0].name).toBe("aru-skin-card.png");
  expect(shared.files[0].type).toBe("image/png");
  expect(shared.files[0].size, "an empty PNG reached the share sheet").toBeGreaterThan(1000);
  // The way back to the product: the visitor's own type, in the language of the card.
  expect(new URL(shared.url!).pathname).toBe("/t/ko/jelly");

  // The sheet already did the job, so the page neither reports a failure nor offers a file.
  await expect(status, "the share path reported something to the user").toHaveText("");
  await expect(finished).toHaveCount(0);
  expect(downloads).toEqual([]);
  expect(await shareEvents(page)).toEqual([{ surface: "studio", mode: "web-share" }]);

  expect(refusals, `the page was refused a connection by its own CSP: ${refusals[0] ?? ""}`).toEqual([]);
});

test("after a save the finished picture lies over the preview, named, at full size", async ({ page }) => {
  const { save, status, finished, downloads } = await openStudio(page, "takes it");

  for (const [format, height] of [["스토리 9:16", 1920], ["게시물 3:4", 1440]] as const) {
    // Picking a size takes the last picture, and the sentence about it, off the screen.
    await page.getByRole("button", { name: ko(format), exact: true }).click();
    await expect(finished).toHaveCount(0);
    await expect(status).toHaveText("");

    await save.click();
    await expect(finished).toBeVisible({ timeout: 20_000 });
    await expect(status).toHaveText(MADE);
    await expect(save).toBeEnabled();

    const picture = await finished.evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      // Is it the card, or a block of colour? Counted on a copy a tenth of the size.
      const copy = document.createElement("canvas");
      [copy.width, copy.height] = [108, Math.round((108 * img.naturalHeight) / img.naturalWidth)];
      const pen = copy.getContext("2d")!;
      pen.drawImage(img, 0, 0, copy.width, copy.height);
      const { data } = pen.getImageData(0, 0, copy.width, copy.height);
      const colours = new Set<number>();
      let ink = 0;
      for (let i = 0; i < data.length; i += 4) {
        colours.add(((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4));
        if (data[i] + data[i + 1] + data[i + 2] < 120) ink += 1;
      }
      const box = img.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return { png: img.src.startsWith("data:image/png"), width: img.naturalWidth, height: img.naturalHeight, onTop: top === img, ink: ink / (copy.width * copy.height), colours: colours.size, box: { x: box.x, y: box.y, width: box.width, height: box.height } };
    });
    // 1080 wide on every phone, whatever the preview is scaled to.
    expect({ png: picture.png, width: picture.width, height: picture.height }).toEqual({ png: true, width: 1080, height });
    // The words in ink and the shading of the texture both made it into the file.
    // Measured on 2026-12-27: 0.10 and 86 as a story, 0.08 and 73 as a post. Without the
    // words the first is 0, and without the texture the second is 40.
    expect(picture.ink, "the words are missing from the finished picture").toBeGreaterThan(0.03);
    expect(picture.colours, "the texture is missing from the finished picture").toBeGreaterThan(55);
    // Reachable by a long press: nothing is drawn over it, and it covers the whole card.
    expect(picture.onTop, "something lies over the finished picture").toBe(true);
    const card = (await page.getByTestId("share-card").boundingBox())!;
    expect(card.width).toBeGreaterThan(200);
    for (const side of ["x", "y", "width", "height"] as const) expect(Math.abs(picture.box[side] - card[side]), side).toBeLessThanOrEqual(1);
  }

  expect(downloads).toEqual(["aru-skin-card.png", "aru-skin-card.png"]);
});

test("closing the share sheet claims nothing", async ({ page }) => {
  const { share, save, status, finished, downloads } = await openStudio(page, "is closed");
  await share.click();
  await expect.poll(() => sharedWith(page), { timeout: 20_000 }).toBeTruthy();
  await expect(share).toBeEnabled();
  await expect(save).toBeEnabled();

  await expect(status, "a closed sheet was reported to the visitor").toHaveText("");
  await expect(finished, "a closed sheet was answered with a file").toHaveCount(0);
  expect(downloads).toEqual([]);
  expect(await shareEvents(page), "a share that did not happen was counted").toEqual([]);
});

test("changing the size while the picture is being made does not lay the wrong picture over the card", async ({ page }) => {
  const { save, finished } = await openStudio(page, "takes it");
  // Drawing the card takes a phone a second or more. Held open here at the step where the
  // rasterizer, having copied the card, fetches the texture for its copy.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let reached = false;
  await page.route(/\/textures\/jelly\.webp\?/, async (route) => {
    reached = true;
    await held;
    await route.continue();
  });

  await save.click();
  await expect.poll(() => reached, { message: "the rasterizer no longer fetches the texture here, so nothing was held" }).toBe(true);
  // A page that blocks the sizes meanwhile is as good an answer as one that drops the picture.
  const post = page.getByRole("button", { name: ko("게시물 3:4"), exact: true });
  if (await post.isEnabled()) await post.click();
  release();
  await expect(save).toBeEnabled({ timeout: 20_000 });

  const card = (await page.getByTestId("share-card").boundingBox())!;
  const pictures = await finished.evaluateAll((images: HTMLImageElement[]) => Promise.all(images.map((img) => img.decode().then(() => img.naturalWidth / img.naturalHeight))));
  for (const ratio of pictures) {
    expect(ratio, "the picture to press and hold is another size than the one chosen, squashed to fit").toBeCloseTo(card.width / card.height, 2);
  }
});

for (const sheet of ["breaks", "none"] as const) {
  const why = sheet === "breaks" ? "a share sheet that fails" : "a browser without a share sheet";
  test(`${why} still leaves the visitor with the picture`, async ({ page }) => {
    const { share, status, finished, downloads } = await openStudio(page, sheet);
    await share.click();
    await expect(finished).toBeVisible({ timeout: 20_000 });
    // The sentence says a picture was made, never that it was shared.
    await expect(status).toHaveText(MADE);
    await expect.poll(() => downloads).toEqual(["aru-skin-card.png"]);
    expect(await shareEvents(page)).toEqual([{ surface: "studio", mode: "download" }]);
  });
}

test("a card that cannot be drawn is an error in words, not an empty picture", async ({ page }) => {
  // The texture never arrives, so the card would be a block of colour.
  await page.route("**/textures/jelly.webp", (route) => route.abort());
  const { share, save, status, finished, downloads } = await openStudio(page, "takes it");

  await share.click();
  await expect(status).toHaveText(NOT_SHARED);
  await expect(share).toBeEnabled();
  expect(await sharedWith(page), "a card without its texture was shared").toBeUndefined();

  await save.click();
  await expect(status).toHaveText(NOT_MADE);
  await expect(save).toBeEnabled();
  await expect(finished).toHaveCount(0);
  expect(downloads).toEqual([]);
  expect(await shareEvents(page)).toEqual([]);
});
