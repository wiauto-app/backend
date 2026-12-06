import "reflect-metadata";

import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { describe, expect, it } from "vitest";

import { FindAllVehiclesHttpDto } from "@/src/contexts/vehicles/api/v1/find-all-vehicles/find-all-vehicles.http-dto";

// Mismas opciones que el ValidationPipe global (main.ts).
const parse = (query: Record<string, unknown>) =>
  plainToInstance(FindAllVehiclesHttpDto, query, {
    enableImplicitConversion: true,
  });

const errors_for = async (dto: FindAllVehiclesHttpDto, property: string) =>
  (await validate(dto, { whitelist: true, forbidUnknownValues: true })).filter(
    (error) => error.property === property,
  );

const BOOLEAN_FIELDS = ["is_seller_featured", "is_featured", "price_offer"] as const;

describe("FindAllVehiclesHttpDto booleanos de query", () => {
  describe.each(BOOLEAN_FIELDS)("%s", (field) => {
    it.each([
      ["true", true],
      ["1", true],
      ["false", false],
      ["0", false],
    ])("parsea '%s' → %s", async (raw, expected) => {
      const dto = parse({ [field]: raw });

      expect(dto[field]).toBe(expected);
      expect(await errors_for(dto, field)).toHaveLength(0);
    });

    it("cadena vacía → sin filtro", async () => {
      const dto = parse({ [field]: "" });

      expect(dto[field]).toBeUndefined();
      expect(await errors_for(dto, field)).toHaveLength(0);
    });

    it("ausente → sin filtro", async () => {
      const dto = parse({});

      expect(dto[field]).toBeUndefined();
      expect(await errors_for(dto, field)).toHaveLength(0);
    });

    it("valor basura → error de validación (400)", async () => {
      const dto = parse({ [field]: "yes" });

      expect(await errors_for(dto, field)).toHaveLength(1);
    });
  });
});
