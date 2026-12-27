"use client";

import { useEffect } from "react";
import { loadWebFont } from "@/lib/web-font";

export function WebFont() {
  useEffect(() => void loadWebFont(), []);
  return null;
}
