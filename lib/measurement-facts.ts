/**
 * What the measurement notice on /privacy has to say and only the owner can supply.
 *
 * While any of these is null the notice cannot be written, so nothing is sent and the
 * server stores nothing, whatever NEXT_PUBLIC_FUNNEL_FLUSH says (lib/measurement.ts).
 * Never fill one with a guess: every value is printed on /privacy as a fact. Where to look
 * each one up is in docs/funnel-flush-design.md, section 10.
 */
export type MeasurementFacts = {
  /** The day the advance notice goes up, "YYYY-MM-DD" in Korea. */
  noticeDate: string;
  /** The day sending starts, "YYYY-MM-DD" in Korea, at least seven days after noticeDate. */
  effectiveDate: string;
  operator: string;
  /** The person or team answering for personal information. */
  officer: string;
  contactEmail: string;
  /** Which item (1 to 5) of article 28-8, paragraph 1 of the Personal Information Protection
   *  Act allows the data to be handled abroad. Needs a lawyer's or the regulator's answer. */
  transferItem: number;
  /** ISO country codes; "EU" is accepted. Where the functions run, and the company's own country. */
  hostingCountries: readonly string[];
  /** Where the Supabase project keeps the table, its logs, and where its support may look from. */
  databaseCountry: string;
  databaseLogCountries: readonly string[];
  databaseSupportCountries: readonly string[];
  /** The two companies' own lists of the companies they use. Open each before pasting it. */
  hostingSubprocessors: string;
  databaseSubprocessors: string;
};

export const MEASUREMENT_FACTS: { readonly [K in keyof MeasurementFacts]: MeasurementFacts[K] | null } = {
  noticeDate: null,
  effectiveDate: null,
  operator: null,
  officer: null,
  contactEmail: null,
  transferItem: null,
  hostingCountries: null,
  databaseCountry: null,
  databaseLogCountries: null,
  databaseSupportCountries: null,
  hostingSubprocessors: null,
  databaseSubprocessors: null,
};
