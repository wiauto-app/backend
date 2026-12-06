import { describe, expect, it } from "vitest";

import {
  FEATURED_ROTATION_WINDOW_MS,
  get_featured_rotation_bucket,
  resolve_featured_listing_alias,
} from "@/src/contexts/vehicles/utils/featured-listing.utils";

describe("resolve_featured_listing_alias", () => {
  it("copia el alias al canónico y lo elimina", () => {
    const params: { is_seller_featured?: boolean; is_featured?: boolean } = {
      is_featured: false,
    };

    const result = resolve_featured_listing_alias(params);

    expect(result).toBe(params);
    expect(result.is_seller_featured).toBe(false);
    expect("is_featured" in result).toBe(false);
  });

  it("el canónico tiene precedencia sobre el alias", () => {
    const result = resolve_featured_listing_alias({
      is_seller_featured: true,
      is_featured: false,
    });

    expect(result.is_seller_featured).toBe(true);
    expect("is_featured" in result).toBe(false);
  });

  it("sin alias no toca el canónico", () => {
    expect(resolve_featured_listing_alias({ is_seller_featured: false })).toEqual({
      is_seller_featured: false,
    });
    expect(resolve_featured_listing_alias({})).toEqual({});
  });
});

describe("get_featured_rotation_bucket", () => {
  it("es estable dentro de la misma hora y cambia al cruzarla", () => {
    const start = new Date("2026-12-05T10:00:00.000Z");
    const same_hour = new Date("2026-12-05T10:59:59.999Z");
    const next_hour = new Date("2026-12-05T11:00:00.000Z");

    expect(FEATURED_ROTATION_WINDOW_MS).toBe(3_600_000);
    expect(get_featured_rotation_bucket(start)).toBe(get_featured_rotation_bucket(same_hour));
    expect(get_featured_rotation_bucket(next_hour)).toBe(get_featured_rotation_bucket(start) + 1);
    expect(Number.isInteger(get_featured_rotation_bucket(start))).toBe(true);
  });
});
