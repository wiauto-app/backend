import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import type { ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { describe, expect, it, vi } from "vitest";

// El repositorio arrastra entidades TypeORM con `require` circulares que no cargan bajo
// vitest; el guard solo necesita el token de inyección.
vi.mock(
  "@/src/contexts/dealership/repositories/typeorm.dealership-member-repository",
  () => ({ TypeOrmDealershipMemberRepository: vi.fn() }),
);

import {
  DealershipScope,
  type DealershipScopeSource,
} from "@/src/contexts/dealership/decorators/dealership-scope.decorator";
import { DealershipTeamManagerGuard } from "@/src/contexts/dealership/guards/dealership-team-manager.guard";

const DEALERSHIP_A = "6f1f1d5e-7f3b-4d1a-9d0e-0c6a5f2b3c41";
const DEALERSHIP_B = "0b8a2c34-52c1-4e0f-8a57-3d9f6e1b7a20";
const USER = { id: "profile-1", profile: { id: "profile-1" } };

interface Membership {
  dealership_id: string;
  profile_id: string;
  role: "owner" | "admin" | "member";
}

const membership = (
  dealership_id: string,
  role: Membership["role"],
): Membership => ({ dealership_id, profile_id: "profile-1", role });

const buildContext = (
  user: unknown,
  request: { params?: object; query?: object } = {},
  scope?: DealershipScopeSource,
) => {
  const handler = vi.fn();
  if (scope) {
    DealershipScope(scope)(handler);
  }

  return {
    switchToHttp: () => ({
      getRequest: () => ({ user, params: {}, query: {}, ...request }),
    }),
    getHandler: () => handler,
    getClass: () => vi.fn(),
  } as unknown as ExecutionContext;
};

const buildGuard = (memberships: Membership[]) => {
  const member_repository = {
    findOneByProfileId: vi.fn((profile_id: string) =>
      Promise.resolve(
        memberships.find((item) => item.profile_id === profile_id) ?? null,
      ),
    ),
    findOneByDealershipIdAndProfileId: vi.fn(
      (dealership_id: string, profile_id: string) =>
        Promise.resolve(
          memberships.find(
            (item) =>
              item.dealership_id === dealership_id &&
              item.profile_id === profile_id,
          ) ?? null,
        ),
    ),
  };
  const guard = new DealershipTeamManagerGuard(
    member_repository as never,
    new Reflector(),
  );
  return { guard, member_repository };
};

describe("DealershipTeamManagerGuard", () => {
  it("rechaza si no hay usuario autenticado", async () => {
    const { guard } = buildGuard([]);

    await expect(
      guard.canActivate(buildContext(undefined, { params: { id: DEALERSHIP_A } })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it.each(["owner", "admin"] as const)(
    "permite al %s del concesionario de la ruta",
    async (role) => {
      const { guard } = buildGuard([membership(DEALERSHIP_A, role)]);

      await expect(
        guard.canActivate(buildContext(USER, { params: { id: DEALERSHIP_A } })),
      ).resolves.toBe(true);
    },
  );

  it.each(["owner", "admin"] as const)(
    "rechaza con 403 al %s de OTRO concesionario",
    async (role) => {
      const { guard } = buildGuard([membership(DEALERSHIP_A, role)]);

      await expect(
        guard.canActivate(buildContext(USER, { params: { id: DEALERSHIP_B } })),
      ).rejects.toBeInstanceOf(ForbiddenException);
    },
  );

  it("rechaza al member del propio concesionario", async () => {
    const { guard } = buildGuard([membership(DEALERSHIP_A, "member")]);

    await expect(
      guard.canActivate(buildContext(USER, { params: { id: DEALERSHIP_A } })),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("usa el rol del concesionario de la ruta si hay varias membresías", async () => {
    const { guard } = buildGuard([
      membership(DEALERSHIP_A, "owner"),
      membership(DEALERSHIP_B, "member"),
    ]);

    await expect(
      guard.canActivate(buildContext(USER, { params: { id: DEALERSHIP_B } })),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it.each([undefined, "no-es-uuid"])(
    "rechaza sin consultar la base si el id de la ruta es %s",
    async (id) => {
      const { guard, member_repository } = buildGuard([
        membership(DEALERSHIP_A, "owner"),
      ]);

      await expect(
        guard.canActivate(buildContext(USER, { params: { id } })),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(
        member_repository.findOneByDealershipIdAndProfileId,
      ).not.toHaveBeenCalled();
    },
  );

  it("permite a un admin de la plataforma sin consultar membresías", async () => {
    const { guard, member_repository } = buildGuard([]);

    await expect(
      guard.canActivate(
        buildContext(
          { is_admin: true, profile: { id: "admin-1" } },
          { params: { id: DEALERSHIP_B } },
        ),
      ),
    ).resolves.toBe(true);
    expect(member_repository.findOneByProfileId).not.toHaveBeenCalled();
    expect(
      member_repository.findOneByDealershipIdAndProfileId,
    ).not.toHaveBeenCalled();
  });

  describe('con @DealershipScope("query")', () => {
    it("permite el propio concesionario y rechaza otro", async () => {
      const { guard } = buildGuard([membership(DEALERSHIP_A, "owner")]);

      await expect(
        guard.canActivate(
          buildContext(USER, { query: { dealership_id: DEALERSHIP_A } }, "query"),
        ),
      ).resolves.toBe(true);
      await expect(
        guard.canActivate(
          buildContext(USER, { query: { dealership_id: DEALERSHIP_B } }, "query"),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('con @DealershipScope("membership")', () => {
    it("no interpreta `:id` como concesionario y exige rol de gestión", async () => {
      const request = { params: { id: "invitation-1" } };

      await expect(
        buildGuard([membership(DEALERSHIP_A, "admin")]).guard.canActivate(
          buildContext(USER, request, "membership"),
        ),
      ).resolves.toBe(true);
      await expect(
        buildGuard([membership(DEALERSHIP_A, "member")]).guard.canActivate(
          buildContext(USER, request, "membership"),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });
});
