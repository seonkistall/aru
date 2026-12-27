import { beforeEach, describe, expect, it, vi } from "vitest";
import { getLabels, saveLabel, type SampleMeta } from "@/lib/labels";
import { buildLocalSyncPayload } from "@/lib/sync-payload";
import { DEVICE_DATA_KEY } from "@/lib/device-data";

/** /privacy says the numbers read from a face are kept in the browser, and the server deletes
 *  no label. So they stay out of what /ops sends, while the device keeps them for its export. */
describe("the numbers read from a face", () => {
  beforeEach(() => {
    const store: Record<string, string> = {};
    const area = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v), removeItem: (k: string) => void delete store[k] };
    vi.stubGlobal("window", { localStorage: area });
    vi.stubGlobal("localStorage", area);
  });

  it("are not in the sync payload, and the rest of the label is", () => {
    const meta = { participantId: "P001", sessionId: "s", labelMode: "blind", scanInputs: { version: "v", row: [0.123456, 2] } } as SampleMeta;
    const labels = { oil: 1, redness: 0, pores: 2 };
    saveLabel({ ts: 1, labels, meta } as Parameters<typeof saveLabel>[0]);
    localStorage.setItem(DEVICE_DATA_KEY.cropSamples, JSON.stringify([{ id: "c", ts: 1, dataUrl: "data:image/jpeg;base64,AA", labels, meta }]));
    const sent = JSON.stringify(buildLocalSyncPayload());
    expect(sent).not.toContain("scanInputs");
    expect(sent).not.toContain("0.123456");
    const { labels: rows, cropSamples } = JSON.parse(sent);
    for (const [row] of [rows, cropSamples]) expect(row.meta).toMatchObject({ participantId: "P001", labelMode: "blind" });
    expect(getLabels()[0].meta?.scanInputs?.row).toEqual([0.123456, 2]);
  });
});
