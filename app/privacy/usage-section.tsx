import { useEffect, useState } from "react";
import { USAGE_SWITCH_ID } from "@/app/components/advance-notice";
import { setUsageSending } from "@/lib/funnel-flush";
import { getLang, t } from "@/lib/i18n/core";
import type { MeasurementNotice } from "@/lib/measurement";
import type { MEASUREMENT_FACTS } from "@/lib/measurement-facts";

/**
 * What is sent to the server without being asked first, why, until when, and how to refuse.
 *
 * Every sentence is a statement about code: what is sent is FUNNEL_PROP_KEYS and
 * redactFunnelEvent (lib/funnel-contract.ts), when is lib/funnel-flush.ts, the deletion is
 * lib/server/usage-retention.ts, and the names, countries and dates come from the owner
 * (lib/measurement-facts.ts). Change one with the other.
 */
export function UsageSection({ notice, off, onSwitch }: { notice: MeasurementNotice; off: boolean; onSwitch: () => void }) {
  const [refused, setRefused] = useState(false);
  // Opened in a new tab, the page is laid out in English and then redrawn in the visitor's
  // language at another height, which leaves the browser's own jump to the switch off target.
  useEffect(() => {
    if (location.hash === `#${USAGE_SWITCH_ID}`) document.getElementById(USAGE_SWITCH_ID)?.scrollIntoView();
  }, []);
  const lang = getLang();
  const date = (at: number) => new Intl.DateTimeFormat(lang, { year: "numeric", month: "long", day: "numeric", timeZone: "Asia/Seoul" }).format(at);
  const countries = (codes: readonly string[]) => {
    const names = new Intl.DisplayNames(lang, { type: "region" });
    return new Intl.ListFormat(lang, { type: "conjunction" }).format(codes.map((code) => names.of(code) ?? code));
  };
  const starts = date(notice.startsAt);

  return (
    <section id="usage" style={{ marginTop: 56, scrollMarginTop: 20 }}>
      <h2 className="d2">{t("서버로 보내는 이용 기록")}</h2>

      <h3 className="d3" style={topic}>{t("왜 보내나요")}</h3>
      <p className="body" style={line}>{t("테스트를 끝까지 하는지, 공유하는지, 판매처를 누르는지, 몇 주 뒤에도 기록하는지 세려고 보내요. ARU를 고치는 데만 쓰고, 광고에는 쓰지 않아요.")}</p>

      <h3 className="d3" style={topic}>{t("무엇을 보내나요")}</h3>
      <ul className="body" style={{ ...line, paddingInlineStart: 20, listStyle: "disc" }}>
        <li>{t("첫 화면, 촬영, 테스트, 결과, 제품, 기록, 체크인 중 어느 화면을 열었는지")}</li>
        <li>{t("친구 링크로 들어왔는지, 촬영을 시작하고 마쳤는지, 테스트를 마쳤는지")}</li>
        <li>{t("주간 기록을 저장했는지, 첫 기록부터 몇 주째인지")}</li>
        <li>{t("어느 화면에서 어떤 방법으로 공유했는지, 어느 화면에서 어떤 판매처를 눌렀는지. 제품 화면에서 누르면 화면 언어도 들어가요.")}</li>
        <li>{t("카메라가 열리지 않거나 멈췄다면 그 이유")}</li>
        <li>{t("기록한 시각과 서버가 받은 시각, 기록마다 붙는 번호, 이 탭에서만 쓰는 무작위 번호")}</li>
      </ul>

      <h3 className="d3" style={topic}>{t("무엇을 넣지 않나요")}</h3>
      <p className="body" style={line}>{t("사진과 사진에서 읽은 내용, 테스트와 주간 기록의 답, 내 제형, 추천 제품, 직접 적은 제품 이름은 넣지 않아요. 내 이름과 이메일도 넣지 않고, 이메일 알림을 신청해도 이용 기록과 연결하지 않아요.")}</p>

      <h3 className="d3" style={topic}>{t("언제 보내나요")}</h3>
      <p className="body" style={line}>{t("ARU를 열 때, 다른 탭이나 앱으로 넘어갈 때, 닫을 때 인터넷으로 보내요. {date}부터 생긴 기록만 보내요.", { date: starts })}</p>

      <h3 className="d3" style={topic}>{t("언제 지우나요")}</h3>
      <p className="body" style={line}>{t("서버에 저장한 날부터 60일 안에 지워요. 매일 한 번 지울 때가 된 기록을 찾아 되살릴 수 없게 지워요. 그동안 센 횟수는 남겨 둘 수 있어요.")}</p>

      <div id={USAGE_SWITCH_ID} style={{ ...topic, scrollMarginTop: 20 }}>
        <h3 className="d3">{t("끄고 싶다면")}</h3>
        <label style={{ display: "flex", alignItems: "center", gap: 12, minHeight: "var(--tap-min)", marginTop: 8, padding: "6px 0", fontSize: 16, fontWeight: 600, color: "var(--ink)", cursor: "pointer" }}>
          <input
            type="checkbox"
            role="switch"
            checked={!off}
            onChange={(event) => {
              setRefused(!setUsageSending(event.target.checked));
              onSwitch();
            }}
            style={{ accentColor: "var(--ink)", width: 22, height: 22, margin: 0, flexShrink: 0 }}
          />
          {t("이용 기록 보내기")}
        </label>
        {refused && <p role="alert" style={{ margin: "8px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--alert)" }}>{t("설정을 저장하지 못했어요. 브라우저 저장공간 권한을 확인한 뒤 다시 시도해 주세요.")}</p>}
        <p className="body" style={line}>{t("끄면 그때부터 보내지 않아요. 꺼도 모든 기능을 똑같이 쓸 수 있어요. 다시 켜면 그 뒤에 생긴 기록만 보내요.")}</p>
        <p className="body" style={line}>{t("이 브라우저에만 적용되고, 아래 ‘이 기기의 ARU 데이터 모두 지우기’를 눌러도 꺼진 상태는 그대로예요. 브라우저에서 사이트 데이터가 지워지면 다시 켜지니, 그때는 한 번 더 꺼 주세요.")}</p>
        <p className="body" style={line}>{t("이미 보낸 기록에는 이름이나 계정이 없어서 내 기록만 골라 지우기는 어려워요.")}</p>
      </div>

      <h3 className="d3" style={topic}>{t("어디에 맡기나요")}</h3>
      <p className="body" style={line}>{t("아래 두 회사의 서버를 쓰고, 그 과정에서 이용 기록이 해외로 나갈 수 있어요. 보낼 때 암호화하고, 저장한 기록은 관리 권한이 있는 사람만 볼 수 있게 막아 둬요.")}</p>
      <p className="body" style={line}>
        <b><bdi>Vercel Inc.</bdi></b> <bdi>(privacy@vercel.com)</bdi>
        <br />
        {t("웹사이트를 운영하고 요청을 처리해요. 이용 기록과 접속 정보를 {places}에서 처리해요. 로그는 Vercel 방침에 따라 보관해요.", { places: countries(notice.hostingCountries) })}
      </p>
      <p className="body" style={line}>
        <b><bdi>Supabase Pte. Ltd.</bdi></b> <bdi>(privacy@supabase.com)</bdi>
        <br />
        {t("이용 기록을 {place}에 보관하고 60일 안에 지워요. 운영 로그는 {logs}에서, 기술 지원 중 조회는 {support}에서 이루어질 수 있어요.", {
          place: countries([notice.databaseCountry]),
          logs: countries(notice.databaseLogCountries),
          support: countries(notice.databaseSupportCountries),
        })}
      </p>
      <p className="body" style={line}>{t("두 회사가 일을 다시 맡기는 회사는 아래 목록에서 볼 수 있어요.")}</p>
      <p style={{ margin: 0, display: "flex", flexWrap: "wrap", columnGap: 24 }}>
        <a href={notice.hostingSubprocessors} className="link" rel="noreferrer">{t("{company} 목록", { company: "Vercel" })}</a>
        <a href={notice.databaseSubprocessors} className="link" rel="noreferrer">{t("{company} 목록", { company: "Supabase" })}</a>
      </p>
      <p className="body" style={line}>{t("위 스위치를 끄면 이용 기록은 두 회사로 가지 않아요. 접속 정보(IP 주소, 브라우저 정보)는 화면을 보여 주는 데 필요해서 스위치를 꺼도 전달돼요. IP 주소는 이용 기록에 넣지 않고, 요청이 한꺼번에 몰리는지 볼 때만 잠깐 써요.")}</p>

      <h3 className="d3" style={topic}>{t("처리 근거와 문의")}</h3>
      <p className="body" style={line}>{t("이용 기록은 「개인정보 보호법」 제15조 제1항 제6호(정당한 이익)에 따라 동의를 따로 받지 않고 처리해요. 해외 회사에 맡기는 근거는 같은 법 제28조의8 제1항 제{item}호예요.", { item: notice.transferItem })}</p>
      <UsageContact {...notice} />

      <h3 className="d3" style={topic}>{t("바뀐 점")}</h3>
      <p className="body" style={line}>{t("전에는 이용 기록을 이 기기에만 저장했어요. {date}부터는 일부를 서버로 보내고 60일 안에 지워요.", { date: starts })}</p>
      <p className="body" style={line}>{t("공고일 {noticed}, 시행일 {starts}", { noticed: date(notice.noticeAt), starts })}</p>
    </section>
  );
}

