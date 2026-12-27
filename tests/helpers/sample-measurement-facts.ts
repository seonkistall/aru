import type { MEASUREMENT_FACTS as SHIPPED } from "@/lib/measurement-facts";

/** Stands in for lib/measurement-facts.ts, whose values are blank until the owner fills them. */
export const MEASUREMENT_FACTS: typeof SHIPPED = {
  noticeDate: "2025-01-01",
  effectiveDate: "2025-01-08",
  operator: "Sample Operator",
  officer: "Sample Officer",
  contactEmail: "sample@example.com",
  transferItem: 5,
  hostingCountries: ["KR", "US"],
  databaseCountry: "KR",
  databaseLogCountries: ["SG"],
  databaseSupportCountries: ["SG", "EU"],
  hostingSubprocessors: "https://example.com/hosting",
  databaseSubprocessors: "https://example.com/database",
};
