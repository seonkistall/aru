/**
 * The words for the eight texture types. Korean source strings are the dictionary keys,
 * as everywhere else, so a client screen renders them with `t()` and the public type
 * pages (app/t) read them from the dictionaries through `lib/i18n/server.ts`.
 *
 * Every line here describes how skin feels and what someone might like to use. None of it
 * says what a product does to skin; tests/texture-copy.test.ts runs the whole table
 * through the claim filter in all five languages.
 */
import type { Axis, AxisScores, TextureKey } from "./texture-type";

export type TextureCopy = {
  name: string;
  /** One line someone would send to a friend about themselves. */
  line: string;
  body: string;
  /** Textures and ingredients worth looking for. */
  likes: readonly [string, string, string];
  /** What they can leave out. */
  skip: string;
  tip: string;
};

export const TEXTURE_COPY: Record<TextureKey, TextureCopy> = {
  watergel: {
    name: "수분젤",
    line: "겉은 반짝, 속은 목마름",
    body: "낮이 되면 윤기가 올라오는데 세안하고 나면 당기는 편이에요. 번들거림만 보고 크림을 건너뛰면 속당김이 더 신경 쓰일 수 있어요.",
    likes: ["젤 크림", "히알루론산", "판테놀"],
    skip: "오일이 많은 밤은 지금 없어도 돼요.",
    tip: "크림은 빼지 말고 양만 반으로 줄여 보세요.",
  },
  jelly: {
    name: "젤리",
    line: "탱글해 보여도 은근히 까다로움",
    body: "번들거림과 당김이 같이 오고, 새 제품에도 금방 반응하는 편이에요. 여러 개를 한꺼번에 바꾸면 뭐가 안 맞았는지 알기 어려워요.",
    likes: ["무향 수분 세럼", "센텔라", "글리세린"],
    skip: "강한 각질 케어는 지금 없어도 돼요.",
    tip: "새 제품은 2주에 하나씩만 들여 보세요.",
  },
  dew: {
    name: "이슬",
    line: "오후 세 시, 알아서 빛나는 얼굴",
    body: "시간이 지나면 윤기가 먼저 올라와요. 당김이 적고 웬만한 제품은 무난하게 받아들이는 편이라, 가볍게 끝내는 루틴이 잘 어울려요.",
    likes: ["워터리 토너", "나이아신아마이드", "산뜻한 선크림"],
    skip: "크림 두 겹은 지금 없어도 돼요.",
    tip: "오후 윤기는 티슈로 한 번 눌러 주는 것부터 시작해 보세요.",
  },
  foam: {
    name: "거품",
    line: "금방 올라오고, 금방 놀람",
    body: "윤기가 빨리 돌고, 새 제품을 쓰면 붉어지거나 따가운 날이 있어요. 뽀득하게 씻고 싶어지는 타입이라 세안 강도부터 보는 게 좋아요.",
    likes: ["약산성 클렌저", "어성초", "젤 크림"],
    skip: "뽀득한 세안제는 지금 없어도 돼요.",
    tip: "세안은 하루 두 번, 미지근한 물로 해 보세요.",
  },
  cream: {
    name: "크림",
    line: "촉촉함은 아무리 발라도 모자람",
    body: "세안하고 나면 금방 당기고, 오후가 돼도 번들거림이 적은 편이에요. 조금 묵직한 제형도 편하게 느껴요.",
    likes: ["세라마이드", "시어버터", "히알루론산"],
    skip: "매트하게 마무리되는 제품은 지금 없어도 돼요.",
    tip: "물기가 조금 남아 있을 때 발라 보세요.",
  },
  balm: {
    name: "멜팅밤",
    line: "천천히 녹여 줘야 마음 여는 피부",
    body: "자주 당기고, 새 제품에도 금방 반응하는 편이에요. 성분이 단순하고 향이 없는 제품부터 고르면 마음이 편해요.",
    likes: ["세라마이드", "판테놀", "무향 크림"],
    skip: "향이 강한 제품은 지금 없어도 돼요.",
    tip: "손바닥에서 녹인 다음 눌러 바르면 문지를 일이 줄어요.",
  },
  milk: {
    name: "밀크",
    line: "뭘 발라도 무난해서 고르기 더 어려움",
    body: "번들거림도 당김도 적고, 새 제품에 잘 놀라지 않는 편이에요. 지금 쓰는 걸 지키면서 계절에 맞춰 조금만 바꾸면 충분해요.",
    likes: ["로션", "비타민C 유도체", "선크림"],
    skip: "세럼 여러 개는 지금 없어도 돼요.",
    tip: "잘 맞는 제품은 이름을 적어 두세요. 나중에 찾기 쉬워요.",
  },
  cotton: {
    name: "코튼",
    line: "보송한데 낯을 가림",
    body: "번들거림이나 당김은 크지 않은데, 새 제품이나 날씨 변화가 금방 티 나는 편이에요. 순한 제품 몇 개를 오래 쓰는 쪽이 잘 맞아요.",
    likes: ["무향 토너", "센텔라", "순한 선크림"],
    skip: "매주 바꾸는 신제품은 지금 없어도 돼요.",
    tip: "처음 쓰는 제품은 턱선에 먼저 발라 보세요.",
  },
};

export const AXES: readonly Axis[] = ["shine", "thirst", "quick"];

export const AXIS_COPY: Record<Axis, { label: string; low: string; high: string }> = {
  shine: { label: "윤기", low: "보송", high: "반짝" },
  thirst: { label: "당김", low: "편안", high: "목마름" },
  quick: { label: "반응", low: "느긋", high: "빠름" },
};

/** The word at the end of a gauge. 50 is the same line `textureType` splits the types on. */
export function axisWord(axis: Axis, scores: AxisScores): string {
  return scores[axis] > 50 ? AXIS_COPY[axis].high : AXIS_COPY[axis].low;
}
