import {
  BadRequestException,
  ConflictException,
  Inject,
  Logger,
  NotFoundException,
  forwardRef,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, In, IsNull, LessThanOrEqual, MoreThan, Repository } from "typeorm";

import { Injectable } from "@/src/contexts/shared/dependency-injectable/injectable";
import { ProfileEntity } from "@/src/contexts/profiles/entities/profile.entity";
import { DealershipService } from "@/src/contexts/dealership/services/dealership.service";
import { AdminDealershipMinimalInput } from "@/src/contexts/dealership/dto/admin-dealership-minimal.dto";
import { PlanAccessGrantEntity } from "../entities/plan-access-grant.entity";
import { SubscriptionEntity } from "../entities/subscription.entity";
import { SubscriptionPlanEntity } from "../entities/subscription-plan.entity";
import { PLAN_AUDIENCE, PRICE_INTERVAL, SUBSCRIPTION_STATUS } from "../types/billing.enums";
import { getFrontendPath } from "@/src/common/frontend-routes";
import type { PlanGrantExpiringOffer } from "@/src/contexts/shared/mail/mail-template.renderer";
import { PlanVersionsService } from "./plan-versions.service";
import { VehiclePublisherSyncService } from "@/src/contexts/vehicles/services/vehicle-publisher-sync.service";
import { NotificationChannelDispatcher } from "@/src/contexts/alerts/services/notification-channel-dispatcher.service";
import {
  PLAN_EXPIRING_NOTIFICATION_CATEGORY,
  PLAN_GRANT_NOTIFY_DAYS_BEFORE_DEFAULT,
  PLAN_GRANT_NOTIFY_DAYS_BEFORE_OPTIONS,
} from "../types/plan-access-grant-reminder";
import { BillingNotificationMailService } from "./billing-notification-mail.service";

export interface AssignPlanAccessGrantInput {
  profile_id: string;
  plan_id: string;
  granted_by_user_id: string;
  expires_at?: string | null;
  /**
   * Días de antelación del aviso de vencimiento. `undefined` con `expires_at` => 5;
   * `null` => sin aviso. Sin `expires_at` siempre queda en `null`.
   */
  notify_days_before?: number | null;
  reason?: string | null;
  /** Datos mínimos para crear el concesionario si el plan es de concesionario y el perfil no tiene uno. */
  dealership?: AdminDealershipMinimalInput | null;
}

/** Suscripciones de pago que siguen dando derecho al plan del concesionario. */
const PAID_SUBSCRIPTION_STATUSES = [
  SUBSCRIPTION_STATUS.ACTIVE,
  SUBSCRIPTION_STATUS.TRIALING,
  SUBSCRIPTION_STATUS.PAST_DUE,
];

const EXPIRED_GRANTS_BATCH_SIZE = 100;
const EXPIRY_REMINDERS_BATCH_SIZE = 100;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const MADRID_TIME_ZONE = "Europe/Madrid";

const resolve_notify_days_before = (
  expires_at: Date | null,
  notify_days_before: number | null | undefined,
): number | null => {
  if (!expires_at) {
    return null;
  }
  if (notify_days_before === undefined) {
    return PLAN_GRANT_NOTIFY_DAYS_BEFORE_DEFAULT;
  }
  if (
    notify_days_before !== null &&
    !(PLAN_GRANT_NOTIFY_DAYS_BEFORE_OPTIONS as readonly number[]).includes(
      notify_days_before,
    )
  ) {
    throw new BadRequestException(
      `notify_days_before debe ser uno de: ${PLAN_GRANT_NOTIFY_DAYS_BEFORE_OPTIONS.join(", ")}`,
    );
  }
  return notify_days_before;
};

@Injectable()
export class PlanAccessGrantsService {
  private readonly logger = new Logger(PlanAccessGrantsService.name);

  constructor(
    private readonly data_source: DataSource,
    private readonly plan_versions_service: PlanVersionsService,
    @Inject(forwardRef(() => DealershipService))
    private readonly dealershipService: DealershipService,
    @InjectRepository(ProfileEntity)
    private readonly profile_repository: Repository<ProfileEntity>,
    @InjectRepository(PlanAccessGrantEntity)
    private readonly grant_repository: Repository<PlanAccessGrantEntity>,
    @InjectRepository(SubscriptionPlanEntity)
    private readonly plan_repository: Repository<SubscriptionPlanEntity>,
    @InjectRepository(SubscriptionEntity)
    private readonly subscription_repository: Repository<SubscriptionEntity>,
    private readonly vehicle_publisher_sync_service: VehiclePublisherSyncService,
    private readonly billing_notification_mail_service: BillingNotificationMailService,
    private readonly notification_channel_dispatcher: NotificationChannelDispatcher,
  ) {}

