import { describe, expect, it, vi } from "vitest";

import {
  PUBLIC_LISTING_ORDER_BY_VALUES,
  apply_featured_listing_order,
  apply_public_listing_order,
  resolve_public_listing_order_by,
} from "@/src/contexts/vehicles/validators/vehicle-listing-order.utils";
import { get_featured_rotation_bucket } from "@/src/contexts/vehicles/utils/featured-listing.utils";

const createQueryBuilder = () => {
  const qb = {
    addSelect: vi.fn(),
    orderBy: vi.fn(),
    addOrderBy: vi.fn(),
    setParameter: vi.fn(),
  };
  qb.addSelect.mockReturnValue(qb);
  qb.orderBy.mockReturnValue(qb);
  qb.addOrderBy.mockReturnValue(qb);
  qb.setParameter.mockReturnValue(qb);
  return qb;
};

describe("orden featured del listado público", () => {
  it("acepta 'featured' como order_by", () => {
    expect(PUBLIC_LISTING_ORDER_BY_VALUES).toContain("featured");
    expect(resolve_public_listing_order_by("featured")).toBe("featured");
  });

  it("ordena por boost DESC NULLS LAST y rotación md5 por bucket", () => {
    const qb = createQueryBuilder();

    apply_featured_listing_order(qb as never, 493_000);

    expect(qb.addSelect).toHaveBeenCalledWith(
      "md5(vehicle.id::text || :featured_rotation_bucket)",
      "vehicle_featured_rotation_key",
    );
    expect(qb.orderBy).toHaveBeenCalledWith(
      "vehicle.featured_boost_weight",
      "DESC",
      "NULLS LAST",
    );
    expect(qb.addOrderBy).toHaveBeenCalledWith("vehicle_featured_rotation_key", "ASC");
    expect(qb.setParameter).toHaveBeenCalledWith("featured_rotation_bucket", "493000");
  });

  it("apply_public_listing_order usa el bucket recibido e ignora la dirección", () => {
    const qb = createQueryBuilder();

    apply_public_listing_order(qb as never, "featured", "ASC", new Date(), 42);

    expect(qb.orderBy).toHaveBeenCalledWith(
      "vehicle.featured_boost_weight",
      "DESC",
      "NULLS LAST",
    );
    expect(qb.setParameter).toHaveBeenCalledWith("featured_rotation_bucket", "42");
  });

  it("sin bucket explícito lo deriva de featured_sort_now", () => {
    const qb = createQueryBuilder();
    const now = new Date("2026-12-05T10:30:00.000Z");

    apply_public_listing_order(qb as never, "featured", undefined, now);

    expect(qb.setParameter).toHaveBeenCalledWith(
      "featured_rotation_bucket",
      String(get_featured_rotation_bucket(now)),
    );
  });

  it("sin order_by mantiene el orden por defecto featured-first + recencia", () => {
    const qb = createQueryBuilder();
    const now = new Date("2026-12-05T10:30:00.000Z");

    apply_public_listing_order(qb as never, undefined, undefined, now);

    expect(qb.orderBy).toHaveBeenCalledWith("vehicle_featured_sort_rank", "DESC");
    expect(qb.addOrderBy).toHaveBeenCalledWith("vehicle_effective_sort_at", "DESC");
    expect(qb.setParameter).toHaveBeenCalledWith("featured_sort_now", now);
    expect(qb.setParameter).not.toHaveBeenCalledWith(
      "featured_rotation_bucket",
      expect.anything(),
    );
  });
});
