import { describe, expect, it, vi } from "vitest";

import {
  address_details_to_embedded,
  embedded_to_address_details,
  entity_to_primitives,
  raw_row_to_admin_list,
  TypeOrmDealershipRepository,
} from "@/src/contexts/dealership/repositories/typeorm.dealership-repository";
import { Dealership } from "@/src/contexts/dealership/types/dealership";
import { DealershipAddressEmbedded } from "@/src/contexts/dealership/entities/dealership-address.embedded";
import type { DealershipEntity } from "@/src/contexts/dealership/entities/dealership.entity";

/** Así hidrata TypeORM 0.3 el embedded cuando las 8 columnas son null. */
const hydrated_empty_embedded = (): DealershipAddressEmbedded =>
  Object.assign(new DealershipAddressEmbedded(), {
    route: null,
    street_number: null,
    address_extra: null,
    postal_code: null,
    neighborhood: null,
    district: null,
    municipality: null,
    province: null,
  });

const entity = (overrides: Partial<DealershipEntity> = {}): DealershipEntity =>
  ({
    id: "d1",
    name: "Motor",
    slug: "motor",
    description: "",
    email: "info@motor.es",
    phone_code: "+34",
    phone: "600",
    address: "Calle Mayor 1",
    address_details: hydrated_empty_embedded(),
    lat: "40.41680000" as unknown as number,
    lng: "-3.70380000" as unknown as number,
    is_featured: false,
    show_phone: true,
    rating: null,
    max_listings: 3,
    max_photos: 6,
    allow_videos: false,
    created_at: new Date("2024-01-01"),
    updated_at: new Date("2024-01-01"),
    ...overrides,
  }) as DealershipEntity;

describe("embedded de dirección", () => {
  it("embedded hidratado con todo null → address_details null", () => {
    expect(embedded_to_address_details(hydrated_empty_embedded())).toBeNull();
    expect(embedded_to_address_details(null)).toBeNull();
    expect(entity_to_primitives(entity()).address_details).toBeNull();
  });

  it("embedded con datos → 8 claves", () => {
    const primitives = entity_to_primitives(
      entity({
        address_details: Object.assign(hydrated_empty_embedded(), {
          municipality: "Madrid",
          province: "Madrid",
        }),
      }),
    );
    expect(primitives.address_details).toEqual({
      route: null,
      street_number: null,
      address_extra: null,
      postal_code: null,
      neighborhood: null,
      district: null,
      municipality: "Madrid",
      province: "Madrid",
    });
  });

  it("al guardar siempre envía las 8 claves (null explícito para vaciar con preload)", () => {
    const embedded = address_details_to_embedded(null);
    expect(embedded).toBeInstanceOf(DealershipAddressEmbedded);
    expect(Object.keys(embedded).sort()).toEqual([
      "address_extra",
      "district",
      "municipality",
      "neighborhood",
      "postal_code",
      "province",
      "route",
      "street_number",
    ]);
    expect(Object.values(embedded).every((value) => value === null)).toBe(true);
  });
});

const raw = (overrides: Record<string, unknown> = {}) => ({
    d_id: "d1",
    d_name: "Motor",
    d_address: "Calle Mayor 1",
    d_lat: null,
    d_lng: null,
    d_route: null,
    d_street_number: null,
    d_address_extra: null,
    d_postal_code: null,
    d_neighborhood: null,
    d_district: null,
    d_municipality: null,
    d_province: null,
    ...overrides,
  });

describe("raw_row_to_admin_list", () => {
  it("columnas d_* todas null → address_details null", () => {
    expect(raw_row_to_admin_list(raw()).address_details).toBeNull();
  });

  it("columnas d_* con datos → address_details con formatted_lines", () => {
    const row = raw_row_to_admin_list(
      raw({ d_postal_code: "28013", d_municipality: "Madrid", d_province: "Madrid" }),
    );
    expect(row.address_details).toMatchObject({
      postal_code: "28013",
      municipality: "Madrid",
      formatted_lines: ["Calle Mayor 1", "28013 Madrid"],
    });
  });
});

describe("TypeOrmDealershipRepository.update", () => {
  it("pasa address_details completo a preload", async () => {
    const orm = {
      preload: vi.fn((value: unknown) => Promise.resolve(value)),
      save: vi.fn().mockResolvedValue({}),
    };
    const repository = new TypeOrmDealershipRepository(orm as never);
    const primitives = entity_to_primitives(entity());

    await repository.update(Dealership.fromPrimitives(primitives));

    const preload_arg = orm.preload.mock.calls[0][0] as { address_details: object };
    expect(preload_arg.address_details).toEqual({
      route: null,
      street_number: null,
      address_extra: null,
      postal_code: null,
      neighborhood: null,
      district: null,
      municipality: null,
      province: null,
    });
  });
});
