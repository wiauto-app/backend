import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { TypeOrmModule } from "@nestjs/typeorm";
import { CacheModule } from '@nestjs/cache-manager';
import KeyvRedis from '@keyv/redis';
import { HealthModule } from "@/app/health/health.module";
import { UserModule } from "@/contexts/users/user.module";
import { LoggerModule } from "@/shared/logger/logger.module";
import * as admin from "firebase-admin";
import { typeOrmConfig } from "../database/data-source";
import { AuthModule } from "../contexts/auth/auth.module";
import { ProfileModule } from "../contexts/profiles/profile.module";
import { VehiclesModule } from "../contexts/vehicles/vehicles.module";
import { LeadsModule } from "../contexts/vehicles/modules/leads.module";
import { SharesModule } from "../contexts/vehicles/modules/shares.module";
import { ContactClicksModule } from "../contexts/vehicles/modules/contact-clicks.module";
import { ViewsModule } from "../contexts/vehicles/modules/views.module";
import { ImpressionsModule } from "../contexts/vehicles/modules/impressions.module";
import { VehicleListsModule } from "../contexts/vehicles/modules/vehicle-lists.module";
import { VehicleEngagementModule } from "../contexts/vehicles/vehicle-engagement/vehicle-engagement.module";
import { MailModule } from "../contexts/shared/mail/mail.module";
import { OpsAlertsModule } from "../contexts/shared/ops-alerts/ops-alerts.module";
import { PdfExportModule } from "../contexts/shared/pdf-export/pdf-export.module";
import { TwoFactorAuthModule } from "../contexts/2fa/2fa.module";
import { BullModule } from "@nestjs/bullmq";
import { envs } from "../common/envs";
import { resolveClientIp } from "../common/client-ip";
import { skipUnlessOptedIn } from "../common/antispam/opt-in-throttle.decorator";
import { THROTTLER_NAME } from "../common/antispam/throttler-names";
import { ThrottlerModule } from "@nestjs/throttler";
import type { Request } from "express";
import { FileModule } from "../contexts/shared/file/file.module";
import { DealershipModule } from "../contexts/dealership/dealership.module";
import { DealershipReviewsModule } from "../contexts/dealership/modules/dealership-reviews.module";
import { ChatModule } from "../contexts/chat/modules/chat.module";
import { ReportCategoriesModule } from "../contexts/reports/modules/report-categories.module";
import { ReportsModule } from "../contexts/reports/modules/reports.module";
import { TicketCategoriesModule } from "../contexts/support/modules/ticket-categories.module";
import { TicketsModule } from "../contexts/support/modules/tickets.module";
import { AlertsModule } from "../contexts/alerts/alerts.module";
import { LocationsModule } from "../contexts/locations/locations.module";
import { BillingModule } from "../contexts/billing/billing.module";
import { AssistantModule } from "../contexts/assistant/assistant.module";
import { FinancingModule } from "../contexts/financing/financing.module";
import { AppraisalRequestsModule } from "../contexts/vehicles/appraisal-requests/appraisal-requests.module";
import { AdminDashboardModule } from "../contexts/admin/dashboard/admin-dashboard.module";
import { SystemLogsModule } from "../contexts/admin/system-logs/system-logs.module";
import { NewsletterModule } from "../contexts/newsletter/newsletter.module";
import { StrapiWebhookModule } from "../contexts/strapi/strapi-webhook.module";
import { ProfileDevicesModule } from "../contexts/profile_devices/profile-devices.module";
import { UserBlocksModule } from "../contexts/user-blocks/user-blocks.module";
import { GenericLeadsModule } from "../contexts/leads/leads.module";
import { LeadAssistantModule } from "../contexts/lead-assistant/lead-assistant.module";
import { ProactiveAlertsModule } from "../contexts/proactive-alerts/proactive-alerts.module";
import { ReferralsModule } from "../contexts/referrals/referrals.module";
import { AnalyticsModule } from "../contexts/analytics/analytics.module";
import { VehicleDraftsModule } from "../contexts/vehicle-drafts/vehicle-drafts.module";
import { CatalogReadCacheModule } from "../contexts/shared/cache/catalog-read-cache.module";

