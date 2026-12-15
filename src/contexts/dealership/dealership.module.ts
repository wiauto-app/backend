import { forwardRef, Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { ProfileModule } from "@/src/contexts/profiles/profile.module";

import { DealershipService } from "./services/dealership.service";
import { DealershipScheduleService } from "./services/dealership-schedule.service";
import { RecalculateDealershipRatingService } from "./services/recalculate-dealership-rating.service";
import { TypeOrmDealershipRepository } from "@/src/contexts/dealership/repositories/typeorm.dealership-repository";
import { DealershipTeamController } from "./api/v1/dealership-team/dealership-team.controller";
import { CreateDealershipController } from "./api/v1/create-dealership/create-dealership.controller";
import { CreateMyDealershipController } from "./api/v1/create-my-dealership/create-my-dealership.controller";
import { FindAllDealershipsController } from "./api/v1/find-all-dealerships/find-all-dealerships.controller";
import { AdminDealershipsController } from "./api/v1-admin/dealerships/admin-dealerships.controller";
import { DealershipAdminService } from "./services/dealership-admin.service";
import { TypeOrmDealershipAdminRepository } from "./repositories/typeorm.dealership-admin-repository";
import { FindDealershipController } from "./api/v1/find-one-dealership/find-one-dealership.controller";
import { FindDealershipBySlugController } from "./api/v1/find-one-dealership-by-slug/find-one-dealership-by-slug.controller";
import { RemoveDealershipController } from "./api/v1/remove-dealership/remove-dealership.controller";
import { UpdateDealershipController } from "./api/v1/update-dealership/update-dealership.controller";
import { UpdateDealershipSchedulesController } from "./api/v1/update-dealership-schedules/update-dealership-schedules.controller";
import { DealershipEntity } from "./entities/dealership.entity";
import { DealershipInvitationModule } from "./modules/dealership-invitation.module";
import { DealershipReviewsModule } from "./modules/dealership-reviews.module";
import { MeSessionCacheModule } from "@/src/contexts/auth/me-session-cache.module";
import { FileModule } from "../shared/file/file.module";
import { DealershipSchedule } from "./entities/dealership-schedule.entity";
import { DealershipOpenTime } from "./entities/dealership-open-time.entity";
import { VehiclePublisherSyncModule } from "@/src/contexts/vehicles/vehicle-publisher-sync.module";
import { GeocodingModule } from "@/src/contexts/locations/geocoding/geocoding.module";

@Module({
  imports: [
    TypeOrmModule.forFeature([DealershipEntity, DealershipSchedule, DealershipOpenTime]),
    DealershipInvitationModule,
    VehiclePublisherSyncModule,
    GeocodingModule,
    FileModule,
    forwardRef(() => ProfileModule),
    forwardRef(() => DealershipReviewsModule),
    MeSessionCacheModule],
  controllers: [
    CreateDealershipController,
    CreateMyDealershipController,
    FindAllDealershipsController,
    FindDealershipBySlugController,
    FindDealershipController,
    DealershipTeamController,
    UpdateDealershipController,
    UpdateDealershipSchedulesController,
    RemoveDealershipController,
    AdminDealershipsController],
  providers: [
    DealershipService,
    DealershipAdminService,
    TypeOrmDealershipAdminRepository,
    DealershipScheduleService,
    RecalculateDealershipRatingService,
    TypeOrmDealershipRepository
  ],
  exports: [
    DealershipService,
    DealershipScheduleService,
    TypeOrmDealershipRepository,
    RecalculateDealershipRatingService,
    DealershipInvitationModule],
})
export class DealershipModule {}
