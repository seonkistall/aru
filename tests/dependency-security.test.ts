import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");
const packageJson = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));

describe("production dependency security", () => {
  it("patches the PostCSS version bundled by Next", () => {
    // Next 16.4.6 pins postcss 8.5.23, which closes GHSA-fxqj-rqcc-2cmp (<= 8.5.22). The
    // override is a floor for every copy in the tree; the earlier ^8.5.10 held Next's own
    // pin down to 8.5.19 (cycle 123).
    expect(packageJson.overrides?.postcss).toBe("^8.5.23");
  });
});
