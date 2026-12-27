"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { getCheckins, getProductUses, recordCheckin, type ProductUse } from "@/lib/store";
import { SKUS } from "@/lib/skus";
import { CheckIcon } from "@/app/components/brand";
import { t } from "@/lib/i18n/core";
import { useFunnelPageView } from "@/app/use-funnel-page-view";
import { useOnReturn } from "@/app/use-on-return";
import { checkinAnswered, checkinRound } from "@/lib/checkin-round";
import { DEVICE_DATA_KEY } from "@/lib/device-data";
import { sessionGet, sessionRemove, sessionSet } from "@/lib/session-store";
import { storedOption } from "@/lib/stored-option";

const roundFor = (ts: number) => checkinRound(ts, Date.now());

// The three answers on one card before 기록하기 has been pressed. Every field is
// optional because a half-answered card is the normal state, and `null` is the
// card's own "not answered yet".
type CheckinDraft = { sat: number | null; trouble: boolean | null; repurchase: boolean | null; round: number };

// The 만족도 scale, hoisted out of the `Seg` below so the card and the draft restore
// read the same list. `Seg` reports the 1-based index of the option tapped, so these are
// also the only values `sat` can be: a draft carrying anything else — a stale 0–5 scale,
// a 2.5, a 7 — renders no pressed pill while `ready` counts the answer, which is the
// same invisible state /survey had.
const SAT_OPTIONS = ["별로예요", "보통이에요", "좋아요"];
const SAT_VALUES = SAT_OPTIONS.map((_, index) => index + 1);

function loadCheckinDrafts(): Record<string, Partial<CheckinDraft>> {
  try {
    const raw = sessionGet(DEVICE_DATA_KEY.checkinDraft);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    // Same reasoning as /survey's draft read: a sessionStorage value is not private
    // to the code that wrote it, so the shape is checked before anything reaches
    // state, and each field is checked again at the restore below.
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Record<string, Partial<CheckinDraft>>;
  } catch {
    return {};
  }
}

function writeCheckinDrafts(drafts: Record<string, Partial<CheckinDraft>>): void {
  try {
    if (Object.keys(drafts).length === 0) sessionRemove(DEVICE_DATA_KEY.checkinDraft);
    else sessionSet(DEVICE_DATA_KEY.checkinDraft, JSON.stringify(drafts));
  } catch {
    // Storage unavailable (private mode, quota). A draft is a convenience; `save()`
    // has its own error surface for the answer that matters.
  }
}