  async findActiveByProfileId(
    profile_id: string,
  ): Promise<PlanAccessGrantEntity | null> {
    const now = new Date();
    return this.grant_repository.findOne({
      where: [
        { profile_id, revoked_at: IsNull(), expires_at: IsNull() },
        { profile_id, revoked_at: IsNull(), expires_at: MoreThan(now) },
      ],
      relations: { plan: true, plan_version: true },
      order: { created_at: "DESC" },
    });
  }

  async getActiveForAdmin(profile_id: string) {
    await this.ensureProfile(profile_id);
    const grant = await this.findActiveByProfileId(profile_id);
    return grant ? this.serialize(grant) : null;
  }

  async assign(input: AssignPlanAccessGrantInput) {
    await this.ensureProfile(input.profile_id);
    const plan = await this.plan_repository.findOne({
      where: { id: input.plan_id },
    });
    if (!plan) {
      throw new NotFoundException("Plan no encontrado");
    }
    const published = await this.plan_versions_service.findPublishedByPlanId(
      input.plan_id,
    );
    if (!published) {
      throw new BadRequestException(
        "El plan no tiene una versión publicada de entitlements",
      );
    }

    const expires_at = input.expires_at ? new Date(input.expires_at) : null;
    if (expires_at && expires_at.getTime() <= Date.now()) {
      throw new BadRequestException("La fecha de vencimiento debe ser futura");
    }
    const notify_days_before = resolve_notify_days_before(
      expires_at,
      input.notify_days_before,
    );
    const reason = input.reason?.trim();
    const is_dealership_plan = plan.audience === PLAN_AUDIENCE.DEALERSHIP;

    if (is_dealership_plan) {
      await this.assertCanLinkDealershipPlan(input.profile_id);
      // Primero el concesionario: si falla no queda un grant huérfano y un
      // reintento reutiliza el concesionario ya creado (idempotente).
      await this.dealershipService.ensureForProfile(
        input.profile_id,
        input.dealership ?? undefined,
      );
    }

    const previous_grant = await this.findActiveByProfileId(input.profile_id);

    const grant_id = await this.data_source.transaction(async (manager) => {
      const repository = manager.getRepository(PlanAccessGrantEntity);
      await repository.update(
        { profile_id: input.profile_id, revoked_at: IsNull() },
        {
          revoked_at: new Date(),
          revoked_by_user_id: input.granted_by_user_id,
        },
      );

      const created = await repository.save({
        profile_id: input.profile_id,
        plan_id: input.plan_id,
        plan_version_id: published.id,
        granted_by_user_id: input.granted_by_user_id,
        revoked_by_user_id: null,
        reason: reason === "" ? null : (reason ?? null),
        expires_at,
        notify_days_before,
        expiry_reminder_sent_at: null,
        revoked_at: null,
      });
      return created.id;
    });

    const grant = await this.grant_repository.findOneOrFail({
      where: { id: grant_id },
      relations: { plan: true, plan_version: true },
    });

    if (is_dealership_plan) {
      await this.dealershipService.linkBillingPlanForProfile(
        input.profile_id,
        input.plan_id,
      );
      await this.vehicle_publisher_sync_service.syncForProfile(input.profile_id);
    } else if (previous_grant && previous_grant.plan_id !== input.plan_id) {
      await this.releaseDealershipPlanIfGranted(
        input.profile_id,
        previous_grant.plan_id,
      );
    }

    return this.serialize(grant);
  }

  async revoke(profile_id: string, revoked_by_user_id: string): Promise<void> {
    await this.ensureProfile(profile_id);
    const active_grant = await this.findActiveByProfileId(profile_id);
    await this.grant_repository.update(
      { profile_id, revoked_at: IsNull() },
      { revoked_at: new Date(), revoked_by_user_id },
    );
    if (active_grant) {
      await this.releaseDealershipPlanIfGranted(profile_id, active_grant.plan_id);
    }
  }

