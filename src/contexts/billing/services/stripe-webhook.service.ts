import {
  BadRequestException,
  ConflictException,
  Logger,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import Stripe from "stripe";
import { Repository } from "typeorm";

import { envs } from "@/src/common/envs";
import { AssistantQuotaService } from "@/src/contexts/assistant/services/assistant-quota.service";
import { MeSessionCacheService } from "@/src/contexts/auth/services/me-session-cache.service";
import { Injectable as HexInjectable } from "@/src/contexts/shared/dependency-injectable/injectable";
import { VehicleEntity } from "@/src/contexts/vehicles/entities/vehicle.entity";
import { FEATURED_DURATION_MS } from "@/src/contexts/vehicles/utils/owner-vehicle-rules";
import { VehicleSearchIndexer } from "@/src/contexts/vehicles/search/indexing/vehicle-search-indexer.service";
import {
  BILLING_INVOICE_STATUS,
  ONE_TIME_PRODUCT_KIND,
  ONE_TIME_PURCHASE_STATUS,
  SUBSCRIPTION_STATUS,
} from "../types/billing.enums";
import { TypeOrmBillingProfileRepository } from "@/src/contexts/billing/repositories/typeorm.billing-support-repositories";
import {
  STRIPE_WEBHOOK_CLAIM_OUTCOME,
  TypeOrmStripeWebhookEventRepository,
} from "@/src/contexts/billing/repositories/typeorm.billing-support-repositories";
import { TypeOrmOneTimePurchaseRepository } from "@/src/contexts/billing/repositories/typeorm.billing-support-repositories";
import { TypeOrmBillingInvoiceRepository } from "@/src/contexts/billing/repositories/typeorm.billing-support-repositories";
import { TypeOrmSubscriptionRepository } from "@/src/contexts/billing/repositories/typeorm.subscription-repository";
import { TypeOrmSubscriptionPlanRepository } from "@/src/contexts/billing/repositories/typeorm.subscription-plan-repository";
import { BillingNotificationMailService } from "../services/billing-notification-mail.service";
import {
  PAYMENT_SHEET_CHECKOUT_SOURCE,
  StripeClient,
} from "../clients/stripe.client";
import { BillingSubscriptionProvisioningService } from "./billing-subscription-provisioning.service";
import { AssistantCreditPackEntity } from "../entities/assistant-credit-pack.entity";
import { FeaturedListingOfferEntity } from "../entities/featured-listing-offer.entity";
import { FeaturedListingCreditsService } from "./featured-listing-credits.service";
import { VehiclePublisherSyncService } from "@/src/contexts/vehicles/services/vehicle-publisher-sync.service";
import { OpsAlertService } from "@/src/contexts/shared/ops-alerts/ops-alert.service";

/**
 * A `processing` claim older than this is considered abandoned (process crash
 * or timeout) and may be re-claimed. Stripe gives up on a delivery after ~20s,
 * so a healthy handler is always far below this threshold.
 */
export const STRIPE_WEBHOOK_STALE_CLAIM_MS = 10 * 60 * 1000;

// Duck-typed on StripeError.type on purpose: keeps `stripe` a type-only import
// here (StripeClient owns the SDK instance).
const isStripeSignatureVerificationError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  (error as { type?: unknown }).type === "StripeSignatureVerificationError";

@HexInjectable()
export class StripeWebhookService {
  private readonly logger = new Logger(StripeWebhookService.name);

  constructor(
    private readonly stripe_client: StripeClient,
    private readonly webhook_event_repository: TypeOrmStripeWebhookEventRepository,
    private readonly subscription_repository: TypeOrmSubscriptionRepository,
    private readonly billing_profile_repository: TypeOrmBillingProfileRepository,
    private readonly plan_repository: TypeOrmSubscriptionPlanRepository,
    private readonly invoice_repository: TypeOrmBillingInvoiceRepository,
    private readonly purchase_repository: TypeOrmOneTimePurchaseRepository,
    private readonly provisioning_service: BillingSubscriptionProvisioningService,
    private readonly billing_notification_mail_service: BillingNotificationMailService,
    @InjectRepository(VehicleEntity)
    private readonly vehicle_repository: Repository<VehicleEntity>,
    @InjectRepository(AssistantCreditPackEntity)
    private readonly pack_repository_entity: Repository<AssistantCreditPackEntity>,
    @InjectRepository(FeaturedListingOfferEntity)
    private readonly offer_repository_entity: Repository<FeaturedListingOfferEntity>,
    private readonly vehicle_search_indexer: VehicleSearchIndexer,
    private readonly assistant_quota_service: AssistantQuotaService,
    private readonly featured_listing_credits_service: FeaturedListingCreditsService,
    private readonly me_session_cache_service: MeSessionCacheService,
    private readonly vehicle_publisher_sync_service: VehiclePublisherSyncService,
    private readonly ops_alert_service: OpsAlertService,
  ) {}

  /**
   * An event is only recorded as `processed` after its handler succeeds. Any
   * handler error marks it `failed` and propagates (HTTP 500) so Stripe
   * redelivers it; the redelivery re-claims the failed row and runs again.
   * Every fulfillment path must therefore be idempotent on retry.
   */
  async handle(payload: Buffer, signature: string | undefined): Promise<{ received: boolean }> {
    if (!signature) {
      throw new BadRequestException("Falta cabecera stripe-signature");
    }

    const event = this.constructEvent(payload, signature);

    const claim = await this.webhook_event_repository.claim(
      event.id,
      event.type,
      STRIPE_WEBHOOK_STALE_CLAIM_MS,
    );

    if (claim.outcome === STRIPE_WEBHOOK_CLAIM_OUTCOME.ALREADY_PROCESSED) {
      return { received: true };
    }

    if (claim.outcome === STRIPE_WEBHOOK_CLAIM_OUTCOME.IN_PROGRESS) {
      // Another delivery is handling it right now. Non-2xx makes Stripe retry
      // later: if that worker fails or crashes the event is not lost.
      throw new ConflictException(
        `Evento Stripe ${event.id} en procesamiento`,
      );
    }

    try {
      await this.dispatch(event);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Fallo procesando evento Stripe ${event.id} (${event.type}), intento ${claim.attempts}: ${message}`,
        error instanceof Error ? error.stack : undefined,
      );
      // Stripe reintenta hasta ~3 días; mientras tanto el usuario puede haber
      // pagado sin recibir lo comprado. Agrupado por tipo + mensaje.
      this.ops_alert_service.notify({
        key: `stripe-webhook:${event.type}:${message}`,
        subject: `Webhook de Stripe fallido: ${event.type}`,
        details: {
          event_id: event.id,
          event_type: event.type,
          attempt: claim.attempts,
          livemode: event.livemode,
        },
        error,
      });
      try {
        await this.webhook_event_repository.markFailed(event.id, message);
      } catch (mark_error) {
        // Stays `processing` and is reclaimed once stale.
        this.logger.error(
          `No se pudo marcar como fallido el evento Stripe ${event.id}`,
          mark_error instanceof Error ? mark_error.stack : String(mark_error),
        );
      }
      throw error;
    }

    await this.webhook_event_repository.markProcessed(event.id);

    return { received: true };
  }

  private constructEvent(payload: Buffer, signature: string): Stripe.Event {
    try {
      return this.stripe_client.constructWebhookEvent(payload, signature);
    } catch (error) {
      if (isStripeSignatureVerificationError(error)) {
        throw new BadRequestException("Firma de webhook Stripe inválida");
      }
      throw error;
    }
  }

  private async dispatch(event: Stripe.Event): Promise<void> {
    switch (event.type) {
      case "checkout.session.completed": {
        await this.handleCheckoutCompleted(event.data.object);
        break;
      }
      case "checkout.session.expired": {
        await this.handleCheckoutExpired(event.data.object);
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated": {
        await this.handleSubscriptionUpdated(event.data.object);
        break;
      }
      case "customer.subscription.deleted": {
        await this.handleSubscriptionDeleted(event.data.object);
        break;
      }
      case "invoice.paid": {
        await this.handleInvoicePaid(event.data.object);
        break;
      }
      case "invoice.payment_failed": {
        await this.handleInvoicePaymentFailed(event.data.object);
        break;
      }
      case "payment_intent.succeeded": {
        await this.handlePaymentIntentSucceeded(event.data.object);
        break;
      }
      default: {
        this.logger.debug(`Evento Stripe ignorado: ${event.type}`);
        break;
      }
    }
  }

  private async handleCheckoutCompleted(session: Stripe.Checkout.Session) {
    if (session.mode === "subscription") {
      const provisioned =
        await this.provisioning_service.provisionFromCheckoutSession(session);
      if (provisioned?.profile_id) {
        await this.me_session_cache_service.invalidateByProfileId(
          provisioned.profile_id,
        );
        await this.vehicle_publisher_sync_service.syncForProfile(
          provisioned.profile_id,
        );
      }
      return;
    }

    const profile_id = session.metadata?.profile_id;
    if (!profile_id) {
      return;
    }

    if (session.mode === "payment") {
      const payment_intent_id =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id ?? null;

      await this.handleOneTimePurchase({
        profile_id,
        plan_id: session.metadata?.plan_id ?? null,
        product_kind: session.metadata?.product_kind ?? null,
        product_id: session.metadata?.product_id ?? null,
        payment_intent_id,
        stripe_checkout_session_id: session.id,
        metadata: session.metadata ?? {},
      });
    }
  }

  private async handleCheckoutExpired(session: Stripe.Checkout.Session) {
    if (session.mode !== "subscription") {
      return;
    }

    const email =
      session.customer_email ??
      session.customer_details?.email ??
      null;

    if (!email) {
      return;
    }

    const plan_id = session.metadata?.plan_id;
    let plan_name: string | null = null;

    if (plan_id) {
      const plan = await this.plan_repository.findOne(plan_id);
      plan_name = plan?.name ?? null;
    }

    await this.billing_notification_mail_service.enqueueCheckoutAbandoned({
      to: email,
      plan_name,
      plans_url: `${envs.FRONTEND_URL}/planes`,
    });
  }

  private async handleSubscriptionUpdated(subscription: Stripe.Subscription) {
    const plan_id = subscription.metadata.plan_id;
    const profile_id = await this.provisioning_service.resolveProfileIdFromSubscription(
      subscription,
    );

    if (!profile_id || !plan_id) {
      return;
    }

    const customer_id =
      typeof subscription.customer === "string"
        ? subscription.customer
        : subscription.customer.id;

    if (!customer_id) {
      return;
    }

    const previous = await this.subscription_repository.findByStripeSubscriptionId(
      subscription.id,
    );

    await this.provisioning_service.syncSubscriptionRecord(
      profile_id,
      plan_id,
      customer_id,
      subscription,
      {
        plan_version_id: subscription.metadata.plan_version_id,
      },
    );

    if (this.provisioning_service.isActiveSubscriptionStatus(subscription.status)) {
      await this.provisioning_service.applyPlanEntitlements(profile_id, plan_id);
      await this.provisioning_service.linkDealershipPlan(
        profile_id,
        plan_id,
        subscription.metadata.dealership_id,
      );
      await this.vehicle_publisher_sync_service.syncForProfile(profile_id);
    }

    // Native PaymentSheet subscriptions are created `incomplete` (or `trialing`
    // when there is nothing to charge) and have no checkout.session.completed, so
    // the welcome email is sent on their first transition to a live status.
    // Checkout subscriptions are excluded: provisionFromCheckoutSession sends it.
    const is_payment_sheet_subscription =
      subscription.metadata.checkout_source === PAYMENT_SHEET_CHECKOUT_SOURCE;
    const first_activation =
      !previous || previous.status === SUBSCRIPTION_STATUS.INCOMPLETE;

    if (
      is_payment_sheet_subscription &&
      first_activation &&
      this.provisioning_service.isActiveSubscriptionStatus(subscription.status)
    ) {
      await this.sendSubscriptionWelcomeEmail(profile_id, plan_id);
    }

    if (previous?.plan_id && previous.plan_id !== plan_id) {
      const profile = await this.billing_profile_repository.findById(profile_id);
      const previous_plan = await this.plan_repository.findOne(previous.plan_id);
      const new_plan = await this.plan_repository.findOne(plan_id);

      if (profile && previous_plan && new_plan) {
        await this.billing_notification_mail_service.enqueueSubscriptionPlanChanged({
          to: profile.email,
          previous_plan_name: previous_plan.name,
          new_plan_name: new_plan.name,
          stripe_customer_id: customer_id,
          stripe_subscription_id: subscription.id,
          new_plan_id: plan_id,
        });
      }
    }

    const cancel_scheduled_now =
      subscription.cancel_at_period_end &&
      !previous?.cancel_at_period_end &&
      subscription.metadata.cancel_scheduled_email_sent !== "true";

    if (cancel_scheduled_now) {
      await this.sendCancelScheduledEmail(profile_id, plan_id, subscription);
    }

    await this.me_session_cache_service.invalidateByProfileId(profile_id);
  }

  private async handleSubscriptionDeleted(subscription: Stripe.Subscription) {
    const profile_id = await this.provisioning_service.resolveProfileIdFromSubscription(
      subscription,
    );

    if (!profile_id) {
      return;
    }

    // An incomplete subscription that never got paid (abandoned PaymentSheet
    // canceled on retry) was never active: nothing to revoke and no "ended" email.
    const previous = await this.subscription_repository.findByStripeSubscriptionId(
      subscription.id,
    );
    if (previous?.status === SUBSCRIPTION_STATUS.INCOMPLETE) {
      this.logger.debug(
        `Suscripción incompleta ${subscription.id} eliminada; se omite el aviso de fin`,
      );
      return;
    }

    await this.provisioning_service.revokePlanEntitlements(profile_id);

    const plan_id = subscription.metadata.plan_id;
    let plan_name = "tu plan";

    if (plan_id) {
      const plan = await this.plan_repository.findOne(plan_id);
      plan_name = plan?.name ?? plan_name;
    }

    const profile = await this.billing_profile_repository.findById(profile_id);
    if (profile) {
      await this.billing_notification_mail_service.enqueueSubscriptionEnded({
        to: profile.email,
        plan_name,
      });
    }

    await this.me_session_cache_service.invalidateByProfileId(profile_id);
  }

  private async handleInvoicePaid(invoice: Stripe.Invoice) {
    const customer_id =
      typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;

    if (!customer_id) {
      return;
    }

    const profile = await this.findProfileByStripeCustomerId(customer_id);
    if (!profile) {
      return;
    }

    await this.invoice_repository.upsert({
      profile_id: profile.id,
      stripe_invoice_id: invoice.id,
      amount_paid_cents: invoice.amount_paid,
      currency: invoice.currency,
      status: BILLING_INVOICE_STATUS.PAID,
      invoice_pdf_url: invoice.invoice_pdf ?? null,
      hosted_invoice_url: invoice.hosted_invoice_url ?? null,
      paid_at: invoice.status_transitions.paid_at
        ? new Date(invoice.status_transitions.paid_at * 1000)
        : new Date(),
    });

    const billing_reason = invoice.billing_reason;
    const is_subscription_invoice =
      billing_reason === "subscription_create" ||
      billing_reason === "subscription_cycle" ||
      billing_reason === "subscription_update";

    if (!is_subscription_invoice || invoice.amount_paid <= 0) {
      return;
    }

    const profile_full = await this.billing_profile_repository.findById(profile.id);
    if (!profile_full?.email) {
      return;
    }

    const active_sub =
      await this.subscription_repository.findActiveByProfileId(profile.id);
    let plan_name = "tu plan";
    if (active_sub?.plan_id) {
      const plan = await this.plan_repository.findOne(active_sub.plan_id);
      plan_name = plan?.name ?? plan_name;
    }

    await this.billing_notification_mail_service.enqueueSubscriptionPaymentReceived({
      to: profile_full.email,
      plan_name,
      amount_paid_cents: invoice.amount_paid,
      currency: invoice.currency,
      is_renewal: billing_reason === "subscription_cycle",
      invoice_url: invoice.hosted_invoice_url ?? invoice.invoice_pdf ?? null,
      stripe_customer_id: customer_id,
      stripe_invoice_id: invoice.id,
    });
  }

  private async handleInvoicePaymentFailed(invoice: Stripe.Invoice) {
    const customer_id =
      typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;

    if (!customer_id) {
      return;
    }

    const profile_record = await this.billing_profile_repository.findByStripeCustomerId(
      customer_id,
    );

    if (!profile_record) {
      return;
    }

    const profile = await this.billing_profile_repository.findById(profile_record.id);
    if (!profile) {
      return;
    }

    await this.invoice_repository.upsert({
      profile_id: profile.id,
      stripe_invoice_id: invoice.id,
      amount_paid_cents: invoice.amount_paid,
      currency: invoice.currency,
      status: BILLING_INVOICE_STATUS.OPEN,
      invoice_pdf_url: invoice.invoice_pdf ?? null,
      hosted_invoice_url: invoice.hosted_invoice_url ?? null,
      paid_at: null,
    });

    // The first invoice of a PaymentSheet subscription failing is a declined card
    // inside the sheet, which the user retries on the spot: no email, no portal.
    if (invoice.billing_reason === "subscription_create") {
      return;
    }

    let plan_name: string | null = null;
    const subscription = await this.subscription_repository.findActiveByProfileId(profile.id);

    if (subscription) {
      plan_name = subscription.plan_name;
    }

    let portal_url: string | null = null;
    if (profile.stripe_customer_id) {
      try {
        portal_url = await this.stripe_client.createPortalSession(profile.stripe_customer_id);
      } catch (error) {
        this.logger.warn(
          `No se pudo generar portal para aviso de pago fallido (${profile.id})`,
          error instanceof Error ? error.message : String(error),
        );
      }
    }

    await this.billing_notification_mail_service.enqueueSubscriptionPaymentFailed({
      to: profile.email,
      plan_name,
      portal_url,
    });
  }

  private async handlePaymentIntentSucceeded(payment_intent: Stripe.PaymentIntent) {
    const profile_id = payment_intent.metadata.profile_id;
    if (!profile_id) {
      return;
    }

    const product_kind = payment_intent.metadata.product_kind;
    const product_id = payment_intent.metadata.product_id;
    const plan_id = payment_intent.metadata.plan_id;

    if (!product_id && !plan_id) {
      return;
    }

    await this.handleOneTimePurchase({
      profile_id,
      plan_id,
      product_kind,
      product_id,
      payment_intent_id: payment_intent.id,
      metadata: payment_intent.metadata,
    });
  }

  private async handleOneTimePurchase(params: {
    profile_id: string;
    plan_id?: string | null;
    product_kind?: string | null;
    product_id?: string | null;
    payment_intent_id: string | null;
    stripe_checkout_session_id?: string | null;
    metadata: Record<string, unknown>;
  }) {
    const {
      profile_id,
      plan_id,
      product_kind,
      product_id,
      payment_intent_id,
      stripe_checkout_session_id,
      metadata,
    } = params;

    const purchase = {
      profile_id,
      plan_id: plan_id ?? null,
      product_kind: product_kind ?? null,
      product_id: product_id ?? null,
      status: ONE_TIME_PURCHASE_STATUS.COMPLETED,
      metadata,
    };

    let purchase_id_without_payment_intent: string | null = null;

    if (payment_intent_id) {
      // The unique index on stripe_payment_intent_id makes the claim atomic.
      // A lost claim only re-applies when the previous attempt did not finish
      // (effect_applied missing), so a failed fulfillment can still be retried.
      const claimed = await this.purchase_repository.claim({
        ...purchase,
        stripe_payment_intent_id: payment_intent_id,
      });

      if (!claimed) {
        const existing =
          await this.purchase_repository.findByStripePaymentIntentId(
            payment_intent_id,
          );
        if (existing?.metadata.effect_applied === true) {
          return;
        }
      }
    } else if (stripe_checkout_session_id) {
      // No PaymentIntent (e.g. 100% discounted Checkout): key the purchase by
      // session id so a retried webhook neither duplicates the row nor
      // re-applies the effect. The event claim already serializes deliveries
      // of this event, so a non-atomic lookup is enough here.
      const existing =
        await this.purchase_repository.findByStripeCheckoutSessionId(
          stripe_checkout_session_id,
        );
      if (existing?.metadata.effect_applied === true) {
        return;
      }

      purchase_id_without_payment_intent =
        existing?.id ??
        (await this.purchase_repository.create({
          ...purchase,
          metadata: { ...metadata, stripe_checkout_session_id },
          stripe_payment_intent_id: null,
        }));
    } else {
      await this.purchase_repository.create({
        ...purchase,
        stripe_payment_intent_id: null,
      });
    }

    await this.applyOneTimeEffect({
      profile_id,
      plan_id: plan_id ?? null,
      product_kind: product_kind ?? null,
      product_id: product_id ?? null,
      stripe_checkout_session_id: stripe_checkout_session_id ?? null,
      metadata,
    });

    if (payment_intent_id) {
      await this.purchase_repository.markEffectApplied(payment_intent_id);
    } else if (purchase_id_without_payment_intent) {
      await this.purchase_repository.markEffectAppliedById(
        purchase_id_without_payment_intent,
      );
    }

    await this.me_session_cache_service.invalidateByProfileId(profile_id);
  }

  private async sendSubscriptionWelcomeEmail(profile_id: string, plan_id: string) {
    const profile = await this.billing_profile_repository.findById(profile_id);
    const plan = await this.plan_repository.findOne(plan_id);

    if (!profile || !plan) {
      return;
    }

    await this.billing_notification_mail_service.enqueueSubscriptionWelcome({
      to: profile.email,
      plan_name: plan.name,
      is_new_guest_user: false,
    });
  }

  private async sendCancelScheduledEmail(
    profile_id: string,
    plan_id: string,
    subscription: Stripe.Subscription,
  ) {
    const profile = await this.billing_profile_repository.findById(profile_id);
    const plan = await this.plan_repository.findOne(plan_id);

    if (!profile || !plan) {
      return;
    }

    const first_item = subscription.items.data[0];
    const period_end = first_item.current_period_end
      ? new Date(first_item.current_period_end * 1000).toLocaleDateString("es-ES", {
          dateStyle: "long",
        })
      : "el final del periodo actual";

    let portal_url = `${envs.FRONTEND_URL}/usuario/monetizacion`;

    if (profile.stripe_customer_id) {
      try {
        portal_url = await this.stripe_client.createPortalSession(profile.stripe_customer_id);
      } catch (error) {
        this.logger.warn(
          `No se pudo generar portal para cancelación programada (${profile_id})`,
          error instanceof Error ? error.message : String(error),
        );
      }
    }

    await this.billing_notification_mail_service.enqueueSubscriptionCancelScheduled({
      to: profile.email,
      plan_name: plan.name,
      period_end,
      portal_url,
    });

    await this.stripe_client.updateSubscriptionMetadata(subscription.id, {
      cancel_scheduled_email_sent: "true",
    });
  }

  private async applyOneTimeEffect(params: {
    profile_id: string;
    plan_id?: string | null;
    product_kind?: string | null;
    product_id?: string | null;
    stripe_checkout_session_id?: string | null;
    metadata: Record<string, unknown>;
  }) {
    const {
      profile_id,
      plan_id,
      product_kind,
      product_id,
      stripe_checkout_session_id,
      metadata,
    } = params;

    if (
      product_kind === ONE_TIME_PRODUCT_KIND.ASSISTANT_CREDIT_PACK &&
      product_id
    ) {
      const pack = await this.pack_repository_entity.findOne({
        where: { id: product_id },
      });
      if (!pack || pack.credits_quantity <= 0) {
        this.logger.warn(
          `Pack ${product_id} de consultas no válido para fulfillment`,
        );
        return;
      }

      await this.assistant_quota_service.addPurchasedCredits(
        profile_id,
        pack.credits_quantity,
      );
      return;
    }

    if (
      product_kind === ONE_TIME_PRODUCT_KIND.FEATURED_LISTING_OFFER &&
      product_id
    ) {
      const offer = await this.offer_repository_entity.findOne({
        where: { id: product_id },
      });
      if (!offer || offer.duration_days <= 0) {
        this.logger.warn(
          `Oferta ${product_id} de destacar no válida para fulfillment`,
        );
        return;
      }

      await this.applyFeaturedListingEffect({
        profile_id,
        metadata,
        duration_days: offer.duration_days,
        boost_weight: offer.boost_weight,
        offer_id: offer.id,
        stripe_checkout_session_id: stripe_checkout_session_id ?? null,
      });
      return;
    }

    // Legacy: subscription_plans one_time + effect_config
    if (!plan_id) {
      return;
    }

    const plan = await this.plan_repository.findOne(plan_id);
    if (!plan) {
      return;
    }

    const effect_config = (plan.effect_config) as {
      type?: string;
      credits?: number;
    };
    const effect_type = effect_config.type;

    if (effect_type === "assistant_credits") {
      const credits = effect_config.credits;
      if (!credits || credits <= 0) {
        this.logger.warn(
          `Plan ${plan_id} con assistant_credits sin créditos válidos`,
        );
        return;
      }

      await this.assistant_quota_service.addPurchasedCredits(profile_id, credits);
      return;
    }

    if (effect_type === "feature_vehicle") {
      await this.applyFeaturedListingEffect({
        profile_id,
        metadata,
        duration_days: Math.round(FEATURED_DURATION_MS / (24 * 60 * 60 * 1000)),
        boost_weight: 50,
        offer_id: null,
        stripe_checkout_session_id: stripe_checkout_session_id ?? null,
      });
    }
  }

  private async applyFeaturedListingEffect(params: {
    profile_id: string;
    metadata: Record<string, unknown>;
    duration_days: number;
    boost_weight: number;
    offer_id?: string | null;
    stripe_checkout_session_id?: string | null;
  }) {
    const vehicle_id = params.metadata.vehicle_id;
    const has_vehicle_id = typeof vehicle_id === "string" && vehicle_id.length > 0;

    if (!has_vehicle_id) {
      await this.featured_listing_credits_service.addCredit({
        profile_id: params.profile_id,
        offer_id: params.offer_id ?? null,
        duration_days: params.duration_days,
        boost_weight: params.boost_weight,
        stripe_checkout_session_id: params.stripe_checkout_session_id ?? null,
      });
      return;
    }

    const existing = await this.vehicle_repository.findOne({
      where: { id: vehicle_id },
      relations: { profile: true },
    });

    if (!existing || existing.profile.id !== params.profile_id) {
      return;
    }

    const now = new Date();
    const featured_expires_at = new Date(
      now.getTime() + params.duration_days * 24 * 60 * 60 * 1000,
    );

    const preloaded = await this.vehicle_repository.preload({
      id: vehicle_id,
      is_featured: true,
      featured_expires_at,
      featured_boost_weight: params.boost_weight,
    });

    if (!preloaded) {
      return;
    }

    await this.vehicle_repository.save(preloaded);
    await this.vehicle_search_indexer.syncVehicle(vehicle_id, preloaded.status);

    const profile = await this.billing_profile_repository.findById(
      params.profile_id,
    );
    if (profile?.email) {
      await this.billing_notification_mail_service.enqueueFeaturedPurchased({
        to: profile.email,
        vehicle_title: existing.license_plate
          ? `Anuncio ${existing.license_plate}`
          : "tu anuncio",
        featured_expires_at,
        vehicle_id,
        publisher_type: existing.publisher_type,
      });
    }
  }

  private async findProfileByStripeCustomerId(customer_id: string) {
    return this.billing_profile_repository.findByStripeCustomerId(customer_id);
  }
}
