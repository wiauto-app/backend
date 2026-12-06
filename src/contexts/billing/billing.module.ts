import { Module, forwardRef } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { TypeOrmModule } from "@nestjs/typeorm";

import { AlertsModule } from "@/src/contexts/alerts/alerts.module";
import { AssistantModule } from "@/src/contexts/assistant/assistant.module";
import { MeSessionCacheModule } from "@/src/contexts/auth/me-session-cache.module";
import { ProfileModule } from "@/src/contexts/profiles/profile.module";
import { ProfileEntity } from "@/src/contexts/profiles/entities/profile.entity";
import { User } from "@/src/contexts/users/entities/user.entity";
import { VehicleEntity } from "@/src/contexts/vehicles/entities/vehicle.entity";
import { DealershipEntity } from "@/src/contexts/dealership/entities/dealership.entity";
import { DealershipMembersEntity } from "@/src/contexts/dealership/entities/dealership-members.entity";
import { DealershipModule } from "@/src/contexts/dealership/dealership.module";
import { VehiclesModule } from "@/src/contexts/vehicles/vehicles.module";
import { VehicleSearchModule } from "@/src/contexts/vehicles/search/vehicle-search.module";
import { VehiclePublisherSyncModule } from "@/src/contexts/vehicles/vehicle-publisher-sync.module";

