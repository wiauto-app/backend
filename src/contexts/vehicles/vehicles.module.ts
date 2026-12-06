import { AnalyticsModule } from "@/src/contexts/analytics/analytics.module";
import { ProfileModule } from "@/src/contexts/profiles/profile.module";
import { AlertsModule } from "@/src/contexts/alerts/alerts.module";
import { FinancingModule } from "@/src/contexts/financing/financing.module";
import { BillingModule } from "@/src/contexts/billing/billing.module";
import { VehicleCreationGuard } from "./guards/vehicleCreation.guard";
import { VehicleOwnerGuard } from "./guards/vehicle-owner.guard";
import { Module, forwardRef } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { CreateVehicleController } from "./api/v1/create-vehicle/create-vehicle.controller";
import { CreateVehicleService } from "./api/v1/create-vehicle/create-vehicle.service";
import { VehicleEntity } from "./entities/vehicle.entity";
import { VehicleTypeEntity } from "./entities/vehicle-type.entity";
import { ColorEntity } from "./entities/color.entity";
import { ServiceEntity } from "./entities/service.entity";
import { DgtLabelEntity } from "./entities/dgt-label.entity";
import { WarrantyTypeEntity } from "./entities/warranty-type.entity";
import { TractionEntity } from "./entities/traction.entity";
import { CuotaEntity } from "./entities/cuota.entity";
import { CategoryEntity } from "./entities/category.entity";
import { TypeOrmModule } from "@nestjs/typeorm";
import { TypeOrmVehicleRepository } from "./repositories/typeorm.vehicle-repository";
import { FindVehicleController } from "./api/v1/find-vehicle/find-vehicle.controller";
import { FindVehicleByRefController } from "./api/v1/find-vehicle-by-ref/find-vehicle-by-ref.controller";
import { UpdateVehicleController } from "./api/v1/update-vehicle/update-vehicle.controller";

