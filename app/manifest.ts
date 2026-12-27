import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ARU 아루: skin texture test and K-beauty log",
    short_name: "ARU 아루",
    description: "Five questions, eight skin textures. Find yours, see K-beauty products that go with it, and keep a ten-second weekly log. 질문 5개로 내 피부 제형을 찾고, 어울리는 제품과 주간 기록까지 한곳에서 볼 수 있어요.",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    lang: "en",
    categories: ["beauty", "lifestyle"],
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  };
}
