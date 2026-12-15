import { describe, expect, it, vi } from "vitest";

vi.mock(
  "@/src/contexts/vehicles/repositories/typeorm.vehicle-repository",
  () => ({
    TypeOrmVehicleRepository: class TypeOrmVehicleRepository {
      readonly mocked = true;
    },
  }),
);

import { DealershipService } from "@/src/contexts/dealership/services/dealership.service";
import { Dealership, type PrimitiveDealership } from "@/src/contexts/dealership/types/dealership";
import type { DealershipAddressDetails } from "@/src/contexts/dealership/types/dealership-address-details";

const stored_details: DealershipAddressDetails = {
  route: "Calle de Alcalá",
  street_number: "100",
  address_extra: "Local 2",
  postal_code: "28009",
  neighborhood: "Goya",
  district: "Salamanca",
  municipality: "Madrid",
  province: "Madrid",
};

const stored = (overrides: Partial<PrimitiveDealership> = {}): PrimitiveDealership => ({
  id: "d-1",
  name: "Motor Sur",
  slug: "motor-sur",
  description: "",
  email: "info@motorsur.es",
  phone_code: "+34",
  phone: "600111222",
  address: "Calle de Alcalá 100, Local 2, 28009 Madrid",
  address_details: { ...stored_details },
  // La base devuelve decimales como texto: el repo ya los pasa a número.
  lat: 40.423_456_78,
  lng: -3.671_234_56,
  is_featured: false,
  show_phone: true,
  rating: null,
  max_listings: 3,
  max_photos: 6,
  allow_videos: false,
  created_at: new Date("2024-01-01"),
  updated_at: new Date("2024-01-01"),
  ...overrides,
});

const createService = (current: PrimitiveDealership = stored()) => {
  const dealership_repository = {
    findOne: vi.fn().mockResolvedValue(Dealership.fromPrimitives(current)),
    findOneBySlug: vi.fn().mockResolvedValue(null),
    update: vi.fn().mockResolvedValue(),
    save: vi.fn().mockResolvedValue(),
  };
  const member_repository = {
    findAllByDealershipId: vi.fn().mockResolvedValue([]),
  };
  const address_lookup_service = {
    resolveAdministrativeArea: vi
      .fn()
      .mockResolvedValue({ municipality: "Getafe", province: "Madrid" }),
  };
  const service = new DealershipService(
    dealership_repository as never,
    member_repository as never,
    { sync: vi.fn().mockResolvedValue() } as never,
    {} as never,
    {} as never,
    {} as never,
    { invalidateByProfileId: vi.fn() } as never,
    {} as never,
    address_lookup_service as never,
  );
  const savedUpdate = (): PrimitiveDealership =>
    (dealership_repository.update.mock.calls[0][0] as Dealership).toPrimitives();
  const savedCreate = (): PrimitiveDealership =>
    (dealership_repository.save.mock.calls[0][0] as Dealership).toPrimitives();
  return { service, dealership_repository, address_lookup_service, savedUpdate, savedCreate };
};