/** Who answers for the records and how to ask. Also shown on its own while the server still
 *  holds records from a measurement that has been stopped. */
export function UsageContact({ operator, officer, contactEmail }: Pick<typeof MEASUREMENT_FACTS, "operator" | "officer" | "contactEmail">) {
  return (
    <>
      <dl className="body" style={{ ...line, display: "grid", gridTemplateColumns: "fit-content(45%) minmax(0, 1fr)", columnGap: 16, rowGap: 4 }}>
        <dt>{t("운영자")}</dt>
        <dd style={value}><bdi>{operator}</bdi></dd>
        <dt>{t("개인정보 보호책임자")}</dt>
        <dd style={value}><bdi>{officer}</bdi></dd>
        <dt>{t("이메일")}</dt>
        <dd style={value}><a href={`mailto:${contactEmail}`} style={{ color: "inherit" }}><bdi>{contactEmail}</bdi></a></dd>
      </dl>
      <p className="body" style={line}>{t("이용 기록의 열람, 정정, 삭제, 처리 정지는 본인이나 법정대리인이 위 이메일로 요청할 수 있어요. 기록을 골라낼 수 없으면 그 이유를 알려 드려요.")}</p>
    </>
  );
}

const topic: React.CSSProperties = { marginTop: 32 };
const line: React.CSSProperties = { marginTop: 8 };
const value: React.CSSProperties = { margin: 0, overflowWrap: "anywhere" };
