"use client";

import { useEffect, useState } from "react";
import { usageSendingOff } from "@/lib/funnel-flush";
import { measurementPhase, usageRecordsHeld, type MeasurementPhase } from "@/lib/measurement";
import { useOnReturn } from "./use-on-return";

/**
 * Whether usage records are being sent, whether this browser switched that off, and whether
 * the server may hold some from before. The server and the first paint know neither the
 * visitor's date nor their choice, so all start at "off" and are read after mount, and again
 * when a tab left open comes back.
 */
export function useMeasurement(): { phase: MeasurementPhase; off: boolean; held: boolean; read: () => void } {
  const [phase, setPhase] = useState<MeasurementPhase>("off");
  const [off, setOff] = useState(false);
  const [held, setHeld] = useState(false);
  const read = () => {
    setPhase(measurementPhase());
    setOff(usageSendingOff());
    setHeld(usageRecordsHeld());
  };
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(read, []);
  useOnReturn(read);
  return { phase, off, held, read };
}
