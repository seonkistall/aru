import { expect, test, type Page } from "@playwright/test";
import { AR } from "@/lib/i18n/ar";
import { EN } from "@/lib/i18n/en";
import { JA } from "@/lib/i18n/ja";
import { ZH } from "@/lib/i18n/zh";
import { TEXTURE_COPY } from "@/lib/texture-copy";
import { textureType } from "@/lib/texture-type";
import type { Survey } from "@/lib/recommend";
import { expectQuizStep, openReportTab, quizAction } from "./support/quiz";
import { fontsReady } from "./support/fonts";

/**
 * What each consumer screen says, read off the rendered page in every language.
 *
 * Two kinds of sentence, held two ways:
 *
 * 1. PROMISES. The few sentences someone decides by: no photo is needed, what stays on the
 *    device, that this is no diagnosis, who is paid for a shop link. They are written out
 *    here word for word in five languages, so none of them can change without this file
 *    changing in the same commit.
 * 2. Everything else. Taken from the dictionaries by its Korean key, so an ordinary wording
 *    change does not touch this file. What is checked is that the sentence reaches the
 *    screen, in the visitor's language, in the state it belongs to.
 *
 * 2026-12 redesign: the camera report became the texture test, so the home, survey, report,
 * care, studio and privacy cases describe the new screens. The slogan above the old
 * headline, the "today's skin report" label and the collapsed details on /privacy are gone
 * with the screens that had them. Arabic is covered too; it used to be missing here.
 */
const LANGS = ["ko", "en", "ja", "zh", "ar"] as const;
type Lang = (typeof LANGS)[number];
const DICTS = { en: EN, ja: JA, zh: ZH, ar: AR } as const;

/** The text of a Korean key in `lang`. It throws on a key a dictionary does not have,
 *  because t() falls back to Korean there and a comparison would agree with the leak. */