import {
  BillingPlansService,
  BillingCheckoutService,
} from "./services/billing-plans.service";
import { BillingSubscriptionProvisioningService } from "./services/billing-subscription-provisioning.service";
import { EntitlementsService } from "./services/entitlements.service";
import { PlanVersionsService } from "./services/plan-versions.service";
import { SubscriptionOverridesService } from "./services/subscription-overrides.service";
import { PlanLeadRequestsService } from "./services/plan-lead-requests.service";
import { PlanContactLeadsService } from "./services/plan-contact-leads.service";
import { StripeWebhookService } from "./services/stripe-webhook.service";
import {
  TypeOrmBillingInvoiceRepository,
  TypeOrmBillingProfileRepository,
  TypeOrmOneTimePurchaseRepository,
  TypeOrmStripeWebhookEventRepository,
} from "./repositories/typeorm.billing-support-repositories";
import { TypeOrmSubscriptionPlanRepository } from "./repositories/typeorm.subscription-plan-repository";
import { TypeOrmSubscriptionRepository } from "./repositories/typeorm.subscription-repository";
import { TypeOrmPlanLeadRequestRepository } from "./repositories/typeorm.plan-lead-request-repository";
import { BillingPlansAdminController } from "./api/admin/billing-plans/billing-plans-admin.controller";
import { BillingSubscriptionsAdminController } from "./api/admin/billing-subscriptions/billing-subscriptions-admin.controller";
import { DiscountCouponsAdminController } from "./api/admin/discount-coupons/discount-coupons-admin.controller";
import { PlanLeadRequestsAdminController } from "./api/admin/plan-lead-requests/plan-lead-requests-admin.controller";
import { PlanContactLeadsAdminController } from "./api/admin/plan-contact-leads/plan-contact-leads-admin.controller";
import { PlanVersionsAdminController } from "./api/admin/plan-versions/plan-versions-admin.controller";
import { CreatePlanLeadRequestController } from "./api/public/create-plan-lead-request/create-plan-lead-request.controller";
import { CreatePlanContactLeadController } from "./api/public/create-plan-contact-lead/create-plan-contact-lead.controller";
import { CreatePublicSubscriptionCheckoutController } from "./api/public/create-subscription-checkout/create-public-subscription-checkout.controller";
import { FindPublicPlansCatalogController } from "./api/public/find-public-plans-catalog/find-public-plans-catalog.controller";
import { CreateBillingPortalController } from "./api/user/create-billing-portal/create-billing-portal.controller";
import { CreateOneTimeCheckoutController } from "./api/user/create-one-time-checkout/create-one-time-checkout.controller";
import { CreateSubscriptionCheckoutController } from "./api/user/create-subscription-checkout/create-subscription-checkout.controller";
import { CreateSubscriptionPaymentSheetController } from "./api/user/create-subscription-payment-sheet/create-subscription-payment-sheet.controller";
import { CreateFeaturedListingPaymentSheetController } from "./api/user/create-featured-listing-payment-sheet/create-featured-listing-payment-sheet.controller";
import { FindBillingCatalogController } from "./api/user/find-billing-catalog/find-billing-catalog.controller";
import { FindBillingInvoicesController } from "./api/user/find-billing-invoices/find-billing-invoices.controller";
import { GetBillingMeController } from "./api/user/get-billing-me/get-billing-me.controller";
import { StripeWebhookController } from "./api/user/stripe-webhook/stripe-webhook.controller";
import { BillingInvoiceEntity } from "./entities/billing-invoice.entity";
import { DiscountCouponEntity } from "./entities/discount-coupon.entity";
import { OneTimePurchaseEntity } from "./entities/one-time-purchase.entity";
import { PlanFeatureEntity } from "./entities/plan-feature.entity";
import { StripeWebhookEventEntity } from "./entities/stripe-webhook-event.entity";
import { SubscriptionEntity } from "./entities/subscription.entity";
import { SubscriptionPlanPriceEntity } from "./entities/subscription-plan-price.entity";
import { SubscriptionPlanEntity } from "./entities/subscription-plan.entity";
import { PlanLeadRequestEntity } from "./entities/plan-lead-request.entity";
import { PlanContactLeadEntity } from "./entities/plan-contact-lead.entity";
import { PlanVersionEntity } from "./entities/plan-version.entity";
import { PlanEntitlementEntity } from "./entities/plan-entitlement.entity";
import { SubscriptionEntitlementOverrideEntity } from "./entities/subscription-entitlement-override.entity";
import { SubscriptionUsageEntity } from "./entities/subscription-usage.entity";
import { AssistantCreditPackEntity } from "./entities/assistant-credit-pack.entity";
import { FeaturedListingOfferEntity } from "./entities/featured-listing-offer.entity";
import { FeaturedListingCreditEntity } from "./entities/featured-listing-credit.entity";
import { PlanLeadRequestNotificationMailService } from "./services/plan-lead-request-notification-mail.service";
import { BillingNotificationMailService } from "./services/billing-notification-mail.service";
import { DiscountCouponsService } from "./services/discount-coupons.service";
import { AssistantCreditPacksService } from "./services/assistant-credit-packs.service";
import { FeaturedListingOffersService } from "./services/featured-listing-offers.service";
import { FeaturedListingCreditsService } from "./services/featured-listing-credits.service";
import { StripeClient } from "./clients/stripe.client";
import { SubscriptionGuard } from "./guards/subscription.guard";
import { EntitlementGuard } from "./guards/entitlement.guard";
import { AssistantCreditPacksAdminController } from "./api/admin/assistant-credit-packs/assistant-credit-packs-admin.controller";
import { FeaturedListingOffersAdminController } from "./api/admin/featured-listing-offers/featured-listing-offers-admin.controller";
import { FindAssistantCreditPacksCatalogController } from "./api/user/find-assistant-credit-packs-catalog/find-assistant-credit-packs-catalog.controller";
import { FindFeaturedListingOffersCatalogController } from "./api/user/find-featured-listing-offers-catalog/find-featured-listing-offers-catalog.controller";
import { PlanAccessGrantEntity } from "./entities/plan-access-grant.entity";
import { PlanAccessGrantUsageEntity } from "./entities/plan-access-grant-usage.entity";
import { ProfessionalAccountEntity } from "./entities/professional-account.entity";
import { PlanAccessGrantsService } from "./services/plan-access-grants.service";
import { PlanAccessGrantsAdminController } from "./api/admin/plan-access-grants/plan-access-grants-admin.controller";
import {
  PlanAccessGrantExpiryBootstrapService,
  PlanAccessGrantExpiryProcessor,
} from "./queues/plan-access-grant-expiry.processor";
import { PLAN_ACCESS_GRANT_EXPIRY_QUEUE } from "./queues/plan-access-grant-expiry.queue.constants";
import { backgroundJobProviders } from "@/src/common/app-role";

