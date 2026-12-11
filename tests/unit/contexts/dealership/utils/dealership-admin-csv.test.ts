import { describe, expect, it } from "vitest";

import { toDealershipAdminCsv } from "@/src/contexts/dealership/utils/dealership-admin-csv";
import type { DealershipAdminWithPlan } from "@/src/contexts/dealership/types/admin/dealership-admin-with-plan";

const base_row: DealershipAdminWithPlan = {
  id: "d1",
  name: 'Motor "Sur"; SL',
  slug: "motor-sur",
  description: "",
  email: "info@motor.es",
  phone_code: "+34",
  phone: "600000000",
  address: "",
  is_featured: false,
  rating: null,
  max_listings: 3,
  max_photos: 6,
  allow_videos: false,
  created_at: new Date("2024-01-01T00:00:00Z"),
  updated_at: new Date("2024-01-01T00:00:00Z"),
  members_count: 2,
  reviews_count: 0,
  vehicles_count: 0,
  owner: { profile_id: "p1", name: "Ana", last_name: "Ruiz", email: "ana@x.es", phone_code: null, phone: null },
  plan: {
    plan_id: "pl1",
    plan_name: "PRO 3",
    source: "subscription",
    starts_at: new Date("2024-03-15T10:00:00Z"),
    ends_at: new Date("2025-03-15T10:00:00Z"),
    auto_renew: true,
    price_cents: 2990,
    currency: "eur",
  },
  plan_status: "active",
};

describe("toDealershipAdminCsv", () => {
  it("antepone BOM, usa ';' y CRLF", () => {
    const csv = toDealershipAdminCsv([]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv.split("\r\n")).toHaveLength(1);
    expect(csv).toContain("Concesionario;Slug;Email;Owner");
  });

  it("escapa comillas y separadores y formatea precio en es-ES", () => {
    const line = toDealershipAdminCsv([base_row]).split("\r\n")[1];
    expect(line.startsWith('"Motor ""Sur""; SL";motor-sur')).toBe(true);
    expect(line).toContain(";29,90;");
    expect(line).toContain(";Suscripción;");
    expect(line).toContain(";Sí;active;");
  });

  it("deja vacíos plan y renovación cuando no hay plan y marca grants sin renovación", () => {
    const no_plan = toDealershipAdminCsv([{ ...base_row, plan: null, owner: null, plan_status: "none" }]);
    expect(no_plan.split("\r\n")[1]).toContain(";;;none;");

    const grant = toDealershipAdminCsv([
      { ...base_row, name: "Motor", plan: { ...base_row.plan!, source: "grant", auto_renew: null, price_cents: 0 }, plan_status: "courtesy" },
    ]);
    const cells = grant.split("\r\n")[1].split(";");
    expect(cells[6]).toBe("Gratuito");
    expect(cells[7]).toBe("0,00");
    expect(cells[10]).toBe("");
  });
});
