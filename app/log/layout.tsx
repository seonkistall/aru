import type { ReactNode } from "react";
import { seoMetadata } from "@/lib/seo";

export const metadata = seoMetadata("/log");

export default function LogLayout({ children }: { children: ReactNode }) {
  return children;
}
