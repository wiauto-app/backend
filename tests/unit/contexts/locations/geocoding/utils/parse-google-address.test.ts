import { describe, expect, it } from "vitest";

import { parseGoogleAddress } from "@/src/contexts/locations/geocoding/utils/parse-google-address";
import type {
  GoogleAddressComponent,
  GoogleGeocodeResult,
} from "@/src/contexts/vehicles/services/google-reverse-geocoding.service";

/*
 * Fixtures SINTÉTICOS construidos a partir de la documentación pública de
 * Google Geocoding (tipos de `address_components` y de `results`).
 * PENDIENTE: sustituirlos por respuestas reales (fase 0 del plan: Madrid,
 * Barcelona, Valencia, Bilbao, un pueblo, un polígono, Canarias, Ceuta) en
 * cuanto haya acceso a la clave. La asignación distrito/barrio no está
 * validada con datos reales.
 */

const c = (long_name: string, ...types: string[]): GoogleAddressComponent => ({
  long_name,
  short_name: long_name,
  types,
});

const result = (
  types: string[],
  ...address_components: GoogleAddressComponent[]
): GoogleGeocodeResult => ({ types, address_components, formatted_address: "NO USAR" });

const madrid_area = [
  c("Madrid", "locality", "political"),
  c("Madrid", "administrative_area_level_2", "political"),
  c("Comunidad de Madrid", "administrative_area_level_1", "political"),
  c("España", "country", "political"),
];

describe("parseGoogleAddress", () => {
  it("toma calle, número, CP, distrito y barrio del primer resultado con route", () => {
    const parsed = parseGoogleAddress([
      result(["plus_code"], c("8CGR+XX", "plus_code")),
      result(
        ["street_address"],
        c("100", "street_number"),
        c("Calle de Alcalá", "route"),
        c("Goya", "neighborhood", "political"),
        c("Salamanca", "political", "sublocality", "sublocality_level_1"),
        ...madrid_area,
        c("28009", "postal_code"),
      ),
    ]);

    expect(parsed).toEqual({
      route: "Calle de Alcalá",
      street_number: "100",
      postal_code: "28009",
      neighborhood: "Goya",
      district: "Salamanca",
      municipality: "Madrid",
      province: "Madrid",
    });
  });

  it("descarta resultados plus_code aunque vengan primero", () => {
    const parsed = parseGoogleAddress([
      result(["plus_code"], c("8CGR+XX Madrid", "plus_code"), c("Madrid", "locality")),
    ]);
    expect(parsed.municipality).toBeNull();
    expect(parsed.route).toBeNull();
  });

  it("completa CP, distrito y barrio con el primer resultado posterior que los tenga", () => {
    const parsed = parseGoogleAddress([
      result(["premise"], c("Polígono Sin Calle", "premise"), c("28001", "postal_code")),
      result(
        ["route"],
        c("Calle de Alcalá", "route"),
        ...madrid_area,
      ),
      result(
        ["neighborhood", "political"],
        c("Goya", "neighborhood", "political"),
        c("Salamanca", "political", "sublocality", "sublocality_level_1"),
        c("28009", "postal_code"),
      ),
    ]);

    expect(parsed.route).toBe("Calle de Alcalá");
    expect(parsed.street_number).toBeNull();
    // El CP del resultado anterior al de `route` no cuenta: sale del posterior.
    expect(parsed.postal_code).toBe("28009");
    expect(parsed.neighborhood).toBe("Goya");
    expect(parsed.district).toBe("Salamanca");
  });

  it("calle y número salen del mismo resultado (no mezcla números de otros)", () => {
    const parsed = parseGoogleAddress([
      result(["premise"], c("7", "street_number"), c("Madrid", "locality")),
      result(["route"], c("Calle Mayor", "route"), c("Madrid", "locality")),
    ]);
    expect(parsed.route).toBe("Calle Mayor");
    expect(parsed.street_number).toBeNull();
  });

  it("barrio cae a sublocality_level_2 y nunca se copia como distrito", () => {
    const parsed = parseGoogleAddress([
      result(
        ["route"],
        c("Carrer de Mallorca", "route"),
        c("la Dreta de l'Eixample", "political", "sublocality", "sublocality_level_2"),
        c("Barcelona", "locality", "political"),
        c("Barcelona", "administrative_area_level_2", "political"),
      ),
    ]);
    expect(parsed.neighborhood).toBe("la Dreta de l'Eixample");
    expect(parsed.district).toBeNull();
  });

  it("distrito cae a sublocality genérico y no se copia como barrio", () => {
    const parsed = parseGoogleAddress([
      result(
        ["route"],
        c("Calle Real", "route"),
        c("Centro", "political", "sublocality"),
        c("Getafe", "locality", "political"),
      ),
    ]);
    expect(parsed.district).toBe("Centro");
    expect(parsed.neighborhood).toBeNull();
  });

  it("municipio cae a administrative_area_level_3 y provincia a administrative_area_level_2", () => {
    const parsed = parseGoogleAddress([
      result(
        ["route"],
        c("Camino Viejo", "route"),
        c("Villanueva", "administrative_area_level_3", "political"),
        c("Toledo", "administrative_area_level_2", "political"),
      ),
    ]);
    expect(parsed.municipality).toBe("Villanueva");
    expect(parsed.province).toBe("Toledo");
  });

  it("sin ningún route usa el primer resultado útil para la zona", () => {
    const parsed = parseGoogleAddress([
      result(
        ["postal_code"],
        c("35001", "postal_code"),
        c("Las Palmas de Gran Canaria", "locality", "political"),
        c("Las Palmas", "administrative_area_level_2", "political"),
      ),
    ]);
    expect(parsed).toEqual({
      route: null,
      street_number: null,
      postal_code: "35001",
      neighborhood: null,
      district: null,
      municipality: "Las Palmas de Gran Canaria",
      province: "Las Palmas",
    });
  });

  it("sin resultados devuelve todo null", () => {
    expect(parseGoogleAddress(null)).toEqual({
      route: null,
      street_number: null,
      postal_code: null,
      neighborhood: null,
      district: null,
      municipality: null,
      province: null,
    });
    expect(parseGoogleAddress([]).route).toBeNull();
  });
});