@Module({
  imports: [
    TypeOrmModule.forRoot(typeOrmConfig),
    CatalogReadCacheModule,
    ConfigModule.forRoot({ isGlobal: true, cache: true }),
    LoggerModule,
    HealthModule,
    UserModule,
    AuthModule,
    ProfileModule,
    VehiclesModule,
    LeadsModule,
    SharesModule,
    ContactClicksModule,
    ViewsModule,
    ImpressionsModule,
    VehicleListsModule,
    VehicleEngagementModule,
    MailModule,
    OpsAlertsModule,
    PdfExportModule,
    TwoFactorAuthModule,
    FileModule,
    DealershipModule,
    DealershipReviewsModule,
    ChatModule,
    TicketCategoriesModule,
    TicketsModule,
    ReportCategoriesModule,
    ReportsModule,
    AlertsModule,
    LocationsModule,
    BillingModule,
    AssistantModule,
    FinancingModule,
    AppraisalRequestsModule,
    AdminDashboardModule,
    SystemLogsModule,
    NewsletterModule,
    StrapiWebhookModule,
    ProfileDevicesModule,
    UserBlocksModule,
    GenericLeadsModule,
    LeadAssistantModule,
    ProactiveAlertsModule,
    ReferralsModule,
    AnalyticsModule,
    VehicleDraftsModule,
    ThrottlerModule.forRoot({
      // IP real (trust proxy / CLIENT_IP_HEADER) en vez de la del proxy o LB
      getTracker: req => resolveClientIp(req as Request),
      throttlers: [
        {
          name: "vehicle-ai",
          ttl: envs.VEHICLE_AI_THROTTLE_TTL_MS,
          limit: envs.VEHICLE_AI_THROTTLE_LIMIT,
        },
        {
          name: "ai-search-filters",
          ttl: envs.AI_SEARCH_FILTERS_THROTTLE_TTL_MS,
          limit: envs.AI_SEARCH_FILTERS_THROTTLE_LIMIT,
        },
        {
          name: "support-tickets",
          ttl: envs.SUPPORT_TICKETS_THROTTLE_TTL_MS,
          limit: envs.SUPPORT_TICKETS_THROTTLE_LIMIT,
        },
        {
          name: "vehicle-identification",
          ttl: envs.VEHICLE_IDENTIFICATION_THROTTLE_TTL_MS,
          limit: envs.VEHICLE_IDENTIFICATION_THROTTLE_LIMIT,
        },
        {
          name: "guest-temp-upload",
          ttl: envs.GUEST_TEMP_UPLOAD_THROTTLE_TTL_MS,
          limit: envs.GUEST_TEMP_UPLOAD_THROTTLE_LIMIT,
          // Solo limita a invitados: los usuarios autenticados no cuentan
          skipIf: context =>
            Boolean(context.switchToHttp().getRequest<Request>().user),
        },
        {
          // Formulario de publicación de invitados: endpoints con coste LLM
          name: "guest-publish-ai",
          ttl: envs.GUEST_PUBLISH_AI_THROTTLE_TTL_MS,
          limit: envs.GUEST_PUBLISH_AI_THROTTLE_LIMIT,
          skipIf: context =>
            Boolean(context.switchToHttp().getRequest<Request>().user),
        },
        {
          // Formulario de publicación de invitados: ficha técnica por versión
          name: "guest-publish-lookup",
          ttl: envs.GUEST_PUBLISH_LOOKUP_THROTTLE_TTL_MS,
          limit: envs.GUEST_PUBLISH_LOOKUP_THROTTLE_LIMIT,
          skipIf: context =>
            Boolean(context.switchToHttp().getRequest<Request>().user),
        },
        {
          // Antispam formularios públicos de leads; opt-in con @OptInThrottle
          name: THROTTLER_NAME.PUBLIC_LEADS,
          ttl: envs.PUBLIC_LEADS_THROTTLE_TTL_MS,
          limit: envs.PUBLIC_LEADS_THROTTLE_LIMIT,
          skipIf: skipUnlessOptedIn(THROTTLER_NAME.PUBLIC_LEADS),
        },
        {
          // Antispam alta en newsletter; opt-in con @OptInThrottle
          name: THROTTLER_NAME.NEWSLETTER_SUBSCRIBE,
          ttl: envs.NEWSLETTER_SUBSCRIBE_THROTTLE_TTL_MS,
          limit: envs.NEWSLETTER_SUBSCRIBE_THROTTLE_LIMIT,
          skipIf: skipUnlessOptedIn(THROTTLER_NAME.NEWSLETTER_SUBSCRIBE),
        },
        {
          // Vista previa de dirección (Google Geocoding); opt-in con @OptInThrottle
          name: THROTTLER_NAME.REVERSE_GEOCODE,
          ttl: envs.REVERSE_GEOCODE_THROTTLE_TTL_MS,
          limit: envs.REVERSE_GEOCODE_THROTTLE_LIMIT,
          skipIf: skipUnlessOptedIn(THROTTLER_NAME.REVERSE_GEOCODE),
        },
      ],
    }),
    CacheModule.registerAsync({
      isGlobal: true,
      useFactory: () => {
        return {
          stores: [
            new KeyvRedis(envs.REDIS_URL),
          ],
        };
      },
    }),
    BullModule.forRoot({
      connection: {
        url: envs.REDIS_URL,
      },
      defaultJobOptions: {
        removeOnComplete: 10,
        removeOnFail: 1,
        attempts: 1,
      },
    }),
  ],
})
export class AppModule {

  constructor() {
    admin.initializeApp({
      credential: admin.cert({
        projectId: envs.FIREBASE_PROJECT_ID,
        clientEmail: envs.FIREBASE_CLIENT_EMAIL,
        privateKey: envs.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
      }),
    });
  }
}
