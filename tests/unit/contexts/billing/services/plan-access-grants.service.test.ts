import { BadRequestException, ConflictException } from "@nestjs/common";
import { vi } from "vitest";

vi.mock(
  "@/src/contexts/vehicles/repositories/typeorm.vehicle-repository",
  () => ({
    TypeOrmVehicleRepository: class TypeOrmVehicleRepository {
      readonly mocked = true;
    },
  }),
);

import { PlanAccessGrantsService } from "@/src/contexts/billing/services/plan-access-grants.service";
import { PLAN_AUDIENCE } from "@/src/contexts/billing/types/billing.enums";

const profile_id = "14f04126-a751-4cc0-851a-dfc5c9bf98b0";
const admin_id = "5b1c6b3e-8a6f-4a0b-9d0e-2f4f6c1a7b10";
const dealership_plan_id = "223ac813-eb7e-4c0e-9dc4-f8d89c365286";
const particular_plan_id = "0c4a3b1e-1f2d-4c5b-8a9e-6d7f8a9b0c1d";

const minimal_dealership = {
  name: "Motor Sur",
  email: "contacto@motorsur.es",
  phone_code: "+34",
  phone: "600111222",
  address: "Calle Mayor 1, Sevilla",
};

const plans: Record<string, { id: string; name: string; audience: string }> = {
  [dealership_plan_id]: {
    id: dealership_plan_id,
    name: "Concesionario Pro",
    audience: PLAN_AUDIENCE.DEALERSHIP,
  },
  [particular_plan_id]: {
    id: particular_plan_id,
    name: "Particular",
    audience: PLAN_AUDIENCE.PARTICULAR,
  },
};

const createService = (
  options: {
    membership?: { role: "owner" | "admin" | "member"; dealership_name: string } | null;
    active_grant?: { plan_id: string } | null;
    has_paid_subscription?: boolean;
  } = {},
) => {
  const calls: string[] = [];
  const saved_grants: Record<string, unknown>[] = [];

  const dealership_service = {
    findMembershipSummaryByProfileId: vi.fn().mockResolvedValue(
      options.membership
        ? {
            dealership_id: "d-1",
            dealership_name: options.membership.dealership_name,
            billing_plan_id: null,
            role: options.membership.role,
          }
        : null,
    ),
    ensureForProfile: vi.fn().mockImplementation(() => {
      calls.push("ensureForProfile");
      return Promise.resolve();
    }),
    linkBillingPlanForProfile: vi.fn().mockImplementation(() => {
      calls.push("linkBillingPlanForProfile");
      return Promise.resolve();
    }),
    unlinkBillingPlanForProfile: vi.fn().mockResolvedValue(),
  };

  const grant_repository_in_tx = {
    update: vi.fn().mockResolvedValue(),
    save: vi.fn().mockImplementation((grant: Record<string, unknown>) => {
      calls.push("saveGrant");
      saved_grants.push(grant);
      return Promise.resolve({ id: "grant-1", ...grant });
    }),
  };
  const data_source = {
    transaction: vi.fn().mockImplementation((work: (m: unknown) => unknown) =>
      work({ getRepository: () => grant_repository_in_tx }),
    ),
  };

  const grant_repository = {
    findOne: vi
      .fn()
      .mockResolvedValue(
        options.active_grant
          ? { id: "grant-0", plan_id: options.active_grant.plan_id }
          : null,
      ),
    findOneOrFail: vi.fn().mockImplementation(() => Promise.resolve({
      id: "grant-1",
      profile_id,
      plan_id: saved_grants.at(-1)?.plan_id,
      plan_version_id: "v-1",
      reason: null,
      expires_at: null,
      created_at: new Date(),
      plan: plans[saved_grants.at(-1)?.plan_id as string],
      plan_version: { version: 1 },
    })),
    update: vi.fn().mockResolvedValue(),
    find: vi.fn().mockResolvedValue([]),
    createQueryBuilder: vi.fn().mockImplementation(() => reminder_query),
  };

  const reminder_query = {
    innerJoinAndSelect: vi.fn().mockReturnThis(),
    leftJoinAndSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    getMany: vi.fn().mockResolvedValue([]),
  };

  const billing_notification_mail_service = {
    enqueuePlanGrantExpiring: vi.fn().mockResolvedValue(undefined),
  };
  const notification_channel_dispatcher = {
    notify: vi.fn().mockResolvedValue(undefined),
  };

  const service = new PlanAccessGrantsService(
    data_source as never,
    { findPublishedByPlanId: vi.fn().mockResolvedValue({ id: "v-1" }) } as never,
    dealership_service as never,
    { exists: vi.fn().mockResolvedValue(true) } as never,
    grant_repository as never,
    {
      findOne: vi
        .fn()
        .mockImplementation(({ where }: { where: { id: string } }) =>
          Promise.resolve(plans[where.id] ?? null),
        ),
    } as never,
    {
      exists: vi.fn().mockResolvedValue(options.has_paid_subscription === true),
    } as never,
    { syncForProfile: vi.fn().mockResolvedValue() } as never,
    billing_notification_mail_service as never,
    notification_channel_dispatcher as never,
  );

  return {
    service,
    dealership_service,
    grant_repository,
    reminder_query,
    billing_notification_mail_service,
    notification_channel_dispatcher,
    calls,
    saved_grants,
  };
};

