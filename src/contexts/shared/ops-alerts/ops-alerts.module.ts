import { Global, Module } from "@nestjs/common";
import { DiscoveryModule } from "@nestjs/core";

import { BullFailedJobsAlertListener } from "./bull-failed-jobs-alert.listener";
import { OpsAlertService } from "./ops-alert.service";

/** Depende de `MailerService`, que expone el `MailModule` global. */
@Global()
@Module({
  imports: [DiscoveryModule],
  providers: [OpsAlertService, BullFailedJobsAlertListener],
  exports: [OpsAlertService],
})
export class OpsAlertsModule {}