  /**
   * Procesa grants vencidos aún no procesados: libera el plan del concesionario
   * y marca `expired_processed_at`. Idempotente; devuelve cuántos procesó.
   */
  async processExpiredGrants(now: Date = new Date()): Promise<number> {
    let processed = 0;
    for (;;) {
      const expired = await this.grant_repository.find({
        where: {
          revoked_at: IsNull(),
          expired_processed_at: IsNull(),
          expires_at: LessThanOrEqual(now),
        },
        order: { expires_at: "ASC" },
        take: EXPIRED_GRANTS_BATCH_SIZE,
      });
      if (expired.length === 0) {
        return processed;
      }

      for (const grant of expired) {
        try {
          const still_active = await this.findActiveByProfileId(grant.profile_id);
          if (!still_active || still_active.plan_id !== grant.plan_id) {
            await this.releaseDealershipPlanIfGranted(
              grant.profile_id,
              grant.plan_id,
            );
          }
        } catch (error) {
          this.logger.error(
            `No se pudo liberar el plan del grant vencido ${grant.id}`,
            error instanceof Error ? error.stack : String(error),
          );
        }
        await this.grant_repository.update(grant.id, {
          expired_processed_at: now,
        });
        processed += 1;
      }

      if (expired.length < EXPIRED_GRANTS_BATCH_SIZE) {
        return processed;
      }
    }
  }

  /**
   * Avisa (email + in-app/push) de los grants que vencen dentro de su
   * `notify_days_before` y marca `expiry_reminder_sent_at`. Un fallo en un grant
   * se registra y no se marca: se reintenta en el siguiente run. Pagina por id
   * (cursor) para no reprocesar en bucle los grants que fallan. Devuelve cuántos avisó.
   */
  async processExpiryReminders(now: Date = new Date()): Promise<number> {
    let notified = 0;
    let cursor: string | null = null;
    for (;;) {
      const query = this.grant_repository
        .createQueryBuilder("pag")
        .innerJoinAndSelect("pag.plan", "plan")
        .leftJoinAndSelect(
          "plan.prices",
          "price",
          "price.is_active = :price_active AND price.interval = :price_interval",
          { price_active: true, price_interval: PRICE_INTERVAL.MONTH },
        )
        .leftJoinAndSelect(
          "plan.features",
          "feature",
          "feature.included = :feature_included",
          { feature_included: true },
        )
        .where("pag.revoked_at IS NULL")
        .andWhere("pag.expired_processed_at IS NULL")
        .andWhere("pag.expiry_reminder_sent_at IS NULL")
        .andWhere("pag.notify_days_before IS NOT NULL")
        .andWhere("pag.expires_at > :now", { now })
        .andWhere(
          "pag.expires_at - pag.notify_days_before * INTERVAL '1 day' <= :now",
          { now },
        )
        .orderBy("pag.id", "ASC")
        .addOrderBy("feature.sort_order", "ASC")
        .limit(EXPIRY_REMINDERS_BATCH_SIZE);
      if (cursor) {
        query.andWhere("pag.id > :cursor", { cursor });
      }
      const pending = await query.getMany();
      if (pending.length === 0) {
        return notified;
      }

      for (const grant of pending) {
        try {
          await this.sendExpiryReminder(grant, now, `plan-grant-expiring-${grant.id}`);
          await this.grant_repository.update(grant.id, {
            expiry_reminder_sent_at: now,
          });
          notified += 1;
        } catch (error) {
          this.logger.error(
            `No se pudo avisar del vencimiento del grant ${grant.id}`,
            error instanceof Error ? error.stack : String(error),
          );
        }
      }

      cursor = pending[pending.length - 1].id;
      if (pending.length < EXPIRY_REMINDERS_BATCH_SIZE) {
        return notified;
      }
    }
  }

  /**
   * Aviso manual (botón del admin). Misma notificación que el job, pero no
   * toca `expiry_reminder_sent_at`: se puede reenviar tantas veces como se quiera
   * y no bloquea el aviso automático. Solo para grants sin suscripción de pago.
   */
  async sendManualExpiryReminder(
    profile_id: string,
    now = new Date(),
  ): Promise<{ grant_id: string }> {
    await this.ensureProfile(profile_id);

    const has_paid_subscription = await this.subscription_repository.exists({
      where: { profile_id, status: In(PAID_SUBSCRIPTION_STATUSES) },
    });
    if (has_paid_subscription) {
      throw new ConflictException(
        "El usuario tiene una suscripción de pago: el aviso de vencimiento solo aplica a planes asignados",
      );
    }

    const grant = await this.grant_repository.findOne({
      where: { profile_id, revoked_at: IsNull() },
      relations: { plan: { prices: true, features: true } },
      order: { created_at: "DESC" },
    });
    if (!grant) {
      throw new NotFoundException("El usuario no tiene un plan asignado");
    }
    if (!grant.expires_at) {
      throw new BadRequestException("El plan asignado no tiene fecha de vencimiento");
    }

    await this.sendExpiryReminder(
      grant,
      now,
      `plan-grant-expiring-${grant.id}-manual-${now.getTime()}`,
    );
    return { grant_id: grant.id };
  }

