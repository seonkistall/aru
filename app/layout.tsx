import type { Metadata, Viewport } from "next";
import "./globals.css";
import { LanguageProvider } from "../lib/i18n";
import { AppHeader, TabBar } from "./components/app-chrome";
import { ServiceWorkerRegistration } from "./components/service-worker-registration";
import { FunnelFlush } from "./components/funnel-flush";
import { OpenAtTop } from "./components/open-at-top";
import { PageViewScope } from "./components/page-view-scope";
import { WebFont } from "./components/web-font";
import { SITE_URL, seoMetadata } from "../lib/seo";

// Metadata follows the product default language (English); the in-app
// experience localizes itself after load.
//
// This block is the DEFAULT for every route. Each route that has its own
// `layout.tsx` replaces it with `seoMetadata("/that-path")`; `/` has no layout
// of its own, so it is served from here — from the same `SEO_ROUTES` entry the
// sitemap reads, so the two cannot drift.
export const metadata: Metadata = {
  ...seoMetadata("/"),
  metadataBase: new URL(SITE_URL),
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#ffffff",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full">
        <ServiceWorkerRegistration />
        <WebFont />
        <FunnelFlush />
        <PageViewScope />
        <OpenAtTop />
        <LanguageProvider>
          <AppHeader />
          {children}
          <TabBar />
        </LanguageProvider>
      </body>
    </html>
  );
}