import { FileModule } from "../shared/file/file.module";
import { ImageValidationPipe } from "../shared/file/pipes/image-validation.pipe";
import { VehicleImagesModule } from "./vehicle-images/vehicle-images.module";
import { VehicleVideosModule } from "./vehicle-videos/vehicle-videos.module";
import { VehiclePricesModule } from "./vehicle-prices/vehicle-prices.module";
import { FeaturesEntity } from "./entities/features.entity";
import { FindAllVehiclesController } from "./api/v1/find-all-vehicles/find-all-vehicles.controller";
import { VehicleTypesModule } from "./modules/vehicle-types.module";
import { ColorsModule } from "./modules/colors.module";
import { ServicesModule } from "./modules/services.module";
import { DgtLabelsModule } from "./modules/dgt-labels.module";
import { WarrantyTypesModule } from "./modules/warranty-types.module";
import { TractionsModule } from "./modules/tractions.module";
import { CuotasModule } from "./modules/cuotas.module";
import { CategoriesModule } from "./modules/categories.module";
import { FeaturesModule } from "./modules/features.module";
import { CatalogModule } from "./catalog/catalog.module";
import { FindSimilarVehiclesController } from "./api/v1/find-similar-vehicles/find-similar-vehicles.controller";
import { RemoveVehicleController } from "./api/v1/remove-vehicle/remove-vehicle.controller";
import { FindOwnerVehiclesController } from "./api/v1/find-owner-vehicles/find-owner-vehicles.controller";
import { GetVehicleReportController } from "./api/v1/get-vehicle-report/get-vehicle-report.controller";
import { GetVehicleInsightsController } from "./api/v1/get-vehicle-insights/get-vehicle-insights.controller";
import { DuplicateVehicleController } from "./api/v1/duplicate-vehicle/duplicate-vehicle.controller";
import { FeatureVehicleController } from "./api/v1/feature-vehicle/feature-vehicle.controller";
import { RedeemFeaturedCreditController } from "./api/v1/redeem-featured-credit/redeem-featured-credit.controller";
import { RenewVehicleController } from "./api/v1/renew-vehicle/renew-vehicle.controller";
import { ScheduleVehicleController } from "./api/v1/schedule-vehicle/schedule-vehicle.controller";
import { UpdateOwnerVehicleStatusController } from "./api/v1/update-owner-vehicle-status/update-owner-vehicle-status.controller";
import { TypeOrmVehicleAnalyticsRepository } from "./repositories/typeorm.vehicle-analytics-repository";
import { SCHEDULED_VEHICLE_PUBLISH_QUEUE } from "./queues/scheduled-vehicle-publish.queue.constants";
import { ScheduledVehiclePublishProcessor } from "./queues/scheduled-vehicle-publish.processor";
import { ScheduledVehiclePublishBootstrapService } from "./queues/scheduled-vehicle-publish-bootstrap.service";
import { FEATURED_VEHICLE_EXPIRY_QUEUE } from "./queues/featured-vehicle-expiry.queue.constants";
import { FeaturedVehicleExpiryProcessor } from "./queues/featured-vehicle-expiry.processor";
import { FeaturedVehicleExpiryBootstrapService } from "./queues/featured-vehicle-expiry-bootstrap.service";
import { VEHICLE_LISTING_EXPIRY_QUEUE } from "./queues/vehicle-listing-expiry.queue.constants";
import { VehicleListingExpiryProcessor } from "./queues/vehicle-listing-expiry.processor";
import { VehicleListingExpiryScheduler } from "./queues/vehicle-listing-expiry.scheduler";
import { PendingVehicleCreationProcessor } from "./queues/pending-vehicle-creation.processor";
import { PENDING_VEHICLE_CREATION_QUEUE } from "./queues/pending-vehicle-creation.queue.constants";
import { VehiclePostCommitProcessor } from "./queues/vehicle-post-commit.processor";
import { VEHICLE_POST_COMMIT_QUEUE } from "./queues/vehicle-post-commit.queue.constants";
import { PendingVehicleCreationEnqueueService } from "./services/pending-vehicle-creation-enqueue.service";
import { VehiclePostCommitEnqueueService } from "./services/vehicle-post-commit-enqueue.service";
import { VehiclePostCommitService } from "./services/vehicle-post-commit.service";
import { TemporaryUploadEntity } from "../shared/file/entities/temporary-upload.entity";
import { DraftPublicationOnVerifyEnqueueService } from "./services/draft-publication-on-verify-enqueue.service";
import { DraftPublicationOnVerifyProcessor } from "./queues/draft-publication-on-verify.processor";
import { DRAFT_PUBLICATION_ON_VERIFY_QUEUE } from "./queues/draft-publication-on-verify.queue.constants";
import { PROCESS_VEHICLE_IMAGE_QUEUE } from "../shared/file/media.constants";
import { VehiclePriceEntity } from "./vehicle-prices/entities/vehicle-price.entity";
import { AdminFindAllVehiclesController } from "./api/admin-v1/admin-find-all-vehicles/admin-find-all-vehicles.controller";
import { AdminGetVehicleController } from "./api/admin-v1/admin-get-vehicle/admin-get-vehicle.controller";
import { AdminUpdateVehicleStatusController } from "./api/admin-v1/admin-update-vehicle-status/admin-update-vehicle-status.controller";
import { PublishedVehicleSnapshotPort } from "./ports/published-vehicle-snapshot.port";
import { PublishedVehicleSnapshotService } from "./services/published-vehicle-snapshot.service";
import { ReverseGeocodingPort } from "./ports/reverse-geocoding.port";
import { GoogleReverseGeocodingService } from "./services/google-reverse-geocoding.service";
import { PostgisLocationResolver } from "./services/postgis-location.resolver";
import { ReverseGeocodingService } from "./services/reverse-geocoding.service";
import { VehicleSearchModule } from "./search/vehicle-search.module";
import { FindFiltersController } from "./api/filters-v1/find-filters.controller";
import { FindActiveFiltersController } from "./api/filters-v1/find-active-filters.controller";
import { TypeOrmActiveFilters } from "./clients/typeorm-active-filters";
import { MakeEntity } from "./catalog/makes/entities/make.entity";
import { CatalogModelEntity } from "./catalog/models/entities/catalog-model.entity";
import { CatalogFuelTypeEntity } from "./catalog/fuel_types/entities/catalog-fuel-type.entity";
import { CatalogYearEntity } from "./catalog/years/entities/catalog-year.entity";
import { VersionEntity } from "./catalog/versions/entities/version.entity";
import { LocationsModule } from "@/src/contexts/locations/locations.module";
import { DealershipMembersEntity } from "../dealership/entities/dealership-members.entity";
import { DealershipModule } from "../dealership/dealership.module";
import { DealershipInvitationModule } from "../dealership/modules/dealership-invitation.module";
import { ChatModule } from "../chat/modules/chat.module";
import { GetOwnerDashboardController } from "./api/v1/get-owner-dashboard/get-owner-dashboard.controller";
import { ExportDashboardController } from "./api/v1/export-dashboard/export-dashboard.controller";
import { TypeOrmOwnerDashboardRepository } from "./repositories/typeorm.owner-dashboard-repository";
import { GetOwnerStatisticsController } from "./api/v1/get-owner-statistics/get-owner-statistics.controller";
import { TypeOrmOwnerStatisticsRepository } from "./repositories/typeorm.owner-statistics-repository";
import { OwnerStatisticsService } from "./services/owner-statistics.service";
import { RecommendVehiclePriceController } from "./api/v1/vehicle-ai/recommend-vehicle-price.controller";
import { GenerateVehicleDescriptionController } from "./api/v1/vehicle-ai/generate-vehicle-description.controller";
import { RecommendVehiclePriceService } from "./services/recommend-vehicle-price.service";
import { GenerateVehicleDescriptionService } from "./services/generate-vehicle-description.service";
import { VehicleMarketStatsService } from "./services/vehicle-market-stats.service";
import { VehicleInsightsService } from "./services/vehicle-insights.service";
import { TypeOrmVehicleInsightsRepository } from "./repositories/typeorm.vehicle-insights-repository";
import { VehicleAiPromptService } from "./services/vehicle-ai-prompt.service";
import { VehicleAiContextResolverService } from "./services/vehicle-ai-context-resolver.service";
import { VehicleIdentificationController } from "./api/vehicle-identification.controller";
import { VehicleIdentificationService } from "./services/vehicle-identification.service";
import { CatalogReverseMatchService } from "./services/catalog-reverse-match.service";
import { CatalogIdentityLookupService } from "./services/catalog-identity-lookup.service";
import { ApiVehiculoClient } from "./clients/apivehiculo.client";
import { VehicleService } from "./services/vehicle.service";
import { VehicleFiltersService } from "./services/vehicle-filters.service";
import { OwnerDashboardService } from "./services/owner-dashboard.service";
import { VehicleCreatorModule } from "./vehicle-creator/vehicle-creator.module";
import { VehicleEngagementModule } from "./vehicle-engagement/vehicle-engagement.module";
import { VehicleSearchHistoryModule } from "./search-history/vehicle-search-history.module";
import { FindVehicleSearchHistoryController } from "./search-history/api/v1/find-vehicle-search-history/find-vehicle-search-history.controller";
import { RemoveVehicleSearchHistoryController } from "./search-history/api/v1/remove-vehicle-search-history/remove-vehicle-search-history.controller";
import { ClearVehicleSearchHistoryController } from "./search-history/api/v1/clear-vehicle-search-history/clear-vehicle-search-history.controller";
import { User } from "../users/entities/user.entity";
import { VehicleImagesEntity } from "./vehicle-images/entities/vehicle-images.entity";
import { VideosEntity } from "./entities/videos.entity";
import { VehiclePermissionsService } from "./api/v1/vehicle-permissions/vehicle-permissions.service";
import { VehicleSpecsController } from "./vehicle-specs/api/vehicle-specs.controller";
import { VehicleSpecsService } from "./vehicle-specs/services/vehicle-specs.service";
import { VehicleSitemapController } from "./api/v1/vehicle-sitemap/vehicle-sitemap.controller";
import { VehicleSitemapService } from "./api/v1/vehicle-sitemap/vehicle-sitemap.service";
import { VehicleSitemapListController } from "./api/v1/vehicle-sitemap-list/vehicle-sitemap-list.controller";
import { VehicleSitemapListService } from "./api/v1/vehicle-sitemap-list/vehicle-sitemap-list.service";
import { SitemapVehiclesListService } from "./services/sitemap-vehicles-list.service";
import { ProactiveAlertsModule } from "@/src/contexts/proactive-alerts/proactive-alerts.module";
import { ReferralsModule } from "@/src/contexts/referrals/referrals.module";
import { VehicleCreationAssertionService } from "./services/vehicle-creation-assertion.service";
import { DraftVehiclePublicationService } from "./services/draft-vehicle-publication.service";
import { backgroundJobProviders } from "@/src/common/app-role";

