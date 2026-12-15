import { ForbiddenException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";

// Evitan cargar entidades TypeORM con `require` circulares; el servicio se
// construye a mano y solo necesita los tokens de inyección.
vi.mock(
  "@/src/contexts/dealership/repositories/typeorm.dealership-member-repository",
  () => ({ TypeOrmDealershipMemberRepository: vi.fn() }),
);
vi.mock(
  "@/src/contexts/dealership/repositories/typeorm.dealership-invitation-repository",
  () => ({ TypeOrmDealershipInvitationRepository: vi.fn() }),
);
vi.mock(
  "@/src/contexts/profiles/repositories/typeorm.profile-user-repository",
  () => ({ TypeOrmProfileUserRepository: vi.fn() }),
);
vi.mock("@/src/contexts/profiles/services/profile.service", () => ({
  ProfileService: vi.fn(),
}));
vi.mock("@/src/contexts/shared/mail/outbound-mail-enqueue.service", () => ({
  OutboundMailEnqueueService: vi.fn(),
}));
vi.mock(
  "@/src/contexts/dealership/services/dealership-invitation-mail.service",
  () => ({ DealershipInvitationMailService: vi.fn() }),
);
vi.mock("@/src/contexts/vehicles/services/vehicle-publisher-sync.service", () => ({
  VehiclePublisherSyncService: vi.fn(),
}));

import { DealershipInvitationsService } from "@/src/contexts/dealership/services/dealership-invitations.service";

const INVITATION = {
  id: "invitation-1",
  dealership_id: "dealership-a",
  status: "pending",
};

const buildService = (role: "owner" | "admin" | "member" | null) => {
  const invitation_repository = {
    findOne: vi.fn().mockResolvedValue(INVITATION),
    update: vi.fn(),
  };
  const member_repository = {
    findOneByDealershipIdAndProfileId: vi
      .fn()
      .mockResolvedValue(role ? { role } : null),
  };
  const unused = {} as never;
  const service = new DealershipInvitationsService(
    invitation_repository as never,
    member_repository as never,
    unused,
    unused,
    unused,
    unused,
    unused,
  );
  return { service, invitation_repository, member_repository };
};

const input = {
  id: "invitation-1",
  profile_id: "profile-1",
  is_platform_admin: false,
};

describe("DealershipInvitationsService.revoke", () => {
  it.each(["owner", "admin"] as const)(
    "permite al %s del concesionario de la invitación",
    async (role) => {
      const { service, invitation_repository, member_repository } =
        buildService(role);

      await service.revoke(input);

      expect(
        member_repository.findOneByDealershipIdAndProfileId,
      ).toHaveBeenCalledWith("dealership-a", "profile-1");
      expect(invitation_repository.update).toHaveBeenCalledWith("invitation-1", {
        status: "revoked",
      });
    },
  );

  it.each([null, "member"] as const)(
    "rechaza con 403 si el rol en ese concesionario es %s",
    async (role) => {
      const { service, invitation_repository } = buildService(role);

      await expect(service.revoke(input)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(invitation_repository.update).not.toHaveBeenCalled();
    },
  );

  it("permite a un admin de la plataforma sin membresía", async () => {
    const { service, invitation_repository } = buildService(null);

    await service.revoke({ ...input, is_platform_admin: true });

    expect(invitation_repository.update).toHaveBeenCalled();
  });
});
