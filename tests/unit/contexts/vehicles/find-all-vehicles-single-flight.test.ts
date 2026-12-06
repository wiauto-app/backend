import "reflect-metadata";
import { vi } from "vitest";

vi.mock(
  "@/src/contexts/vehicles/repositories/typeorm.vehicle-repository",
  () => ({
    TypeOrmVehicleRepository: class TypeOrmVehicleRepository {
      readonly mocked = true;
    },
  }),
);

import { FindAllVehiclesHttpDto } from "@/src/contexts/vehicles/api/v1/find-all-vehicles/find-all-vehicles.http-dto";
import { VehicleService } from "@/src/contexts/vehicles/services/vehicle.service";

const CONSTRUCTOR_ARGS = 31;
const FINANCING_SERVICE_INDEX = 26;
const CACHE_MANAGER_INDEX = 25;

const pageResult = { data: [], total: 0, page: 1, limit: 20 };

const createService = () => {
  const cacheStore = new Map<string, unknown>();
  const cacheManager = {
    get: vi.fn(async (key: string) => cacheStore.get(key)),
    set: vi.fn(async (key: string, value: unknown) => {
      cacheStore.set(key, value);
    }),
  };

  let resolveQuery: (value: typeof pageResult) => void = () => {};
  let rejectQuery: (error: Error) => void = () => {};
  const vehicleRepository = {
    findAll: vi.fn(
      () =>
        new Promise<typeof pageResult>((resolve, reject) => {
          resolveQuery = resolve;
          rejectQuery = reject;
        }),
    ),
  };

  const args: unknown[] = Array.from({ length: CONSTRUCTOR_ARGS }, () => ({}));
  args[0] = vehicleRepository;
  args[CACHE_MANAGER_INDEX] = cacheManager;
  args[FINANCING_SERVICE_INDEX] = {
    decorateWithSummary: vi.fn(async (items: unknown[]) => items),
  };
  const service = new (VehicleService as unknown as new (
    ...params: unknown[]
  ) => VehicleService)(...args);

  return {
    service,
    cacheManager,
    vehicleRepository,
    resolveQuery: (value = pageResult) => resolveQuery(value),
    rejectQuery: (error: Error) => rejectQuery(error),
  };
};

const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("VehicleService.findAll single-flight", () => {
  it("concurrent requests with the same key hit the database once", async () => {
    const { service, vehicleRepository, cacheManager, resolveQuery } =
      createService();
    const dto = new FindAllVehiclesHttpDto();

    const requests = Array.from({ length: 5 }, () =>
      service.findAll(dto, undefined, "/api/v1/vehicles?page=1"),
    );
    await flushMicrotasks();
    resolveQuery();
    const results = await Promise.all(requests);

    expect(vehicleRepository.findAll).toHaveBeenCalledTimes(1);
    expect(cacheManager.set).toHaveBeenCalledTimes(1);
    for (const result of results) {
      expect(result).toEqual(results[0]);
    }
  });

  it("different keys query the database independently", async () => {
    const { service, vehicleRepository } = createService();
    const dto = new FindAllVehiclesHttpDto();

    void service.findAll(dto, undefined, "/api/v1/vehicles?page=1");
    void service.findAll(dto, undefined, "/api/v1/vehicles?page=2");
    await flushMicrotasks();

    expect(vehicleRepository.findAll).toHaveBeenCalledTimes(2);
  });

  it("releases the key after a failure so the next request retries", async () => {
    const { service, vehicleRepository, rejectQuery, resolveQuery } =
      createService();
    const dto = new FindAllVehiclesHttpDto();
    const url = "/api/v1/vehicles?page=1";

    const failing = service.findAll(dto, undefined, url);
    await flushMicrotasks();
    rejectQuery(new Error("db down"));
    await expect(failing).rejects.toThrow("db down");

    const retry = service.findAll(dto, undefined, url);
    await flushMicrotasks();
    resolveQuery();
    await expect(retry).resolves.toEqual(pageResult);
    expect(vehicleRepository.findAll).toHaveBeenCalledTimes(2);
  });

  describe("orden featured: bucket de rotación en la cache key", () => {
    const url = "/api/v1/vehicles?is_seller_featured=true&order_by=featured";
    const featured_dto = () => {
      const dto = new FindAllVehiclesHttpDto();
      dto.order_by = "featured";
      return dto;
    };

    it("misma hora reutiliza la clave; al cruzar la hora usa otra", async () => {
      const { service, vehicleRepository, cacheManager, resolveQuery } =
        createService();
      const ten_am = new Date("2026-12-05T10:05:00.000Z");
      const ten_fifty = new Date("2026-12-05T10:50:00.000Z");
      const eleven_am = new Date("2026-12-05T11:00:00.000Z");

      const first = service.findAll(featured_dto(), undefined, url, ten_am);
      await flushMicrotasks();
      resolveQuery();
      await first;

      await service.findAll(featured_dto(), undefined, url, ten_fifty);
      expect(vehicleRepository.findAll).toHaveBeenCalledTimes(1);

      const next_hour = service.findAll(featured_dto(), undefined, url, eleven_am);
      await flushMicrotasks();
      resolveQuery();
      await next_hour;

      expect(vehicleRepository.findAll).toHaveBeenCalledTimes(2);
      const keys = cacheManager.set.mock.calls.map(([key]) => key);
      expect(keys).toHaveLength(2);
      expect(keys[0]).toMatch(/:b\d+$/);
      expect(keys[0]).not.toBe(keys[1]);

      const filters = vehicleRepository.findAll.mock.calls.map(
        (call) => (call as unknown[])[0] as { featured_rotation_bucket?: number },
      );
      expect(filters[1].featured_rotation_bucket).toBe(
        (filters[0].featured_rotation_bucket ?? 0) + 1,
      );
    });

    it("sin order_by=featured la clave no lleva bucket", async () => {
      const { service, cacheManager, vehicleRepository, resolveQuery } =
        createService();

      const request = service.findAll(
        new FindAllVehiclesHttpDto(),
        undefined,
        "/api/v1/vehicles?page=1",
      );
      await flushMicrotasks();
      resolveQuery();
      await request;

      expect(cacheManager.set.mock.calls[0][0]).toBe(
        "find-all-vehicles:/api/v1/vehicles?page=1:undefined",
      );
      const filter = (vehicleRepository.findAll.mock.calls[0] as unknown[])[0] as {
        featured_rotation_bucket?: number;
      };
      expect(filter.featured_rotation_bucket).toBeUndefined();
    });
  });
});
