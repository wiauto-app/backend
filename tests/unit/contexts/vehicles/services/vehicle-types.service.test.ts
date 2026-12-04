import { describe, expect, it, vi } from "vitest";

import { VehicleTypeNotFoundException } from "@/src/contexts/vehicles/exceptions/vehicle-type-not-found.exception";
import { VehicleTypesService } from "@/src/contexts/vehicles/services/vehicle-types.service";

const buildRepository = (
  overrides: Partial<{
    find: ReturnType<typeof vi.fn>;
    max: number | null;
  }> = {},
) => {
  const tx_update = vi.fn().mockResolvedValue({});
  const repository = {
    find: overrides.find ?? vi.fn(),
    create: vi.fn((row: Record<string, unknown>) => row),
    save: vi.fn((row: Record<string, unknown>) =>
      Promise.resolve({ ...row, created_at: new Date(), updated_at: new Date() }),
    ),
    createQueryBuilder: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      getRawOne: vi.fn().mockResolvedValue({ max: overrides.max ?? null }),
    })),
    manager: {
      transaction: vi.fn(
        async (
          callback: (manager: {
            getRepository: () => { update: typeof tx_update };
          }) => Promise<void>,
        ) => callback({ getRepository: () => ({ update: tx_update }) }),
      ),
    },
  };
  return { repository, tx_update };
};

const buildService = (repository: unknown) =>
  new VehicleTypesService(repository as never, { execute: vi.fn() } as never);

describe("VehicleTypesService", () => {
  it("reorder asigna order = posición de cada id", async () => {
    const { repository, tx_update } = buildRepository({
      find: vi.fn().mockResolvedValue([{ id: "a" }, { id: "b" }, { id: "c" }]),
    });

    await buildService(repository).reorder(["c", "a", "b"]);

    expect(tx_update).toHaveBeenCalledTimes(3);
    expect(tx_update).toHaveBeenNthCalledWith(1, { id: "c" }, { order: 0 });
    expect(tx_update).toHaveBeenNthCalledWith(2, { id: "a" }, { order: 1 });
    expect(tx_update).toHaveBeenNthCalledWith(3, { id: "b" }, { order: 2 });
  });

  it("reorder falla si algún id no existe y no actualiza nada", async () => {
    const { repository, tx_update } = buildRepository({
      find: vi.fn().mockResolvedValue([{ id: "a" }]),
    });

    await expect(
      buildService(repository).reorder(["a", "missing"]),
    ).rejects.toBeInstanceOf(VehicleTypeNotFoundException);
    expect(tx_update).not.toHaveBeenCalled();
  });

  it("create pone el nuevo tipo al final", async () => {
    const { repository } = buildRepository({ max: 4 });

    const { vehicleType } = await buildService(repository).create({
      name: "Furgoneta",
    });

    expect(vehicleType.order).toBe(5);
  });

  it("create usa order 0 si la tabla está vacía", async () => {
    const { repository } = buildRepository({ max: null });

    const { vehicleType } = await buildService(repository).create({
      name: "Coche",
    });

    expect(vehicleType.order).toBe(0);
  });
});
