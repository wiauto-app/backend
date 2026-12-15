import "reflect-metadata";

import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/src/common/envs", () => ({
  envs: { GOOGLE_MAPS_API_KEY: "test-key" },
}));

import { ReverseGeocodeController } from "@/src/contexts/locations/geocoding/api/v1/reverse-geocode/reverse-geocode.controller";
import { ReverseGeocodeHttpDto } from "@/src/contexts/locations/geocoding/api/v1/reverse-geocode/reverse-geocode.http-dto";
import { AddressLookupService } from "@/src/contexts/locations/geocoding/services/address-lookup.service";

// Fixture sintético (doc de Google); pendiente de validar con respuestas reales.
const google_results = [
  {
    types: ["street_address"],
    address_components: [
      { long_name: "100", short_name: "100", types: ["street_number"] },
      { long_name: "Calle de Alcalá", short_name: "Calle de Alcalá", types: ["route"] },
      { long_name: "Goya", short_name: "Goya", types: ["neighborhood", "political"] },
      {
        long_name: "Salamanca",
        short_name: "Salamanca",
        types: ["political", "sublocality", "sublocality_level_1"],
      },
      { long_name: "Madrid (Google)", short_name: "Madrid", types: ["locality", "political"] },
      {
        long_name: "Madrid (Google)",
        short_name: "M",
        types: ["administrative_area_level_2", "political"],
      },
      { long_name: "28009", short_name: "28009", types: ["postal_code"] },
    ],
  },
];

const buildService = (google: () => Promise<unknown>, postgis: () => Promise<unknown>) => {
  const google_service = { fetchResults: vi.fn(google) };
  const postgis_resolver = { resolve: vi.fn(postgis) };
  const service = new AddressLookupService(google_service as never, postgis_resolver as never);
  return { service, google_service, postgis_resolver };
};

describe("AddressLookupService.reverseGeocode", () => {
  it("combina Google y PostGIS; PostGIS prioriza municipio y provincia", async () => {
    const { service, google_service, postgis_resolver } = buildService(
      () => Promise.resolve(google_results),
      () => Promise.resolve(({ municipality: "Madrid", province: "Madrid" })),
    );

    const result = await service.reverseGeocode(40.42, -3.67);

    expect(google_service.fetchResults).toHaveBeenCalledWith(40.42, -3.67, { region: "es" });
    expect(postgis_resolver.resolve).toHaveBeenCalledWith(-3.67, 40.42);
    expect(result).toEqual({
      address: "Calle de Alcalá 100, 28009 Madrid",
      address_details: {
        route: "Calle de Alcalá",
        street_number: "100",
        address_extra: null,
        postal_code: "28009",
        neighborhood: "Goya",
        district: "Salamanca",
        municipality: "Madrid",
        province: "Madrid",
        formatted_lines: ["Calle de Alcalá 100", "Goya, Salamanca", "28009 Madrid"],
      },
    });
  });

  it("Google caído: no lanza y devuelve lo de PostGIS con el resto a null", async () => {
    const { service } = buildService(
      () => Promise.reject(new Error("timeout")),
      () => Promise.resolve(({ municipality: "Bilbao", province: "Bizkaia" })),
    );

    const result = await service.reverseGeocode(43.26, -2.93);

    expect(result.address).toBe("Bilbao");
    expect(result.address_details).toMatchObject({
      route: null,
      street_number: null,
      postal_code: null,
      neighborhood: null,
      district: null,
      municipality: "Bilbao",
      province: "Bizkaia",
      formatted_lines: ["Bilbao", "Bilbao (Bizkaia)"],
    });
  });

  it("PostGIS caído: usa municipio y provincia de Google", async () => {
    const { service } = buildService(
      () => Promise.resolve(google_results),
      () => Promise.reject(new Error("db down")),
    );
    const result = await service.reverseGeocode(40.42, -3.67);
    expect(result.address_details.municipality).toBe("Madrid (Google)");
    expect(result.address_details.province).toBe("Madrid (Google)");
  });

  it("ambos caídos: todo null", async () => {
    const { service } = buildService(
      () => Promise.resolve(null),
      () => Promise.reject(new Error("db down")),
    );
    const result = await service.reverseGeocode(0, 0);
    expect(result.address).toBe("");
    expect(result.address_details.formatted_lines).toEqual([]);
    expect(result.address_details.municipality).toBeNull();
  });
});

describe("AddressLookupService.resolveAdministrativeArea", () => {
  it("devuelve null en ambos campos si PostGIS falla", async () => {
    const { service } = buildService(
      () => Promise.resolve(null),
      () => Promise.reject(new Error("db down")),
    );
    await expect(service.resolveAdministrativeArea(1, 2)).resolves.toEqual({
      municipality: null,
      province: null,
    });
  });
});

describe("ReverseGeocodeController", () => {
  it("responde con la vista previa aunque Google falle", async () => {
    const { service } = buildService(
      () => Promise.reject(new Error("503")),
      () => Promise.resolve(({ municipality: "Valencia", province: "Valencia" })),
    );
    const controller = new ReverseGeocodeController(service);

    const result = await controller.run({ lat: 39.47, lng: -0.38 });

    expect(result.address_details.municipality).toBe("Valencia");
    expect(result.address_details.route).toBeNull();
  });

  it("valida lat/lng del body", async () => {
    const ok = plainToInstance(ReverseGeocodeHttpDto, { lat: "40.4", lng: "-3.7" }, {
      enableImplicitConversion: true,
    });
    expect(await validate(ok)).toHaveLength(0);

    const bad = plainToInstance(ReverseGeocodeHttpDto, { lat: 91, lng: -181 });
    const errors = await validate(bad);
    expect(errors.map((error) => error.property).sort()).toEqual(["lat", "lng"]);
  });
});