describe("DealershipService.update: reglas de guardado de la dirección", () => {
  it("regla 1: con address_details guarda y recompone address si hay route", async () => {
    const { service, savedUpdate, address_lookup_service } = createService();

    const view = await service.update({
      id: "d-1",
      address: "lo que mande el cliente",
      address_details: {
        route: " Calle Mayor ",
        street_number: "5",
        address_extra: "",
        postal_code: "28013",
        neighborhood: "Sol",
        district: "Centro",
        municipality: "Madrid",
        province: "Madrid",
      },
    });

    const saved = savedUpdate();
    expect(saved.address).toBe("Calle Mayor 5, 28013 Madrid");
    expect(saved.address_details).toEqual({
      route: "Calle Mayor",
      street_number: "5",
      address_extra: null,
      postal_code: "28013",
      neighborhood: "Sol",
      district: "Centro",
      municipality: "Madrid",
      province: "Madrid",
    });
    expect(view.address_details?.formatted_lines).toEqual([
      "Calle Mayor 5",
      "Sol, Centro",
      "28013 Madrid",
    ]);
    expect(address_lookup_service.resolveAdministrativeArea).not.toHaveBeenCalled();
  });

  it("regla 1 sin route: conserva el address enviado (recortado)", async () => {
    const { service, savedUpdate } = createService(
      stored({
        address: "Madrid",
        address_details: { ...stored_details, route: null, street_number: null, address_extra: null },
      }),
    );

    await service.update({
      id: "d-1",
      address: "  Polígono Las Mercedes, nave 3  ",
      address_details: { municipality: "Madrid", province: "Madrid", postal_code: "28022" },
    });

    const saved = savedUpdate();
    expect(saved.address).toBe("Polígono Las Mercedes, nave 3");
    expect(saved.address_details?.postal_code).toBe("28022");
    expect(saved.address_details?.route).toBeNull();
  });

  it("regla 1 sin route y address vacío: mantiene el address guardado", async () => {
    const { service, savedUpdate } = createService(stored({ address: "Madrid" }));

    await service.update({
      id: "d-1",
      phone: "600999888",
      address_details: { municipality: "Madrid", province: "Madrid" },
    });
    expect(savedUpdate().address).toBe("Madrid");

    const second = createService(stored({ address: "Madrid" }));
    await second.service.update({
      id: "d-1",
      address: "   ",
      address_details: { municipality: "Madrid", province: "Madrid" },
    });
    expect(second.savedUpdate().address).toBe("Madrid");
  });

  it("regla 1: address_details con todo vacío se guarda como null", async () => {
    const { service, savedUpdate } = createService();
    const view = await service.update({
      id: "d-1",
      address_details: { route: "", municipality: null },
    });
    expect(savedUpdate().address_details).toBeNull();
    expect(view.address_details).toBeNull();
  });

  it("regla 2: sin address_details y punto distinto → provincia y municipio por PostGIS, resto null", async () => {
    const { service, savedUpdate, address_lookup_service } = createService();

    await service.update({
      id: "d-1",
      address: "Calle Nueva 1",
      lat: 40.3,
      lng: -3.73,
    });

    expect(address_lookup_service.resolveAdministrativeArea).toHaveBeenCalledWith(40.3, -3.73);
    expect(savedUpdate().address_details).toEqual({
      route: null,
      street_number: null,
      address_extra: null,
      postal_code: null,
      neighborhood: null,
      district: null,
      municipality: "Getafe",
      province: "Madrid",
    });
    expect(savedUpdate().address).toBe("Calle Nueva 1");
  });

  it("regla 3: mismo punto (6 decimales) y address distinto → anula calle, número y extra", async () => {
    const { service, savedUpdate, address_lookup_service } = createService();

    await service.update({
      id: "d-1",
      address: "Otra dirección escrita a mano",
      // Diferencia por debajo del 6.º decimal: mismo punto.
      lat: 40.423_456_780_1,
      lng: -3.671_234_559_9,
    });

    expect(address_lookup_service.resolveAdministrativeArea).not.toHaveBeenCalled();
    expect(savedUpdate().address_details).toEqual({
      ...stored_details,
      route: null,
      street_number: null,
      address_extra: null,
    });
  });

  it("regla 4: mismo punto y mismo texto (payload de app antigua) → sin cambios", async () => {
    const current = stored();
    const { service, savedUpdate, address_lookup_service } = createService(current);

    await service.update({
      id: "d-1",
      phone: "600999888",
      address: current.address,
      lat: current.lat,
      lng: current.lng,
    });

    expect(address_lookup_service.resolveAdministrativeArea).not.toHaveBeenCalled();
    expect(savedUpdate().address_details).toEqual(stored_details);
  });

  it("address_details: null equivale a no enviarlo", async () => {
    const { service, savedUpdate } = createService();
    await service.update({ id: "d-1", phone: "1", address_details: null });
    expect(savedUpdate().address_details).toEqual(stored_details);
  });
});

describe("DealershipService.create: dirección", () => {
  const base = {
    name: "Motor Sur",
    email: "info@motorsur.es",
    phone_code: "+34",
    phone: "600111222",
    address: "Calle Mayor 5",
    members: [],
  };

  it("sin address_details y con punto → PostGIS", async () => {
    const { service, savedCreate } = createService();
    const view = await service.create({ ...base, lat: 40.3, lng: -3.73 });
    expect(savedCreate().address_details).toMatchObject({
      municipality: "Getafe",
      province: "Madrid",
      route: null,
    });
    expect(view.address_details?.formatted_lines).toEqual(["Calle Mayor 5", "Getafe (Madrid)"]);
  });

  it("sin address_details ni punto → todo null sin consultar PostGIS", async () => {
    const { service, savedCreate, address_lookup_service } = createService();
    const view = await service.create(base);
    expect(address_lookup_service.resolveAdministrativeArea).not.toHaveBeenCalled();
    expect(savedCreate().address_details).toBeNull();
    expect(view.address_details).toBeNull();
  });

  it("con address_details y route → recompone address", async () => {
    const { service, savedCreate } = createService();
    await service.create({
      ...base,
      lat: 40.3,
      lng: -3.73,
      address_details: { route: "Calle Mayor", street_number: "5", postal_code: "28013", municipality: "Madrid" },
    });
    expect(savedCreate().address).toBe("Calle Mayor 5, 28013 Madrid");
  });

  it("con address_details sin route → conserva el address enviado", async () => {
    const { service, savedCreate } = createService();
    await service.create({
      ...base,
      address: " Polígono Sur, nave 3 ",
      lat: 40.3,
      lng: -3.73,
      address_details: { postal_code: "28906", municipality: "Getafe", province: "Madrid" },
    });
    expect(savedCreate().address).toBe("Polígono Sur, nave 3");
  });
});
