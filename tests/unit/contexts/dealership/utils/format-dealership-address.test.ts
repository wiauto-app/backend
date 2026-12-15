import { describe, expect, it } from "vitest";

import {
  buildDealershipAddressLines,
  composeDealershipAddress,
  normalizeDealershipAddressDetails,
  toDealershipAddressDetailsResponse,
} from "@/src/contexts/dealership/utils/format-dealership-address";

const full = {
  route: "Calle de Alcalá",
  street_number: "100",
  address_extra: "Local 2",
  postal_code: "28009",
  neighborhood: "Goya",
  district: "Salamanca",
  municipality: "Madrid",
  province: "Madrid",
};

describe("composeDealershipAddress", () => {
  it("compone la línea completa", () => {
    expect(composeDealershipAddress(full)).toBe(
      "Calle de Alcalá 100, Local 2, 28009 Madrid",
    );
  });

  it("omite vacíos y separadores sobrantes", () => {
    expect(
      composeDealershipAddress({ route: "Calle Mayor", postal_code: "28013", municipality: "Madrid" }),
    ).toBe("Calle Mayor, 28013 Madrid");
    expect(composeDealershipAddress({ municipality: "Madrid" })).toBe("Madrid");
    expect(composeDealershipAddress({ address_extra: "  " })).toBe("");
  });
});

describe("buildDealershipAddressLines", () => {
  it("tres líneas; la provincia no se repite si coincide con la ciudad", () => {
    expect(buildDealershipAddressLines(full, "ignorado")).toEqual([
      "Calle de Alcalá 100, Local 2",
      "Goya, Salamanca",
      "28009 Madrid",
    ]);
  });

  it("añade la provincia si difiere (sin acentos ni mayúsculas)", () => {
    expect(
      buildDealershipAddressLines(
        { ...full, municipality: "Getafe", province: "Madrid" },
        "",
      )[2],
    ).toBe("28009 Getafe (Madrid)");
    expect(
      buildDealershipAddressLines(
        { postal_code: "05001", municipality: "Avila", province: "Ávila" },
        "",
      ),
    ).toEqual(["05001 Avila"]);
  });

  it("sin route usa el texto address como primera línea", () => {
    expect(
      buildDealershipAddressLines(
        { municipality: "Madrid", province: "Madrid" },
        "Polígono Las Mercedes, nave 3",
      ),
    ).toEqual(["Polígono Las Mercedes, nave 3", "Madrid"]);
  });

  it("barrio y distrito iguales se muestran una vez; omite la línea si faltan ambos", () => {
    expect(
      buildDealershipAddressLines(
        { route: "Calle A", neighborhood: "Centro", district: "centro" },
        "",
      ),
    ).toEqual(["Calle A", "Centro"]);
    expect(
      buildDealershipAddressLines({ route: "Calle A", postal_code: "28001" }, ""),
    ).toEqual(["Calle A", "28001"]);
  });

  it("solo provincia: sin paréntesis", () => {
    expect(buildDealershipAddressLines({ province: "Madrid" }, "")).toEqual(["Madrid"]);
  });
});

describe("toDealershipAddressDetailsResponse", () => {
  it("todo null (embedded hidratado vacío) → null", () => {
    expect(
      toDealershipAddressDetailsResponse(normalizeDealershipAddressDetails({}), "x"),
    ).toBeNull();
    expect(toDealershipAddressDetailsResponse(undefined, "x")).toBeNull();
  });

  it("devuelve las 8 claves y formatted_lines", () => {
    const response = toDealershipAddressDetailsResponse({ municipality: " Madrid " }, "Calle X");
    expect(response).toEqual({
      route: null,
      street_number: null,
      address_extra: null,
      postal_code: null,
      neighborhood: null,
      district: null,
      municipality: "Madrid",
      province: null,
      formatted_lines: ["Calle X", "Madrid"],
    });
  });
});