@Module({
  controllers: [
    // Rutas estáticas de /v1/vehicles/search-history antes de /v1/vehicles/:id.
    FindVehicleSearchHistoryController,
    RemoveVehicleSearchHistoryController,
    ClearVehicleSearchHistoryController,
    CreateVehicleController,
    FindOwnerVehiclesController,
    GetVehicleReportController,
    GetVehicleInsightsController,
    GetOwnerDashboardController,
    ExportDashboardController,
    GetOwnerStatisticsController,
    FindVehicleByRefController,
    FindVehicleController,
    FindSimilarVehiclesController,
    UpdateVehicleController,
    RemoveVehicleController,
    DuplicateVehicleController,
    FeatureVehicleController,
    RedeemFeaturedCreditController,
    RenewVehicleController,
    ScheduleVehicleController,
    UpdateOwnerVehicleStatusController,
    RecommendVehiclePriceController,
    GenerateVehicleDescriptionController,
    VehicleIdentificationController,
    FindAllVehiclesController,
    AdminFindAllVehiclesController,
    AdminGetVehicleController,
    AdminUpdateVehicleStatusController,
    FindFiltersController,
    FindActiveFiltersController,
    VehicleSpecsController,
    VehicleSitemapController,
    VehicleSitemapListController],
  providers: [
    VehicleCreationGuard,
    VehicleOwnerGuard,
    ImageValidationPipe,
    CreateVehicleService,
    VehicleCreationAssertionService,
    DraftVehiclePublicationService,
    PendingVehicleCreationEnqueueService,
    VehiclePostCommitEnqueueService,
    VehiclePostCommitService,
    DraftPublicationOnVerifyEnqueueService,
    VehicleService,
    VehicleFiltersService,
    OwnerDashboardService,
    OwnerStatisticsService,
    VehicleListingExpiryScheduler,
    PublishedVehicleSnapshotService,
    GoogleReverseGeocodingService,
    PostgisLocationResolver,
    ReverseGeocodingService,
    RecommendVehiclePriceService,
    GenerateVehicleDescriptionService,
    VehicleMarketStatsService,
    VehicleInsightsService,
    VehicleAiPromptService,
    VehicleAiContextResolverService,
    VehicleIdentificationService,
    CatalogReverseMatchService,
    CatalogIdentityLookupService,
    ApiVehiculoClient,
    TypeOrmVehicleRepository,
    TypeOrmVehicleAnalyticsRepository,
    TypeOrmOwnerDashboardRepository,
    TypeOrmOwnerStatisticsRepository,
    TypeOrmVehicleInsightsRepository,
    TypeOrmActiveFilters,
    VehiclePermissionsService,
    VehicleSpecsService,
    VehicleSitemapService,
    VehicleSitemapListService,
    SitemapVehiclesListService,
    {
      provide: PublishedVehicleSnapshotPort,
      useExisting: PublishedVehicleSnapshotService,
    },
    {
      provide: ReverseGeocodingPort,
      useExisting: ReverseGeocodingService,
    },
    // Procesadores y jobs repetibles: solo en worker/all, nunca en la API
    ...backgroundJobProviders([
      PendingVehicleCreationProcessor,
      VehiclePostCommitProcessor,
      DraftPublicationOnVerifyProcessor,
      ScheduledVehiclePublishProcessor,
      ScheduledVehiclePublishBootstrapService,
      FeaturedVehicleExpiryProcessor,
      FeaturedVehicleExpiryBootstrapService,
      VehicleListingExpiryProcessor,
    ]),
  ],
  imports: [

    TypeOrmModule.forFeature([
      VehicleEntity,
      FeaturesEntity,
      VehicleTypeEntity,
      ColorEntity,
      ServiceEntity,
      DgtLabelEntity,
      WarrantyTypeEntity,
      TractionEntity,
      CuotaEntity,
      CategoryEntity,
      MakeEntity,
      CatalogModelEntity,
      CatalogFuelTypeEntity,
      CatalogYearEntity,
      VersionEntity,
      DealershipMembersEntity,
      VehiclePriceEntity,
      User,
      VehicleImagesEntity,
      VideosEntity,
      TemporaryUploadEntity,
    ]),
    BullModule.registerQueue({ name: SCHEDULED_VEHICLE_PUBLISH_QUEUE }),
    BullModule.registerQueue({ name: FEATURED_VEHICLE_EXPIRY_QUEUE }),
    BullModule.registerQueue({ name: VEHICLE_LISTING_EXPIRY_QUEUE }),
    BullModule.registerQueue({ name: PROCESS_VEHICLE_IMAGE_QUEUE }),
    BullModule.registerQueue({ name: PENDING_VEHICLE_CREATION_QUEUE }),
    BullModule.registerQueue({ name: VEHICLE_POST_COMMIT_QUEUE }),
    BullModule.registerQueue({ name: DRAFT_PUBLICATION_ON_VERIFY_QUEUE }),
    LocationsModule,
    VehicleImagesModule,
    VehicleVideosModule,
    VehiclePricesModule,
    FileModule,
    VehicleTypesModule,
    ColorsModule,
    ServicesModule,
    DgtLabelsModule,
    WarrantyTypesModule,
    TractionsModule,
    CuotasModule,
    CategoriesModule,
    FeaturesModule,
    CatalogModule,
    AnalyticsModule,
    ProfileModule,
    forwardRef(() => BillingModule),
    DealershipModule,
    forwardRef(() => FinancingModule),
    VehicleCreatorModule,
    DealershipInvitationModule,
    forwardRef(() => ChatModule),
    forwardRef(() => AlertsModule),
    forwardRef(() => ProactiveAlertsModule),
    VehicleEngagementModule,
    VehicleSearchHistoryModule,
    VehicleSearchModule,
    forwardRef(() => ReferralsModule),
  ],
  exports: [
    CreateVehicleService,
    VehicleImagesModule,
    VehicleCreationAssertionService,
    DraftVehiclePublicationService,
    PendingVehicleCreationEnqueueService,
    DraftPublicationOnVerifyEnqueueService,
    VehicleService,
    TypeOrmVehicleRepository,
    PublishedVehicleSnapshotPort,
    VehicleTypesModule,
    ServicesModule,
    CuotasModule,
    TractionsModule,
    WarrantyTypesModule,
    ColorsModule,
    DgtLabelsModule,
    FeaturesModule,
    CategoriesModule,
    CatalogModule,
    VehiclePermissionsService,
    VehicleInsightsService,
    RecommendVehiclePriceService,
    VehicleAiContextResolverService,
  ],
})
export class VehiclesModule { }
