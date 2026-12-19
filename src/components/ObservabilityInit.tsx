"use client";

import { useEffect } from "react";
import { createFaroTelemetrySink, initFaro } from "@/lib/observability/faro";
import { gardenTelemetry } from "@/lib/observability/telemetry";

export function ObservabilityInit() {
  useEffect(() => {
    const faro = initFaro();
    if (!faro) return;
    return gardenTelemetry.subscribe(createFaroTelemetrySink(faro));
  }, []);

  return null;
}