describe("PlanAccessGrantsService.assign", () => {
  it("crea el concesionario con los datos mínimos antes de guardar el grant", async () => {
    const { service, dealership_service, calls } = createService();

    await service.assign({
      profile_id,
      plan_id: dealership_plan_id,
      granted_by_user_id: admin_id,
      dealership: minimal_dealership,
    });

    expect(dealership_service.ensureForProfile).toHaveBeenCalledWith(
      profile_id,
      minimal_dealership,
    );
    expect(calls).toEqual([
      "ensureForProfile",
      "saveGrant",
      "linkBillingPlanForProfile",
    ]);
  });

  it("no guarda el grant si falla la creación del concesionario", async () => {
    const { service, dealership_service, saved_grants } = createService();
    dealership_service.ensureForProfile.mockRejectedValueOnce(new Error("boom"));

    await expect(
      service.assign({
        profile_id,
        plan_id: dealership_plan_id,
        granted_by_user_id: admin_id,
        dealership: minimal_dealership,
      }),
    ).rejects.toThrow("boom");
    expect(saved_grants).toHaveLength(0);
  });

  it("rechaza con 409 si el usuario es miembro no propietario", async () => {
    const { service, dealership_service, saved_grants } = createService({
      membership: { role: "member", dealership_name: "Motor Sur" },
    });

    await expect(
      service.assign({
        profile_id,
        plan_id: dealership_plan_id,
        granted_by_user_id: admin_id,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(dealership_service.ensureForProfile).not.toHaveBeenCalled();
    expect(saved_grants).toHaveLength(0);
  });

  it("ignora los datos de concesionario en un plan particular", async () => {
    const { service, dealership_service } = createService();

    await service.assign({
      profile_id,
      plan_id: particular_plan_id,
      granted_by_user_id: admin_id,
      dealership: minimal_dealership,
    });

    expect(dealership_service.ensureForProfile).not.toHaveBeenCalled();
    expect(dealership_service.linkBillingPlanForProfile).not.toHaveBeenCalled();
  });

  it("libera el plan del concesionario al cambiar a un plan particular", async () => {
    const { service, dealership_service } = createService({
      active_grant: { plan_id: dealership_plan_id },
    });

    await service.assign({
      profile_id,
      plan_id: particular_plan_id,
      granted_by_user_id: admin_id,
    });

    expect(dealership_service.unlinkBillingPlanForProfile).toHaveBeenCalledWith(
      profile_id,
      dealership_plan_id,
    );
  });
});

describe("PlanAccessGrantsService.assign notify_days_before", () => {
  const future = () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

  it("usa 5 días por defecto si hay expires_at y no se indica antelación", async () => {
    const { service, saved_grants } = createService();

    await service.assign({
      profile_id,
      plan_id: particular_plan_id,
      granted_by_user_id: admin_id,
      expires_at: future(),
    });

    expect(saved_grants.at(-1)?.notify_days_before).toBe(5);
    expect(saved_grants.at(-1)?.expiry_reminder_sent_at).toBeNull();
  });

  it("respeta la antelación indicada y null desactiva el aviso", async () => {
    const { service, saved_grants } = createService();

    await service.assign({
      profile_id,
      plan_id: particular_plan_id,
      granted_by_user_id: admin_id,
      expires_at: future(),
      notify_days_before: 15,
    });
    expect(saved_grants.at(-1)?.notify_days_before).toBe(15);

    await service.assign({
      profile_id,
      plan_id: particular_plan_id,
      granted_by_user_id: admin_id,
      expires_at: future(),
      notify_days_before: null,
    });
    expect(saved_grants.at(-1)?.notify_days_before).toBeNull();
  });

  it("guarda null sin expires_at aunque se indique antelación", async () => {
    const { service, saved_grants } = createService();

    await service.assign({
      profile_id,
      plan_id: particular_plan_id,
      granted_by_user_id: admin_id,
      notify_days_before: 7,
    });

    expect(saved_grants.at(-1)?.notify_days_before).toBeNull();
  });

  it("rechaza una antelación no permitida", async () => {
    const { service, saved_grants } = createService();

    await expect(
      service.assign({
        profile_id,
        plan_id: particular_plan_id,
        granted_by_user_id: admin_id,
        expires_at: future(),
        notify_days_before: 4,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(saved_grants).toHaveLength(0);
  });
});

describe("PlanAccessGrantsService.processExpiryReminders", () => {
  const now = new Date("2026-11-30T08:00:00Z");
  const expiring_grant = (id: string) => ({
    id,
    profile_id,
    plan_id: particular_plan_id,
    notify_days_before: 5,
    expires_at: new Date("2026-12-03T10:00:00Z"),
    plan: { name: "Particular", prices: [], features: [] },
  });

  it("envía email + notificación y marca expiry_reminder_sent_at", async () => {
    const {
      service,
      grant_repository,
      reminder_query,
      billing_notification_mail_service,
      notification_channel_dispatcher,
    } = createService();
    reminder_query.getMany.mockResolvedValueOnce([expiring_grant("g-1")]);

    const notified = await service.processExpiryReminders(now);

    expect(notified).toBe(1);
    expect(
      billing_notification_mail_service.enqueuePlanGrantExpiring,
    ).toHaveBeenCalledWith({
      profile_id,
      grant_id: "g-1",
      plan_name: "Particular",
      expires_at_label: "3 de diciembre de 2026",
      days_left: 4,
      is_expired: false,
      offer: null,
      job_key: "plan-grant-expiring-g-1",
    });
    expect(notification_channel_dispatcher.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        profile_id,
        category: "plan_expiring",
        title: "Tu plan vence pronto",
        body: "Tu plan Particular vence el 3 de diciembre de 2026.",
        data: {
          grant_id: "g-1",
          plan_id: particular_plan_id,
          expires_at: "2026-12-03T10:00:00.000Z",
        },
        exclude_channels: ["email"],
      }),
    );
    expect(grant_repository.update).toHaveBeenCalledWith("g-1", {
      expiry_reminder_sent_at: now,
    });
  });

  it("no marca el grant que falla y sigue con el resto", async () => {
    const {
      service,
      grant_repository,
      reminder_query,
      notification_channel_dispatcher,
    } = createService();
    reminder_query.getMany.mockResolvedValueOnce([
      expiring_grant("g-fail"),
      expiring_grant("g-ok"),
    ]);
    notification_channel_dispatcher.notify.mockRejectedValueOnce(new Error("boom"));

    const notified = await service.processExpiryReminders(now);

    expect(notified).toBe(1);
    expect(grant_repository.update).toHaveBeenCalledTimes(1);
    expect(grant_repository.update).toHaveBeenCalledWith("g-ok", {
      expiry_reminder_sent_at: now,
    });
  });

  it("pagina por cursor de id para no reprocesar los que fallan", async () => {
    const { service, reminder_query, billing_notification_mail_service } =
      createService();
    const full_batch = Array.from({ length: 100 }, (_, index) =>
      expiring_grant(`g-${String(index).padStart(3, "0")}`),
    );
    billing_notification_mail_service.enqueuePlanGrantExpiring.mockRejectedValue(
      new Error("smtp down"),
    );
    reminder_query.getMany
      .mockResolvedValueOnce(full_batch)
      .mockResolvedValueOnce([]);

    const notified = await service.processExpiryReminders(now);

    expect(notified).toBe(0);
    expect(reminder_query.getMany).toHaveBeenCalledTimes(2);
    expect(reminder_query.andWhere).toHaveBeenCalledWith("pag.id > :cursor", {
      cursor: "g-099",
    });
  });
});

describe("PlanAccessGrantsService.revoke", () => {
  it("libera el plan del concesionario si no hay suscripción de pago", async () => {
    const { service, dealership_service } = createService({
      active_grant: { plan_id: dealership_plan_id },
    });

    await service.revoke(profile_id, admin_id);

    expect(dealership_service.unlinkBillingPlanForProfile).toHaveBeenCalledWith(
      profile_id,
      dealership_plan_id,
    );
  });

  it("mantiene el plan si hay una suscripción de pago vigente", async () => {
    const { service, dealership_service } = createService({
      active_grant: { plan_id: dealership_plan_id },
      has_paid_subscription: true,
    });

    await service.revoke(profile_id, admin_id);

    expect(dealership_service.unlinkBillingPlanForProfile).not.toHaveBeenCalled();
  });
});

describe("PlanAccessGrantsService.processExpiredGrants", () => {
  it("libera y marca los grants vencidos una sola vez", async () => {
    const { service, dealership_service, grant_repository } = createService();
    const now = new Date("2026-11-23T03:00:00Z");
    grant_repository.find
      .mockResolvedValueOnce([
        { id: "g-exp", profile_id, plan_id: dealership_plan_id },
      ])
      .mockResolvedValueOnce([]);

    const processed = await service.processExpiredGrants(now);

    expect(processed).toBe(1);
    expect(dealership_service.unlinkBillingPlanForProfile).toHaveBeenCalledWith(
      profile_id,
      dealership_plan_id,
    );
    expect(grant_repository.update).toHaveBeenCalledWith("g-exp", {
      expired_processed_at: now,
    });
  });

  it("no libera si el perfil ya tiene otro grant vigente del mismo plan", async () => {
    const { service, dealership_service, grant_repository } = createService({
      active_grant: { plan_id: dealership_plan_id },
    });
    grant_repository.find.mockResolvedValueOnce([
      { id: "g-exp", profile_id, plan_id: dealership_plan_id },
    ]);

    await service.processExpiredGrants(new Date());

    expect(dealership_service.unlinkBillingPlanForProfile).not.toHaveBeenCalled();
    expect(grant_repository.update).toHaveBeenCalledTimes(1);
  });
});

describe("PlanAccessGrantsService.sendManualExpiryReminder", () => {
  const now = new Date("2026-11-30T08:00:00Z");
  const manual_grant = (expires_at: Date | null) => ({
    id: "g-m",
    profile_id,
    plan_id: particular_plan_id,
    expires_at,
    plan: {
      name: "Particular",
      prices: [],
      features: [],
    },
  });

  it("envía el aviso sin marcar expiry_reminder_sent_at y con job_key único", async () => {
    const { service, grant_repository, billing_notification_mail_service } =
      createService();
    grant_repository.findOne.mockResolvedValueOnce(
      manual_grant(new Date("2026-12-03T10:00:00Z")),
    );

    const result = await service.sendManualExpiryReminder(profile_id, now);

    expect(result).toEqual({ grant_id: "g-m" });
    expect(
      billing_notification_mail_service.enqueuePlanGrantExpiring,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        grant_id: "g-m",
        days_left: 4,
        is_expired: false,
        job_key: `plan-grant-expiring-g-m-manual-${now.getTime()}`,
      }),
    );
    expect(grant_repository.update).not.toHaveBeenCalled();
  });

  it("marca is_expired cuando el plan ya venció", async () => {
    const { service, grant_repository, billing_notification_mail_service } =
      createService();
    grant_repository.findOne.mockResolvedValueOnce(
      manual_grant(new Date("2026-11-29T10:00:00Z")),
    );

    await service.sendManualExpiryReminder(profile_id, now);

    expect(
      billing_notification_mail_service.enqueuePlanGrantExpiring,
    ).toHaveBeenCalledWith(expect.objectContaining({ is_expired: true }));
  });

  it("rechaza si el usuario tiene suscripción de pago", async () => {
    const { service, billing_notification_mail_service } = createService({
      has_paid_subscription: true,
    });

    await expect(
      service.sendManualExpiryReminder(profile_id, now),
    ).rejects.toThrow(/suscripción de pago/);
    expect(
      billing_notification_mail_service.enqueuePlanGrantExpiring,
    ).not.toHaveBeenCalled();
  });

  it("rechaza si no hay plan asignado", async () => {
    const { service, grant_repository } = createService();
    grant_repository.findOne.mockResolvedValueOnce(null);

    await expect(
      service.sendManualExpiryReminder(profile_id, now),
    ).rejects.toThrow(/no tiene un plan asignado/);
  });
});

