import { InjectQueue, Processor, WorkerHost } from "@nestjs/bullmq";
import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { Job, Queue } from "bullmq";

import { PlanAccessGrantsService } from "../services/plan-access-grants.service";
import {
  PLAN_ACCESS_GRANT_EXPIRY_CRON,
  PLAN_ACCESS_GRANT_EXPIRY_JOB,
  PLAN_ACCESS_GRANT_EXPIRY_QUEUE,
  PLAN_ACCESS_GRANT_EXPIRY_REMINDER_CRON,
  PLAN_ACCESS_GRANT_EXPIRY_REMINDER_JOB,
  PLAN_ACCESS_GRANT_EXPIRY_TZ,
} from "./plan-access-grant-expiry.queue.constants";

@Processor(PLAN_ACCESS_GRANT_EXPIRY_QUEUE)
@Injectable()
export class PlanAccessGrantExpiryProcessor extends WorkerHost {
  private readonly logger = new Logger(PlanAccessGrantExpiryProcessor.name);

  constructor(private readonly plan_access_grants_service: PlanAccessGrantsService) {
    super();
  }

  async process(job: Job): Promise<void> {
    switch (job.name) {
      case PLAN_ACCESS_GRANT_EXPIRY_JOB: {
        const processed = await this.plan_access_grants_service.processExpiredGrants();
        this.logger.log(`plan_access_grants.expired processed=${processed}`);
        return;
      }
      case PLAN_ACCESS_GRANT_EXPIRY_REMINDER_JOB: {
        const notified =
          await this.plan_access_grants_service.processExpiryReminders();
        this.logger.log(`plan_access_grants.expiry_reminders notified=${notified}`);
        return;
      }
      default:
        throw new Error(`Trabajo de vencimiento de grants desconocido: ${job.name}`);
    }
  }
}

const REPEATABLE_JOBS = [
  { name: PLAN_ACCESS_GRANT_EXPIRY_JOB, pattern: PLAN_ACCESS_GRANT_EXPIRY_CRON },
  {
    name: PLAN_ACCESS_GRANT_EXPIRY_REMINDER_JOB,
    pattern: PLAN_ACCESS_GRANT_EXPIRY_REMINDER_CRON,
  },
] as const;

@Injectable()
export class PlanAccessGrantExpiryBootstrapService implements OnModuleInit {
  constructor(
    @InjectQueue(PLAN_ACCESS_GRANT_EXPIRY_QUEUE)
    private readonly queue: Queue,
  ) {}

  async onModuleInit(): Promise<void> {
    for (const job of REPEATABLE_JOBS) {
      await this.queue.add(
        job.name,
        {},
        {
          repeat: {
            pattern: job.pattern,
            tz: PLAN_ACCESS_GRANT_EXPIRY_TZ,
          },
          jobId: job.name,
          removeOnComplete: true,
          removeOnFail: 100,
        },
      );
    }
  }
}