@Module({
  imports: [
    forwardRef(() => AssistantModule),
    // AlertsModule -> VehiclesModule -> BillingModule: ciclo, de ahí el forwardRef.
    forwardRef(() => AlertsModule),
    ProfileModule,
    MeSessionCacheModule,
    BullModule.registerQueue({ name: PLAN_ACCESS_GRANT_EXPIRY_QUEUE }),
    TypeOrmModule.forFeature([
      SubscriptionPlanEntity,
      SubscriptionPlanPriceEntity,
      PlanFeatureEntity,
      PlanVersionEntity,
      PlanEntitlementEntity,
      SubscriptionEntitlementOverrideEntity,
      SubscriptionUsageEntity,
      SubscriptionEntity,
      OneTimePurchaseEntity,
      BillingInvoiceEntity,
      StripeWebhookEventEntity,
      DiscountCouponEntity,
      AssistantCreditPackEntity,
      FeaturedListingOfferEntity,
      FeaturedListingCreditEntity,
      ProfileEntity,
      User,
      VehicleEntity,
      DealershipEntity,
      DealershipMembersEntity,
      PlanLeadRequestEntity,
      PlanContactLeadEntity,
      PlanAccessGrantEntity,
      PlanAccessGrantUsageEntity,
      ProfessionalAccountEntity,
    ]),
    forwardRef(() => VehiclesModule),
    forwardRef(() => DealershipModule),
    VehicleSearchModule,
    VehiclePublisherSyncModule,
  ],
  controllers: [
    FindPublicPlansCatalogController,
    CreatePlanLeadRequestController,
    CreatePlanContactLeadController,
    CreatePublicSubscriptionCheckoutController,
    // Must register before BillingPlansAdminController so GET /plans/catalog
    // is not captured by GET /plans/:id (ParseUUIDPipe rejects "catalog").
    FindBillingCatalogController,
    FindAssistantCreditPacksCatalogController,
    FindFeaturedListingOffersCatalogController,
    PlanVersionsAdminController,
    BillingPlansAdminController,
    AssistantCreditPacksAdminController,
    FeaturedListingOffersAdminController,
    DiscountCouponsAdminController,
    BillingSubscriptionsAdminController,
    PlanLeadRequestsAdminController,
    PlanContactLeadsAdminController,
    PlanAccessGrantsAdminController,
    GetBillingMeController,
    CreateSubscriptionCheckoutController,
    CreateSubscriptionPaymentSheetController,
    CreateFeaturedListingPaymentSheetController,
    CreateOneTimeCheckoutController,
    CreateBillingPortalController,
    FindBillingInvoicesController,
    StripeWebhookController,
  ],
  providers: [
    BillingPlansService,
    BillingCheckoutService,
    BillingSubscriptionProvisioningService,
    EntitlementsService,
    PlanVersionsService,
    SubscriptionOverridesService,
    DiscountCouponsService,
    AssistantCreditPacksService,
    FeaturedListingOffersService,
    FeaturedListingCreditsService,
    PlanLeadRequestsService,
    PlanContactLeadsService,
    PlanAccessGrantsService,
    PlanLeadRequestNotificationMailService,
    BillingNotificationMailService,
    StripeWebhookService,
    StripeClient,
    SubscriptionGuard,
    EntitlementGuard,
    TypeOrmSubscriptionPlanRepository,
    TypeOrmSubscriptionRepository,
    TypeOrmBillingInvoiceRepository,
    TypeOrmOneTimePurchaseRepository,
    TypeOrmStripeWebhookEventRepository,
    TypeOrmBillingProfileRepository,
    TypeOrmPlanLeadRequestRepository,
    // Procesadores y jobs repetibles: solo en worker/all, nunca en la API
    ...backgroundJobProviders([
      PlanAccessGrantExpiryProcessor,
      PlanAccessGrantExpiryBootstrapService,
    ]),
  ],
  exports: [
    EntitlementsService,
    FeaturedListingCreditsService,
    SubscriptionGuard,
    EntitlementGuard,
    TypeOrmSubscriptionPlanRepository,
    TypeOrmSubscriptionRepository,
    StripeClient,
    BillingNotificationMailService,
    BillingSubscriptionProvisioningService,
  ],
})
export class BillingModule {}