  private async sendExpiryReminder(
    grant: PlanAccessGrantEntity,
    now: Date,
    job_key: string,
  ): Promise<void> {
    if (!grant.expires_at) {
      return;
    }
    const is_expired = grant.expires_at.getTime() <= now.getTime();
    const plan_name = grant.plan.name;
    const expires_at_label = grant.expires_at.toLocaleDateString("es-ES", {
      dateStyle: "long",
      timeZone: MADRID_TIME_ZONE,
    });
    const days_left = Math.max(
      0,
      Math.ceil((grant.expires_at.getTime() - now.getTime()) / ONE_DAY_MS),
    );

    await this.billing_notification_mail_service.enqueuePlanGrantExpiring({
      profile_id: grant.profile_id,
      grant_id: grant.id,
      plan_name,
      expires_at_label,
      days_left,
      is_expired,
      offer: this.buildExpiryOffer(grant.plan),
      job_key,
    });

    // El email dedicado ya se encola arriba: el dispatcher solo entrega in-app/push.
    await this.notification_channel_dispatcher.notify({
      profile_id: grant.profile_id,
      category: PLAN_EXPIRING_NOTIFICATION_CATEGORY,
      title: "Tu plan vence pronto",
      body: `Tu plan ${plan_name} vence el ${expires_at_label}.`,
      data: {
        grant_id: grant.id,
        plan_id: grant.plan_id,
        expires_at: grant.expires_at.toISOString(),
      },
      exclude_channels: ["email"],
    });
  }

  /**
   * Oferta del email de vencimiento: precio mensual activo del plan y sus
   * features incluidas. Sin precio mensual no hay oferta (email con enlace simple).
   */
  private buildExpiryOffer(
    plan: SubscriptionPlanEntity,
  ): PlanGrantExpiringOffer | null {
    const price = plan.prices.find(
      (item) => item.is_active && item.interval === PRICE_INTERVAL.MONTH,
    );
    if (!price) {
      return null;
    }
    const price_label = new Intl.NumberFormat("es-ES", {
      style: "currency",
      currency: price.currency.toUpperCase(),
    }).format(price.amount_cents / 100);

    return {
      price_label,
      interval_label: "/mes",
      features: plan.features
        .filter((feature) => feature.included)
        .toSorted((a, b) => a.sort_order - b.sort_order)
        .map((feature) => feature.label),
      checkout_url: getFrontendPath(
        `/billing-plan?plan_price_id=${encodeURIComponent(price.id)}`,
      ),
    };
  }

  /**
   * Quita `billing_plan_id` del concesionario si lo puso este grant y el perfil
   * no tiene una suscripción de pago vigente; después resincroniza el publicador.
   */
  private async releaseDealershipPlanIfGranted(
    profile_id: string,
    plan_id: string,
  ): Promise<void> {
    const has_paid_subscription = await this.subscription_repository.exists({
      where: { profile_id, status: In(PAID_SUBSCRIPTION_STATUSES) },
    });
    if (has_paid_subscription) {
      return;
    }
    await this.dealershipService.unlinkBillingPlanForProfile(profile_id, plan_id);
    await this.vehicle_publisher_sync_service.syncForProfile(profile_id);
  }

  private async assertCanLinkDealershipPlan(profile_id: string): Promise<void> {
    const membership =
      await this.dealershipService.findMembershipSummaryByProfileId(profile_id);
    if (membership && membership.role !== "owner") {
      throw new ConflictException(
        `El usuario es miembro de ${membership.dealership_name || "un concesionario"}, no propietario. Asigna el plan al propietario.`,
      );
    }
  }

  private async ensureProfile(profile_id: string): Promise<void> {
    const exists = await this.profile_repository.exists({
      where: { id: profile_id },
    });
    if (!exists) {
      throw new NotFoundException("Perfil no encontrado");
    }
  }

  private serialize(grant: PlanAccessGrantEntity) {
    return {
      id: grant.id,
      profile_id: grant.profile_id,
      plan_id: grant.plan_id,
      plan_name: grant.plan.name,
      plan_version_id: grant.plan_version_id,
      plan_version: grant.plan_version.version,
      reason: grant.reason,
      expires_at: grant.expires_at,
      notify_days_before: grant.notify_days_before,
      expiry_reminder_sent_at: grant.expiry_reminder_sent_at,
      created_at: grant.created_at,
    };
  }
}
