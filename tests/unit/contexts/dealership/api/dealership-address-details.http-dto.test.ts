import "reflect-metadata";

import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { describe, expect, it } from "vitest";

import { CreateDealershipHttpDto } from "@/src/contexts/dealership/api/v1/create-dealership/create-dealership.http-dto";
import { CreateMyDealershipHttpDto } from "@/src/contexts/dealership/api/v1/create-my-dealership/create-my-dealership.http-dto";
import { DealershipAddressDetailsHttpDto } from "@/src/contexts/dealership/api/v1/dealership-address/dealership-address-details.http-dto";
import { UpdateDealershipHttpDto } from "@/src/contexts/dealership/api/v1/update-dealership/update-dealership.http-dto";

/** Mismas opciones que el ValidationPipe global de `main.ts`. */
const transform = <T>(cls: new () => T, body: Record<string, unknown>): T =>
  plainToInstance(cls, body, { enableImplicitConversion: true });

const validateLikePipe = (object: object) =>
  validate(object, { whitelist: true, forbidUnknownValues: true });

const base_create = {
  name: "Motor Sur",
  email: "info@motorsur.es",
  phone_code: "+34",
  phone: "600111222",
  address: "Calle Mayor 1",
  lat: 40.1,
  lng: -3.1,
};

describe("address_details en los http-dto de concesionario", () => {
  it("es opcional en create-my, create y update", async () => {
    expect(await validateLikePipe(transform(CreateMyDealershipHttpDto, base_create))).toHaveLength(0);
    expect(await validateLikePipe(transform(UpdateDealershipHttpDto, { phone: "600" }))).toHaveLength(0);
  });

  it("null sobrevive a enableImplicitConversion (propiedad y claves internas)", async () => {
    const update = transform(UpdateDealershipHttpDto, { address_details: null });
    expect(update.address_details).toBeNull();
    expect(await validateLikePipe(update)).toHaveLength(0);

    const my = transform(CreateMyDealershipHttpDto, {
      ...base_create,
      address_details: { route: null, municipality: "Madrid" },
    });
    expect(my.address_details).toBeInstanceOf(DealershipAddressDetailsHttpDto);
    expect(my.address_details?.route).toBeNull();
    expect(my.address_details?.municipality).toBe("Madrid");
    expect(await validateLikePipe(my)).toHaveLength(0);
  });

  it("recorta y convierte vacío en null", async () => {
    const update = transform(UpdateDealershipHttpDto, {
      address_details: { route: "  Calle de Alcalá  ", street_number: "   ", postal_code: "" },
    });
    expect(update.address_details).toMatchObject({
      route: "Calle de Alcalá",
      street_number: null,
      postal_code: null,
    });
    expect(await validateLikePipe(update)).toHaveLength(0);
  });

  it("PartialType/OmitType heredan la validación anidada (longitudes y tipos)", async () => {
    for (const cls of [UpdateDealershipHttpDto, CreateMyDealershipHttpDto, CreateDealershipHttpDto]) {
      const dto = transform(cls as new () => object, {
        ...base_create,
        members: [],
        address_details: {
          route: "x".repeat(201),
          street_number: "1".repeat(21),
          postal_code: "12345678901",
          province: 42,
        },
      });
      const errors = await validateLikePipe(dto);
      const nested = errors.find((error) => error.property === "address_details");
      expect(nested?.children?.map((child) => child.property).sort()).toEqual([
        "postal_code",
        "province",
        "route",
        "street_number",
      ]);
    }
  });

  it("acepta los máximos exactos del contrato", async () => {
    const dto = transform(UpdateDealershipHttpDto, {
      address_details: {
        route: "x".repeat(200),
        street_number: "1".repeat(20),
        address_extra: "x".repeat(120),
        postal_code: "1".repeat(10),
        neighborhood: "x".repeat(120),
        district: "x".repeat(120),
        municipality: "x".repeat(120),
        province: "x".repeat(120),
      },
    });
    expect(await validateLikePipe(dto)).toHaveLength(0);
  });

  it("whitelist elimina claves desconocidas dentro de address_details", async () => {
    const dto = transform(UpdateDealershipHttpDto, {
      address_details: { route: "Calle A", place_id: "abc" },
    });
    await validateLikePipe(dto);
    expect(dto.address_details).not.toHaveProperty("place_id");
  });
});
