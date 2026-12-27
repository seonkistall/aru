import { describe, expect, it } from "vitest";
import { checkinAnswered, checkinRound } from "@/lib/checkin-round";
import type { Checkin } from "@/lib/store";

const DAY = 86_400_000;
const now = new Date(2026, 11, 27, 12, 0).getTime();
const row = (over: Partial<Checkin>): Checkin => ({ id: "c", sku_id: "s1", week: 2, satisfaction: 3, trouble: false, repurchase: true, ts: now - DAY, ...over });

describe("check-in rounds, shared by /checkin and the link on /log", () => {
  it("opens round 2 at two weeks and round 4 at four", () => {
    expect([13, 14, 27, 28, 90].map((days) => checkinRound(now - days * DAY, now))).toEqual([0, 2, 2, 4, 4]);
  });

  it("counts a round answered only by an answer to that round of that use", () => {
    const use = { sku_id: "s1", ts: now - 15 * DAY };
    expect(checkinAnswered([row({})], use, now)).toBe(true);
    expect(checkinAnswered([row({ sku_id: "s2" })], use, now)).toBe(false);
    expect(checkinAnswered([row({ week: 4 })], use, now)).toBe(false);
    // Answered before this use started, so it was about an earlier one.
    expect(checkinAnswered([row({ ts: now - 16 * DAY })], use, now)).toBe(false);
    // Two weeks later the same use is due again.
    expect(checkinAnswered([row({})], { sku_id: "s1", ts: now - 29 * DAY }, now)).toBe(false);
  });
});