export default function Checkin() {
  // The landing page for every re-engagement email, and until now the only step
  // of the journey that recorded nothing at all — so nobody could tell whether
  // those emails bring anyone back.
  useFunnelPageView("checkin_opened");
  const [productUses, setProductUses] = useState<ProductUse[] | null>(null);
  const [done, setDone] = useState<Record<string, boolean>>({});

  function readDevice() {
    Promise.all([getProductUses(), getCheckins()]).then(([allProductUses, checkins]) => {
      // Keep only the latest explicitly confirmed use start for each product.
      const seenSku = new Set<string>();
      const nextProductUses = allProductUses.filter((use) => (seenSku.has(use.sku_id) ? false : seenSku.add(use.sku_id)));
      const initial: Record<string, boolean> = {};
      for (const use of nextProductUses) {
        if (checkinAnswered(checkins, use, Date.now())) initial[use.id] = true;
      }
      setDone(initial);
      setProductUses(nextProductUses);
    }).catch(() => {
      // Without this, ANY rejection out of the two device reads leaves `productUses`
      // at null and the component's `productUses === null` branch renders an empty
      // <main> — a blank white screen, with no error boundary and no retry, for the
      // life of the install. This is the landing page for every re-engagement email,
      // so a blank screen costs the two CTAs in the empty state below (이번 주 피부
      // 기록하기 / 내 결과 보기). The wrong-shape rejection that made this reachable is fixed at
      // its source in lib/store.ts, but the missing catch was the reason a store
      // problem became a dead page rather than an empty one, and it would be the
      // reason again for the next one. Falling back to the empty state is honest: we
      // could not read any recorded use, and that is exactly what it says.
      setDone({});
      setProductUses([]);
    });
  }

  useEffect(readDevice, []);
  // Left open from the second week to the fourth, the page still showed the second week's
  // answer as the last word.
  useOnReturn(readDevice);

  if (productUses === null) return <main style={{ minHeight: "100svh" }} />;

  const dueProductUses = productUses.filter((use) => roundFor(use.ts) > 0);
  const waitingProductUses = productUses.filter((use) => roundFor(use.ts) === 0);
  const allDone = dueProductUses.length > 0 && dueProductUses.every((use) => done[use.id]);

  return (
    <main className="with-tabbar">
      <div className="page page-top">
        <h1 className="d2">{t("스킨케어, 직접 써보니 어땠나요?")}</h1>
        <p className="body" style={{ marginTop: 8 }}>{t("짧게 사용감을 남겨두면 내 루틴을 돌아보기 좋아요.")}</p>

        {productUses.length === 0 ? (
          <section style={{ marginTop: 32 }}>
            <h2 className="d3">{t("아직 기록된 사용 제품이 없어요")}</h2>
            <p className="body" style={{ marginTop: 6 }}>{t("추천 제품에서 ‘이 제품 사용 시작하기’를 누르면 2주와 4주 뒤에 여기에서 사용감을 남길 수 있어요.")}</p>
            {/* The reminder mail can be opened on another phone or in a mail app's own
                browser, where the recorded start is not there to be found. */}
            <p className="small" style={{ marginTop: 6 }}>{t("사용 시작은 버튼을 누른 브라우저에만 저장돼요. 다른 곳에서 눌렀다면 거기에서 열어 주세요.")}</p>
            <Link href="/log" className="btn btn-ink" style={{ marginTop: 20 }}>{t("이번 주 피부 기록하기")}</Link>
            <Link href="/report" className="link" style={{ marginTop: 10 }}>{t("내 결과 보기")}</Link>
          </section>
        ) : (
          <>
            {/* The ones that can be answered today come first: they are what the mail asked about. */}
            {[...dueProductUses, ...waitingProductUses].map((productUse, index) => (
              <CheckinCard key={`${productUse.id} ${roundFor(productUse.ts)}`} productUse={productUse} first={index === 0} done={Boolean(done[productUse.id])} onDone={() => setDone((d) => ({ ...d, [productUse.id]: true }))} />
            ))}
            {allDone && (
              <section style={{ marginTop: 32 }}>
                <p className="body">{t("체크인을 모두 마쳤어요. 다음 스킨케어가 궁금할 때 다시 피부를 살펴보세요.")}</p>
                <Link href="/log" className="btn btn-ink" style={{ marginTop: 16 }}>{t("이번 주 피부 기록하기")}</Link>
                <Link href="/scan" className="link" style={{ marginTop: 10 }}>{t("오늘 피부 다시 살펴보기")}</Link>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}

function CheckinCard({ productUse, first, done, onDone }: { productUse: ProductUse; first: boolean; done: boolean; onDone: () => void }) {
  const [sat, setSat] = useState<number | null>(null);
  const [trouble, setTrouble] = useState<boolean | null>(null);
  const [repurchase, setRepurchase] = useState<boolean | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const nameId = useId();
  const ready = sat !== null && trouble !== null && repurchase !== null;

  const sku = SKUS.find((s) => s.id === productUse.sku_id);
  const round = roundFor(productUse.ts);
  const due = round > 0;

  // A language tap remounts the whole subtree under `key={active}` (`lib/i18n.tsx`),
  // so the three answers held in `useState` alone went with the discarded tree — two
  // chips measured lost in cycle 61, on the post-purchase screen ARU's repeat
  // purchases run through. Mirrored into the storage the screen's own records already
  // use, `sessionStorage` under `DEVICE_DATA_KEY.checkinDraft`, keyed by the recorded
  // product use so two cards cannot overwrite each other. Nothing goes in
  // `localStorage`, and what `save()` sends is unchanged.
  useEffect(() => {
    // sessionStorage is client-only, so the read is a post-mount effect for the same
    // reason /survey's is: reading it in the initial render is an SSR mismatch.
    /* eslint-disable react-hooks/set-state-in-effect */
    const draft = loadCheckinDrafts()[productUse.id];
    // What was half answered about the second week is not an answer about the fourth.
    if (draft && (draft.round === undefined || draft.round === round)) {
      // Membership, not `typeof`: see SAT_VALUES above. The two toggles are already as
      // narrow as they get — `boolean` IS their option list, both members rendered.
      const sat = storedOption(SAT_VALUES, draft.sat);
      if (sat !== null) setSat(sat);
      if (typeof draft.trouble === "boolean") setTrouble(draft.trouble);
      if (typeof draft.repurchase === "boolean") setRepurchase(draft.repurchase);
    }
    setDraftLoaded(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [productUse.id, round]);

  // Gated on `draftLoaded` so the first render cannot overwrite a stored draft with
  // the empty initial state, and on `!done` so the removal in `save()` below is not
  // undone by the re-render that `onDone()` causes.
  useEffect(() => {
    if (!draftLoaded || done) return;
    const drafts = loadCheckinDrafts();
    if (sat === null && trouble === null && repurchase === null) delete drafts[productUse.id];
    else drafts[productUse.id] = { sat, trouble, repurchase, round };
    writeCheckinDrafts(drafts);
  }, [draftLoaded, done, productUse.id, round, sat, trouble, repurchase]);

  async function save() {
    if (!ready || !due) return;
    const saved = await recordCheckin({ sku_id: productUse.sku_id, week: round === 4 ? 4 : 2, satisfaction: sat, trouble, repurchase });
    if (!saved) {
      setSaveFailed(true);
      return;
    }
    setSaveFailed(false);
    // The answers live in the checkin record from here on, so the draft has nothing
    // left to hold — the same place /survey removes its draft, next to the success.
    const drafts = loadCheckinDrafts();
    delete drafts[productUse.id];
    writeCheckinDrafts(drafts);
    onDone();
  }

  return (
    <article style={{ marginTop: 28, paddingTop: first ? 0 : 28, borderTop: first ? undefined : "1px solid var(--line)" }}>
      <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
        {sku?.image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={sku.image} alt="" width={72} height={72} style={{ width: 72, height: 72, borderRadius: 10, objectFit: "cover", flexShrink: 0 }} />
        )}
        <div style={{ minWidth: 0 }}>
          <p className="small" style={{ fontWeight: 600 }}>{due ? t("{round}주차", { round }) : t("사용 중")}</p>
          <h2 id={nameId} className="d3" style={{ marginTop: 1 }}>{t(productUse.name)}</h2>
        </div>
      </div>
      {!due ? (
        <p className="small" style={{ marginTop: 12 }}>{t("2주 정도 사용해 본 뒤에 다시 물어볼게요.")}</p>
      ) : done ? (
        <p role="status" style={{ display: "flex", alignItems: "center", gap: 8, margin: "14px 0 0", fontSize: 15.5, fontWeight: 600, color: "var(--success)" }}>
          <CheckIcon size={20} />
          {t("남겨주신 피드백을 저장했어요.")}
        </p>
      ) : (
        <>
          <Row label="마음에 들었나요?" of={nameId} columns={3}><Seg options={SAT_OPTIONS} value={sat} onPick={setSat} /></Row>
          <Row label="쓰는 동안 트러블이 있었나요?" of={nameId} columns={2}><Toggle value={trouble} onPick={setTrouble} yes="있었어요" no="없었어요" /></Row>
          <Row label="재구매할래요?" of={nameId} columns={2}><Toggle value={repurchase} onPick={setRepurchase} yes="할래요" no="아니요" /></Row>
          <button type="button" className="btn btn-ink" style={{ marginTop: 24 }} onClick={save} disabled={!ready}>{t("기록하기")}</button>
          {saveFailed && (
            <p role="status" style={{ margin: "12px 0 0", fontSize: 14, lineHeight: 1.5, color: "var(--alert)" }}>
              {t("저장하지 못했어요. 브라우저 저장공간을 확인한 뒤 다시 시도해 주세요.")}
            </p>
          )}
        </>
      )}
    </article>
  );
}

// The answers are bare 있었어요/할래요-style toggles, and in English "Yes" answers both
// the breakout and the repurchase question, so each row is a group named by its own
// question and the card's product: a screen reader landing on a toggle hears which
// question, for which product, it answers. Both names are text already on the card.
function Row({ label, of, columns, children }: { label: string; of: string; columns: 2 | 3; children: React.ReactNode }) {
  const id = useId();
  return (
    <div style={{ marginTop: 22 }}>
      <h3 id={id} style={{ margin: 0, fontSize: 16.5, fontWeight: 600, lineHeight: 1.45, textWrap: "balance", color: "var(--ink)" }}>{t(label)}</h3>
      <div role="group" aria-labelledby={`${of} ${id}`} style={{ display: "grid", gridTemplateColumns: `repeat(${columns}, 1fr)`, gap: 8, marginTop: 10 }}>
        {children}
      </div>
    </div>
  );
}

function Seg({ options, value, onPick }: { options: string[]; value: number | null; onPick: (value: number) => void }) {
  return options.map((option, i) => (
    <Answer key={option} on={value === i + 1} label={option} onPick={() => onPick(i + 1)} />
  ));
}

function Toggle({ value, onPick, yes, no }: { value: boolean | null; onPick: (value: boolean) => void; yes: string; no: string }) {
  return (
    <>
      <Answer on={value === true} label={yes} onPick={() => onPick(true)} />
      <Answer on={value === false} label={no} onPick={() => onPick(false)} />
    </>
  );
}

function Answer({ on, label, onPick }: { on: boolean; label: string; onPick: () => void }) {
  return (
    <button type="button" className="chip" style={{ minHeight: 54 }} aria-pressed={on} onClick={onPick}>
      {t(label)}
    </button>
  );
}
