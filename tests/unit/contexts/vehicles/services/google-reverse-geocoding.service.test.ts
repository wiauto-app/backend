import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/src/common/envs", () => ({
  envs: { GOOGLE_MAPS_API_KEY: "test-key" },
}));

import { GoogleReverseGeocodingService } from "@/src/contexts/vehicles/services/google-reverse-geocoding.service";

const payload = {
  status: "OK",
  results: [
    {
      address_components: [
        { long_name: "100", short_name: "100", types: ["street_number"] },
        { long_name: "Calle de Alcalá", short_name: "C. de Alcalá", types: ["route"] },
        { long_name: "Goya", short_name: "Goya", types: ["neighborhood", "political"] },
        {
          long_name: "Salamanca",
          short_name: "Salamanca",
          types: ["political", "sublocality", "sublocality_level_1"],
        },
        { long_name: "Madrid", short_name: "Madrid", types: ["locality", "political"] },
        { long_name: "Madrid", short_name: "M", types: ["administrative_area_level_2", "political"] },
        { long_name: "España", short_name: "ES", types: ["country", "political"] },
        { long_name: "28009", short_name: "28009", types: ["postal_code"] },
      ],
    },
    { address_components: [{ long_name: "Madrid", short_name: "Madrid", types: ["locality"] }] },
  ],
};

const mockFetch = (body: unknown, ok = true) => {
  const fetch_mock = vi.fn(() =>
    Promise.resolve({
      ok,
      status: ok ? 200 : 500,
      json: () => Promise.resolve(body),
    }),
  );
  vi.stubGlobal("fetch", fetch_mock);
  return fetch_mock;
};

const requestedUrl = (fetch_mock: ReturnType<typeof mockFetch>): URL =>
  new URL((fetch_mock.mock.calls[0] as unknown as [string])[0]);

describe("GoogleReverseGeocodingService", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("geocode() conserva la salida de vehículos (primer resultado, neighborhood mixto) y no envía region", async () => {
    const fetch_mock = mockFetch(payload);
    const service = new GoogleReverseGeocodingService();

    await expect(service.geocode(40.42, -3.67)).resolves.toEqual({
      route: "Calle de Alcalá",
      street_number: "100",
      neighborhood: "Salamanca",
      google_municipality: "Madrid",
      google_province: "Madrid",
      postal_code: "28009",
      country: "España",
    });

    const url = requestedUrl(fetch_mock);
    expect(url.searchParams.get("latlng")).toBe("40.42,-3.67");
    expect(url.searchParams.get("language")).toBe("es");
    expect(url.searchParams.has("region")).toBe(false);
  });

  it("geocode() devuelve null con error HTTP o sin resultados", async () => {
    mockFetch({}, false);
    await expect(new GoogleReverseGeocodingService().geocode(1, 2)).resolves.toBeNull();

    mockFetch({ status: "ZERO_RESULTS", results: [] });
    await expect(new GoogleReverseGeocodingService().geocode(1, 2)).resolves.toBeNull();
  });

  it("fetchResults() devuelve todos los results y añade region solo si se pide", async () => {
    const fetch_mock = mockFetch(payload);
    const results = await new GoogleReverseGeocodingService().fetchResults(1, 2, {
      region: "es",
    });

    expect(results).toHaveLength(2);
    expect(requestedUrl(fetch_mock).searchParams.get("region")).toBe("es");
  });
});
