import type { Metadata } from "next";

/**
 * The site's own origin, as already set in `app/layout.tsx`'s `metadataBase`.
 * Kept here so the sitemap and robots routes cannot drift from the metadata.
 * Changing this changes the production domain — it is not a cycle's to change.
 */
export const SITE_URL = "https://aru-beauty.vercel.app";

/**
 * Which routes a search engine may index.
 *
 * `index: true` means one thing only, and it was measured rather than assumed
 * (`docs/discovery-metadata.md`): a first-time visitor with EMPTY device storage
 * sees real content at this URL. Everything else in ARU renders from device
 * storage (localStorage or sessionStorage), so a crawler arriving cold gets an
 * empty state ("There's no report to continue from yet.") or a redirect. Those pages still get a title
 * and a description — people share them — but they do not belong in search
 * results, and `/ops`, `/pilot` and `/eval` are research-only.
 *
 * Language is chosen client-side from localStorage on these SAME URLs, so there is
 * nothing for an `hreflang` alternate to point at. The public type pages (app/t) are the
 * exception: one address per language, with their own metadata and alternates in
 * lib/type-pages.ts.
 */
export type SeoRoute = {
  /** Path as served, always starting with "/". */
  path: string;
  title: string;
  description: string;
  /** May a search engine list this URL? */
  index: boolean;
};

export const SEO_ROUTES: readonly SeoRoute[] = [
  {
    path: "/",
    title: "What texture is your skin? | ARU",
    description:
      "Five questions, eight skin textures. Find yours, see K-beauty products that go with it, and keep a ten-second weekly log. No sign-up, no photo needed.",
    index: true,
  },
  {
    path: "/scan",
    title: "Skin check with your phone camera | ARU",
    description:
      "Line up your face with the on-screen guide and ARU takes the photo once the brightness and your position look right. The camera check runs on your own device.",
    index: true,
  },
  {
    path: "/survey",
    title: "Skin texture test | ARU",
    description:
      "Five quick questions about how your skin feels after washing, at 3 p.m. and with something new. The answer is one of eight textures.",
    index: true,
  },
  {
    path: "/privacy",
    title: "Privacy and consent | ARU",
    description:
      "What ARU does with your photo and your answers: what stays on your device, what you opt into separately, and how to withdraw at any time.",
    index: true,
  },
  {
    path: "/guide/serum-for-combination-skin",
    title: "Serums for combination skin | ARU",
    description:
      "What to look for in a serum when your skin is shiny in some zones and tight in others, with the four serums in ARU's catalogue listed for combination skin and the grounds each one is there on.",
    index: true,
  },
  {
    path: "/guide/toner-for-oily-skin",
    title: "Toners for oily skin | ARU",
    description:
      "What to look for in a toner when your skin runs oily, with the three toners in ARU's catalogue listed for oily skin, what each one is listed for, and where to start.",
    index: true,
  },
  {
    path: "/report",
    title: "Your skin texture | ARU",
    description:
      "Your texture type with the products and the simple routine that go with it, put together on your device from your own answers.",
    index: false,
  },
  {
    path: "/care",
    title: "Products and routine | ARU",
    description:
      "Product details and a simple morning and evening order, built from the report already on your device.",
    index: false,
  },
  {
    path: "/log",
    title: "Weekly skin log | ARU",
    description:
      "Three taps a week on shine, tightness and reactivity, kept on your device next to the products you started.",
    index: false,
  },
  {
    path: "/checkin",
    title: "Routine check-in | ARU",
    description:
      "Note how a product has felt so far, so you can look back on your routine later.",
    index: false,
  },
  {
    path: "/studio",
    title: "Share card | ARU",
    description: "Save your texture type as an image for a story or a post.",
    index: false,
  },
  {
    path: "/unsubscribe",
    title: "Email reminder settings | ARU",
    description: "Stop the 2- and 4-week routine check-in emails from ARU.",
    index: false,
  },
  {
    path: "/ops",
    title: "ARU operations console",
    description: "Internal dashboard. Not part of the product.",
    index: false,
  },
  {
    path: "/pilot",
    title: "ARU pilot session",
    description: "Internal research tool for pilot participants. Not part of the product.",
    index: false,
  },
  {
    path: "/eval",
    title: "ARU evaluation console",
    description: "Internal research tool for scoring scans. Not part of the product.",
    index: false,
  },
] as const;

export function seoRoute(path: string): SeoRoute {
  const route = SEO_ROUTES.find((entry) => entry.path === path);
  if (!route) throw new Error(`No SEO route registered for ${path}`);
  return route;
}

export function absoluteUrl(path: string): string {
  return path === "/" ? SITE_URL : `${SITE_URL}${path}`;
}

/**
 * Per-route metadata. `openGraph` and `twitter` are written out in full rather
 * than partially: Next.js replaces a metadata field in a child segment instead
 * of deep-merging it, so a child that set only `openGraph.title` would drop the
 * root's `images` and the page would share with no preview picture at all.
 */
export function seoMetadata(path: string): Metadata {
  const { title, description, index } = seoRoute(path);
  return {
    title,
    description,
    alternates: { canonical: path },
    robots: index ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: {
      title,
      description,
      url: path,
      siteName: "ARU",
      // The alt is what og.png shows: the wordmark and the home page's heading.
      images: [{ url: "/og.png", width: 1200, height: 630, alt: "ARU: What texture is your skin?" }],
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/og.png"],
    },
  };
}
