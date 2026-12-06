import { describe, expect, it } from "vitest";

import {
  PROACTIVE_ALERT_TYPE,
  PROACTIVE_ALERT_TYPES,
} from "@/src/contexts/proactive-alerts/constants/proactive-alert-types";

const REMOVED_NEGATIVE_TYPES = [
  "stale_low_views",
  "views_no_leads",
  "views_drop",
  "weekly_summary",
];

describe("proactive-alert-types", () => {
  it("no expone alertas de rendimiento negativo en el catálogo", () => {
    const catalog_types = PROACTIVE_ALERT_TYPES.map((item) => item.type as string);
    for (const removed of REMOVED_NEGATIVE_TYPES) {
      expect(catalog_types).not.toContain(removed);
    }
  });

  it("mantiene catálogo alineado con los tipos definidos", () => {
    const catalog_types = PROACTIVE_ALERT_TYPES.map((item) => item.type).sort();
    expect(catalog_types).toEqual(Object.values(PROACTIVE_ALERT_TYPE).sort());
  });
});
