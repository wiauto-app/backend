import { describe, expect, it } from "vitest";

import { raw_row_to_admin_with_plan } from "@/src/contexts/dealership/repositories/typeorm.dealership-admin-repository";
import { DEALERSHIP_PLAN_SUMMARY_SQL } from "@/src/contexts/dealership/repositories/dealership-plan-summary.sql";

const raw = (overrides: Record<string, unknown> = {}) => ({
  d_id: "d1",
  d_name: "Motor",
  d_slug: "motor",
  d_avatar_url: null,
  d_banner_url: null,
  d_description: "",
  d_website_url: null,
  d_email: "info@motor.es",
  d_phone_code: "+34",
  d_phone: "600",
  d_address: "",
  d_route: null,
  d_street_number: null,
  d_address_extra: null,
  d_postal_code: null,
  d_neighborhood: null,
  d_district: null,
  d_municipality: null,
  d_province: null,
  d_lat: null,
  d_lng: null,
  d_is_featured: false,
  d_rating: "4.50",
  d_max_listings: 3,
  d_max_photos: 6,
  d_allow_videos: false,
  d_created_at: "2024-01-01T00:00:00Z",
  d_updated_at: "2024-01-01T00:00:00Z",
  members_count: "2",
  reviews_count: "1",
  vehicles_count: "0",
  owner_profile_id: null,
  plan_id: null,
  plan_status: "none",
  ...overrides,
});

describe("raw_row_to_admin_with_plan", () => {
  it("sin owner ni plan devuelve null y estado none", () => {
    const row = raw_row_to_admin_with_plan(raw());
    expect(row.owner).toBeNull();
    expect(row.plan).toBeNull();
    expect(row.plan_status).toBe("none");
    expect(row.rating).toBe(4.5);
    expect(row.members_count).toBe(2);
    expect(row.address_details).toBeNull();
  });

  it("mapea las columnas d_* de dirección con formatted_lines", () => {
    const row = raw_row_to_admin_with_plan(
      raw({
        d_address: "Calle de Alcalá 100, 28009 Madrid",
        d_route: "Calle de Alcalá",
        d_street_number: "100",
        d_postal_code: "28009",
        d_municipality: "Madrid",
        d_province: "Madrid",
      }),
    );
    expect(row.address_details).toMatchObject({
      route: "Calle de Alcalá",
      formatted_lines: ["Calle de Alcalá 100", "28009 Madrid"],
    });
  });

  it("mapea plan de suscripción con renovación y precio", () => {
    const row = raw_row_to_admin_with_plan(
      raw({
        owner_profile_id: "p1",
        owner_name: "Ana",
        owner_email: "ana@x.es",
        plan_id: "pl1",
        plan_name: "PRO 3",
        plan_source: "subscription",
        plan_starts_at: "2024-03-15T10:00:00Z",
        plan_ends_at: "2025-03-15T10:00:00Z",
        auto_renew: true,
        plan_price_cents: "2990",
        plan_currency: "eur",
        plan_status: "expiring",
      }),
    );
    expect(row.owner?.email).toBe("ana@x.es");
    expect(row.plan).toMatchObject({ plan_name: "PRO 3", source: "subscription", auto_renew: true, price_cents: 2990 });
    expect(row.plan?.starts_at).toBeInstanceOf(Date);
    expect(row.plan_status).toBe("expiring");
  });

  it("grant: auto_renew null", () => {
    const row = raw_row_to_admin_with_plan(
      raw({ plan_id: "pl2", plan_name: "Free", plan_source: "grant", auto_renew: null, plan_price_cents: 0, plan_status: "courtesy" }),
    );
    expect(row.plan?.auto_renew).toBeNull();
    expect(row.plan_status).toBe("courtesy");
  });
});

describe("DEALERSHIP_PLAN_SUMMARY_SQL", () => {
  it("cubre los seis estados y prioriza suscripción vigente sobre grant", () => {
    for (const status of ["'courtesy'", "'trial'", "'expiring'", "'active'", "'expired'"]) {
      expect(DEALERSHIP_PLAN_SUMMARY_SQL).toContain(status);
    }
    expect(DEALERSHIP_PLAN_SUMMARY_SQL).toContain("ORDER BY c.dealership_id, c.is_live DESC, c.is_subscription DESC");
    expect(DEALERSHIP_PLAN_SUMMARY_SQL).toContain("INTERVAL '7 days'");
  });
});