function say(lang: Lang, key: string, vars: Record<string, string | number> = {}): string {
  for (const [code, dict] of Object.entries(DICTS)) {
    if (!(dict as Record<string, string>)[key]) throw new Error(`lib/i18n/${code}.ts has no "${key}"`);
  }
  const text = lang === "ko" ? key : (DICTS[lang] as Record<string, string>)[key];
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

/** The whole sentence of a key that has {blanks}, whatever was put in them. */
const filled = (lang: Lang, key: string) =>
  new RegExp(`^${say(lang, key).split(/\{\w+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^{}]+")}$`);

const SURVEY: Survey = {
  type: "복합성",
  concerns: ["모공", "유분"],
  category: "토너",
  budget: 29000,
  avoid: [],
  feel: { bare: 1, noon: 3, react: 1 },
};
const MY_TYPE = TEXTURE_COPY[textureType(SURVEY).key];

const start = (page: Page, lang: Lang, survey: Survey | null = null) =>
  page.addInitScript(
    ([l, s]) => {
      localStorage.setItem("aru.lang", l as string);
      if (s) sessionStorage.setItem("gyeol_survey", JSON.stringify(s));
    },
    [lang, survey] as const,
  );

const h1 = (page: Page) => page.getByRole("main").getByRole("heading", { level: 1 });
const sentence = (page: Page, text: string) => page.getByRole("main").getByText(text, { exact: true });

/* ── Promises ─────────────────────────────────────────────────────────── */

type Promises = {
  /** Under the headline of / and under the button of a shared type page. */
  noPhoto: string;
  /** /scan, before the camera is asked for. */
  photo: string;
  /** /privacy, about the five answers. */
  answers: string;
  /** /log. */
  log: string;
  /** The foot of /, and of the result. */
  notADiagnosis: string;
  resultIsNotADiagnosis: string;
  /** Above a link to a shop, and above the web search. Neither pays ARU today. */
  shopPaysNothing: string;
  searchPaysNothing: string;
};

const PROMISES: Record<Lang, Promises> = {
  ko: {
    noPhoto: "질문 5개면 알 수 있어요. 가입도, 사진도 필요 없어요.",
    photo: "사진은 이 기기에서 확인해요. 동의 없이 보내거나 저장하지 않아요.",
    answers: "질문에 답한 내용과 내 제형, 추천 제품은 이 브라우저 안에서 계산하고 저장해요. 답변은 외부로 보내지 않아요.",
    log: "기록은 이 브라우저에만 저장돼요. 지우고 싶으면 개인정보 화면에서 언제든 지울 수 있어요.",
    notADiagnosis: "ARU는 화장품 고르기를 돕는 앱이에요. 피부 질환을 진단하지 않아요.",
    resultIsNotADiagnosis: "화장품을 고를 때 참고하는 취향 분류예요. 피부 질환을 진단하지 않아요.",
    shopPaysNothing: "판매처로 이동하는 링크예요. ARU는 이 링크로 수수료를 받지 않아요.",
    searchPaysNothing: "웹 검색 결과로 이동하는 링크예요. ARU는 이 링크로 수수료를 받지 않아요.",
  },
  en: {
    noPhoto: "Five questions. No sign-up, no photo.",
    photo: "Your photo is checked on this device. It is not sent or saved unless you agree.",
    answers: "Your answers, your texture and your picks are worked out and saved inside this browser. Your answers are not sent anywhere.",
    log: "Your log stays in this browser only. You can delete it any time under Privacy & consent.",
    notADiagnosis: "ARU helps you choose skincare. It does not diagnose skin conditions.",
    resultIsNotADiagnosis: "This is a way to sort skincare preferences. It does not diagnose skin conditions.",
    shopPaysNothing: "This goes to the retailer. ARU earns no commission from this link.",
    searchPaysNothing: "This opens web search results. ARU earns no commission from this link.",
  },
  ja: {
    noPhoto: "質問は5つ。登録も写真もいりません。",
    photo: "写真はこの端末で確認します。同意なしに送信・保存しません。",
    answers: "回答、あなたのテクスチャー、おすすめアイテムは、このブラウザの中で計算して保存します。回答を外部に送ることはありません。",
    log: "記録はこのブラウザにだけ保存されます。プライバシー画面からいつでも削除できます。",
    notADiagnosis: "ARUはスキンケア選びを手伝うアプリです。肌の病気を診断するものではありません。",
    resultIsNotADiagnosis: "スキンケア選びの参考にする好みの分類です。肌の病気を診断するものではありません。",
    shopPaysNothing: "販売店へのリンクです。ARUはこのリンクから手数料を受け取っていません。",
    searchPaysNothing: "ウェブ検索の結果が開きます。ARUはこのリンクから手数料を受け取っていません。",
  },
  zh: {
    noPhoto: "5个问题就知道，不用注册，不用拍照。",
    photo: "照片在这台设备上分析。未经你同意，不会发送或保存。",
    answers: "你的回答、质地结果和推荐产品都在这个浏览器里计算和保存。回答不会发送到外部。",
    log: "记录只保存在这个浏览器里，随时可以在隐私页面删除。",
    notADiagnosis: "ARU 是帮你挑护肤品的应用，不诊断皮肤疾病。",
    resultIsNotADiagnosis: "这是挑护肤品时参考的偏好分类，不诊断皮肤疾病。",
    shopPaysNothing: "这是通往销售平台的链接。ARU 不会从该链接获得佣金。",
    searchPaysNothing: "点开后是网页搜索结果。ARU 不会从该链接获得佣金。",
  },
  ar: {
    noPhoto: "خمسة أسئلة تكفي. بلا تسجيل وبلا صور.",
    photo: "تُفحص صورتك على هذا الجهاز، ولا تُرسل أو تُحفظ إلا بموافقتك.",
    answers: "تُحسب إجاباتك وقوام بشرتك والمنتجات المقترحة وتُحفظ داخل هذا المتصفح. ولا تُرسل إجاباتك إلى أي جهة.",
    log: "يبقى سجلك في هذا المتصفح فقط، ويمكنك حذفه متى شئت من «الخصوصية والموافقة».",
    notADiagnosis: "يساعدك ARU على اختيار منتجات العناية، ولا يشخص أمراض الجلد.",
    resultIsNotADiagnosis: "هذا تصنيف لتفضيلات العناية بالبشرة، ولا يشخص أمراض الجلد.",
    shopPaysNothing: "هذا رابط يوصلك إلى المتجر. لا تحصل ARU على أي عمولة من هذا الرابط.",
    searchPaysNothing: "يفتح هذا الرابط نتائج بحث على الويب. لا تحصل ARU على أي عمولة منه.",
  },
};
/** The sentence for when ARU does take a commission. Nothing on screen may say it yet. */
const PAID = "판매처로 이동하는 제휴 링크예요. 구매가 이뤄지면 ARU가 수수료를 받아요. 가격은 달라지지 않아요.";

for (const lang of LANGS) {
  const promise = PROMISES[lang];

  test(`${lang}: the promises read word for word where they are made`, async ({ page }) => {
    await start(page, lang);

    await page.goto("/");
    // On the first screen, with the button it is a reason to press.
    await expect(sentence(page, promise.noPhoto)).toBeInViewport();
    await expect(page.getByTestId("hero-quiz")).toBeInViewport();
    await expect(sentence(page, promise.notADiagnosis)).toBeVisible();

    await page.goto(`/t/${lang}/dew`);
    await expect(sentence(page, promise.noPhoto)).toBeVisible();
    await expect(sentence(page, promise.resultIsNotADiagnosis)).toBeVisible();

    await page.goto("/scan");
    await expect(page.getByTestId("scan-start")).toBeVisible();
    await expect(sentence(page, promise.photo)).toBeVisible();

    await page.goto("/log");
    await expect(sentence(page, promise.log)).toBeVisible();

    await page.goto("/privacy");
    await expect(sentence(page, promise.answers)).toBeVisible();
  });

  test(`${lang}: a shop link says who is paid, right above it`, async ({ page }) => {
    await start(page, lang, SURVEY);
    // Korean opens on a shop and every other language on the web search.
    const first = lang === "ko" ? promise.shopPaysNothing : promise.searchPaysNothing;
    const second = lang === "ko" ? promise.searchPaysNothing : promise.shopPaysNothing;

    await page.goto("/report");
    await expect(sentence(page, promise.resultIsNotADiagnosis)).toBeVisible();
    await openReportTab(page, 1);
    const links = page.locator('main a[href*="/api/out"]');
    await expect(links.first()).toBeVisible();
    for (const link of await links.all()) {
      expect(await link.evaluate((a) => a.previousElementSibling?.textContent)).toBe(first);
    }
    await expect(sentence(page, say(lang, PAID))).toHaveCount(0);

    await page.goto("/care");
    const shops = page.locator('[id^="care-merchants-"]').first();
    await expect(shops.locator("p")).toHaveText([first]);
    await page.locator('[aria-controls^="care-merchants-"]').first().click();
    await expect(shops.locator("p")).toHaveText([first, second]);
    await expect(sentence(page, say(lang, PAID))).toHaveCount(0);
  });
}

/* ── The rest, by dictionary key ──────────────────────────────────────── */

for (const lang of LANGS) {
  const text = (key: string, vars?: Record<string, string | number>) => say(lang, key, vars);
  const name = say(lang, MY_TYPE.name);

  test(`${lang}: home asks the question, offers the camera and the test, then explains itself`, async ({ page }) => {
    await start(page, lang);
    await page.goto("/");

    await expect(h1(page)).toHaveText(text("오늘 내 얼굴엔 뭘 바를까?"));
    const primary = page.locator("[data-primary-action]");
    await expect(primary).toHaveCount(1);
    await expect(primary).toHaveAccessibleName(text("얼굴 찍고 제품 찾기"));
    await expect(primary).toHaveAttribute("href", "/scan");
    await expect(page.getByRole("link", { name: text("사진 없이 질문 5개로 찾기"), exact: true })).toHaveAttribute("href", "/survey");
    await expect(page.getByRole("link", { name: text("내 제형 찾기"), exact: true })).toHaveAttribute("href", "/survey");
    await expect(page.getByRole("main").getByRole("link", { name: text("카메라로 피부 보기"), exact: true }).first()).toHaveAttribute("href", "/scan");
    await expect(page.getByRole("main").getByRole("heading", { level: 2 })).toHaveText([
      text("내 피부는 어떤 제형일까?"),
      text("일주일에 한 번, 10초면 기록돼요"),
      text("카메라 촬영은 선택이에요"),
      text("추천 순위는 팔지 않아요"),
      "Guides in English",
    ]);
  });

  test(`${lang}: a refused camera is explained and leads to the questions`, async ({ page }) => {
    await start(page, lang);
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: { getUserMedia: () => Promise.reject(new DOMException("Denied for test", "NotAllowedError")) },
      }),
    );
    await page.goto("/scan");

    await expect(h1(page)).toHaveText(text("오늘의 피부를 카메라로 살펴볼게요"));
    await page.getByRole("button", { name: text("카메라로 살펴보기"), exact: true }).click();
    await expect(h1(page)).toHaveText(text("카메라 화면을 열지 못했어요"));
    await expect(page.getByRole("main")).toContainText(text("카메라 권한이 필요해요."));
    const fallback = page.getByRole("link", { name: text("카메라 없이 질문 5개로 시작하기"), exact: true });
    await expect(fallback).toHaveAttribute("href", "/survey");
    expect((await fallback.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  });

  test(`${lang}: the test asks its five questions and names its last button`, async ({ page }) => {
    await start(page, lang);
    await page.goto("/survey");
    const known = new Set(lang === "ko" ? Object.keys(EN) : Object.values(DICTS[lang]));
    const answers = page.getByRole("main").getByRole("group").getByRole("button");

    // Question by question: the heading by its key, and every answer a string this
    // language's dictionary really has.
    const asks = ["세안하고 30분, 아무것도 안 바르면?", "오후 3시, 거울 속 T존은?", "처음 쓰는 제품을 바르면?", "요즘 신경 쓰이는 건?", "피하고 싶은 성분이 있나요?"];
    for (const [i, ask] of asks.entries()) {
      await expectQuizStep(page, i + 1);
      await expect(h1(page)).toHaveText(text(ask));
      const shown = await answers.allInnerTexts();
      expect(shown.length).toBeGreaterThanOrEqual(3);
      expect(shown.filter((option) => !known.has(option.trim())), `answers to "${ask}" that are not ${lang} dictionary text`).toEqual([]);
      if (i < 3) await answers.first().click();
      else if (i === 3) {
        // The button says what pressing it means with nothing chosen, and with something.
        await expect(quizAction(page)).toHaveText(text("딱히 없어요"));
        await answers.first().click();
        await expect(quizAction(page)).toHaveText(text("다음"));
        await quizAction(page).click();
      }
    }
    await expect(sentence(page, text("없으면 바로 결과를 봐도 돼요."))).toBeVisible();
    await expect(quizAction(page)).toHaveAccessibleName(text("내 제형 보기"));
  });

  test(`${lang}: the result names the type, the picks say why, and care says when to see a doctor`, async ({ page }) => {
    await start(page, lang, SURVEY);
    await page.goto("/report");
    await expect(page.getByRole("tab")).toHaveText([text("내 제형"), text("제품"), text("루틴")]);
    const reveal = page.getByTestId("type-reveal");
    await expect(reveal.getByRole("heading", { level: 1 })).toHaveText(name);
    await expect(reveal.getByText(text(MY_TYPE.line), { exact: true })).toBeVisible();
    await expect(reveal.getByRole("button")).toHaveText([text("친구에게 보내기"), text("나에게 맞는 제품 보기")]);
    await expect(sentence(page, text(MY_TYPE.body))).toBeVisible();

    await openReportTab(page, 1);
    await expect(h1(page)).toHaveText(text("{name} 피부에 맞춘 제품", { name }));
    // What they were picked by. The three words are the visitor's own answers, so the
    // sentence is matched around them and then asked for the one it cannot do without.
    const basis = page.getByRole("main").getByText(filled(lang, "피부 타입({type}), 고민({concerns}), 가격대({budget})를 보고 골랐어요. 한 종류에 최대 세 개만 보여드려요."));
    await expect(basis).toBeVisible();
    expect((await basis.innerText()).toLowerCase()).toContain(text("모공").toLowerCase());
    const card = page.getByTestId("product-card").first();
    const priceNote = card.getByText(text("현재 가격, 옵션, 전성분은 판매처에서 다시 확인해 주세요."), { exact: true });
    await expect(priceNote).toBeHidden();
    await card.getByText(text("성분과 특징"), { exact: true }).click();
    await expect(priceNote).toBeVisible();

    await openReportTab(page, 2);
    await expect(h1(page)).toHaveText(text("오늘부터 가볍게 시작할 루틴"));

    await page.goto("/care");
    await expect(h1(page)).toHaveText(text("{name} 피부에 맞춘 제품", { name }));
    const clinic = page.locator("#care-clinic");
    await expect(clinic.getByRole("heading", { level: 2 })).toHaveText(text("피부 고민이 계속 신경 쓰인다면"));
    await expect(clinic.getByText(text("이 분석은 미용 참고용이에요. 통증·급격한 변화·지속되는 트러블이 있다면 앱보다 전문 진료를 먼저 받아보세요."), { exact: true })).toBeVisible();
    await expect(clinic.getByText(text("시술이나 처방 판단은 앱이 아니라 병원 상담에서 결정해야 해요."), { exact: true })).toBeVisible();
  });

  test(`${lang}: the reminder says what will be sent, and check-in and studio say what they are for`, async ({ page }) => {
    await page.route("**/api/reengage/subscribe", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) }),
    );
    await start(page, lang, SURVEY);
    await page.goto("/report");
    await openReportTab(page, 2);
    await expect(page.getByRole("heading", { name: text("2주 뒤, 루틴은 잘 맞는지 같이 확인해 볼까요?"), exact: true })).toBeVisible();
    await expect(sentence(page, text("2주와 4주 뒤에 한 번씩 이메일로 가볍게 알려드릴게요. 원할 때 언제든 그만 받을 수 있어요."))).toBeVisible();
    await page.getByRole("textbox", { name: text("이메일 주소"), exact: true }).fill("person@example.com");
    await page.getByRole("checkbox", { name: text("리마인드 발송을 위해 이메일 저장에 동의해요"), exact: true }).check();
    await page.getByRole("button", { name: text("이메일로 알림 받기"), exact: true }).click();
    await expect(page.getByRole("status")).toHaveText(text("알림을 신청했어요. 2주 뒤에 잊지 않도록 알려드릴게요."));

    // The address in that mail. Opened where no product was ever started, it says so.
    await page.goto("/checkin");
    await expect(h1(page)).toHaveText(text("스킨케어, 직접 써보니 어땠나요?"));
    await expect(sentence(page, text("짧게 사용감을 남겨두면 내 루틴을 돌아보기 좋아요."))).toBeVisible();
    await expect(sentence(page, text("사용 시작은 버튼을 누른 브라우저에만 저장돼요. 다른 곳에서 눌렀다면 거기에서 열어 주세요."))).toBeVisible();

    await page.goto("/studio");
    await expect(h1(page)).toHaveText(text("내 제형 카드"));
    // A picture carries no link, so the card itself has to ask the question.
    const card = page.getByTestId("share-card");
    await expect(card).toContainText(text(MY_TYPE.line));
    await expect(card).toContainText(text("내 피부는 어떤 제형일까?"));
    await expect(page.getByRole("button", { name: text("이미지 공유하기"), exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: text("이미지로 저장하기"), exact: true })).toBeVisible();
  });

  test(`${lang}: check-in keeps its promise while waiting, once saved, and when all are done`, async ({ page }) => {
    const week = 7 * 24 * 60 * 60 * 1000;
    await start(page, lang);
    await page.addInitScript((startedAt) => {
      if (localStorage.getItem("gyeol_purchases")) return;
      localStorage.setItem("gyeol_purchases", JSON.stringify([{ id: "copy-checkin-use", sku_id: "cr3", name: "레드 블레미쉬 수분 크림", confirmedUse: true, ts: startedAt }]));
    }, Date.now() - week);

    await page.goto("/checkin");
    await expect(sentence(page, text("2주 정도 사용해 본 뒤에 다시 물어볼게요."))).toBeVisible();
    await expect(page.getByRole("main").getByRole("group")).toHaveCount(0);

    await page.evaluate((startedAt) => {
      const uses = JSON.parse(localStorage.getItem("gyeol_purchases") ?? "[]");
      localStorage.setItem("gyeol_purchases", JSON.stringify(uses.map((use: { ts: number }) => ({ ...use, ts: startedAt }))));
    }, Date.now() - 3 * week);
    await page.reload();

    // By question first: in English and Arabic two of the three are answered with "Yes".
    for (const [question, answer] of [["마음에 들었나요?", "좋아요"], ["쓰는 동안 트러블이 있었나요?", "없었어요"], ["재구매할래요?", "할래요"]]) {
      await page.getByRole("group", { name: text(question) }).getByRole("button", { name: text(answer), exact: true }).click();
    }
    await page.getByRole("button", { name: text("기록하기"), exact: true }).click();

    await expect(page.getByRole("status")).toHaveText(text("남겨주신 피드백을 저장했어요."));
    await expect(sentence(page, text("체크인을 모두 마쳤어요. 다음 스킨케어가 궁금할 때 다시 피부를 살펴보세요."))).toBeVisible();
    await expect(page.getByRole("link", { name: text("오늘 피부 다시 살펴보기"), exact: true })).toHaveAttribute("href", "/scan");
  });

  test(`${lang}: privacy shows every transfer without a tap, and each delete says what it leaves`, async ({ page }) => {
    await start(page, lang);
    await page.goto("/privacy");
    await expect(h1(page)).toHaveText(text("사진과 데이터는 이렇게 사용해요"));
    await expect(sentence(page, text("기본 촬영은 기기에서 처리하고, 필요한 기능만 직접 선택할 수 있어요."))).toBeVisible();

    // What leaves the device, and for how long it is kept. It used to sit in a closed
    // <details>; now nobody has to find it.
    await expect(page.locator("main details")).toHaveCount(0);
    const provider = text("AI 분석을 선택한 촬영에서만 얼굴 부분 이미지가 Google Gemini 또는 OpenAI로 전송되며, 현재 추천을 만드는 데 사용돼요.");
    const research = text("연구용 저장을 선택하면 이 브라우저에 얼굴 부분 이미지를 최대 120개, 라벨과 사진에서 읽은 숫자, 촬영 품질 정보를 최대 500개까지 보관해요. 파일럿에서 별도로 동의한 연구 데이터의 서버 보존 기간은 기본 180일이에요.");
    const email = text("이메일 알림 기록에는 이메일, 동의 문구 버전과 발송 시각이 저장돼요. 해지하거나 마지막 알림을 보낸 뒤 30일 안에 삭제 대상이 됩니다.");
    const memory = text("촬영할 때마다 사진에서 읽은 숫자를 이 브라우저에 최대 200번까지 남겨서, 다음 촬영을 평소와 비교할 때 써요. 이 비교 기록은 외부로 보내지 않아요.");
    for (const said of [provider, research, email, memory]) await expect(sentence(page, said)).toBeVisible();
    // The names and the numbers, whatever the language does with the words around them.
    for (const [said, facts] of [[provider, ["Gemini", "OpenAI"]], [research, ["120", "500", "180"]], [memory, ["200"]], [email, ["30"]]] as const) {
      for (const fact of facts) expect(said).toContain(fact);
    }

    // The short answers at the top each jump to the part that spells them out.
    for (const [key, id] of [["기기에서 먼저 확인해요", "device"], ["선택한 기능만 사용해요", "chosen"], ["언제든 관리할 수 있어요", "delete"]]) {
      await page.getByRole("heading", { level: 2, name: text(key), exact: true }).getByRole("link").click();
      await expect(page.locator(`#${id} > h2`)).toBeInViewport();
    }

    await page.getByRole("button", { name: text("이 기기의 ARU 데이터 모두 지우기"), exact: true }).click();
    await expect(page.getByRole("heading", { name: text("이 기기의 데이터를 모두 지울까요?"), exact: true })).toBeVisible();
    await expect(sentence(page, text("촬영 결과, 질문 답변, 체크인과 설정이 삭제돼요. 이메일 알림과 연구 서버 데이터는 포함되지 않아요."))).toBeVisible();
    await expect(page.getByRole("button", { name: text("모두 지우기"), exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: text("ARU는 화장품 선택을 도와드려요"), exact: true })).toBeVisible();
    await expect(sentence(page, text("의료 진단이나 치료를 제공하지 않아요. 피부가 불편하거나 변화가 오래 이어지면 전문가와 상담해 주세요."))).toBeVisible();
  });

  test(`${lang}: the unsubscribe page says what stops, and that a bare link cannot do it`, async ({ page }) => {
    await start(page, lang);
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto("/unsubscribe");
    await expect(h1(page)).toHaveText(text("이메일 알림을 그만 받을까요?"));
    await expect(sentence(page, text("2주·4주 루틴 확인 메일을 중단해요."))).toBeVisible();
    await expect(page.getByRole("button", { name: text("이메일 알림 해지하기"), exact: true })).toBeDisabled();
    await expect(sentence(page, text("이 링크는 사용할 수 없거나 유효 기간이 지났어요."))).toBeVisible();
    await fontsReady(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
}
