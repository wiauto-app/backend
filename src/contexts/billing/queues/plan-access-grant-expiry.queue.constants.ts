export const PLAN_ACCESS_GRANT_EXPIRY_QUEUE = "plan-access-grant-expiry";

/** Libera el plan del concesionario de los grants gratuitos vencidos. */
export const PLAN_ACCESS_GRANT_EXPIRY_JOB = "process_expired_grants";

/** Diario a las 03:00 (hora de Madrid). */
export const PLAN_ACCESS_GRANT_EXPIRY_CRON = "0 3 * * *";
export const PLAN_ACCESS_GRANT_EXPIRY_TZ = "Europe/Madrid";

/** Avisa a los usuarios cuyo grant vence dentro de su `notify_days_before`. */
export const PLAN_ACCESS_GRANT_EXPIRY_REMINDER_JOB = "process_expiry_reminders";

/** Diario a las 09:00 (hora de Madrid), mismo `PLAN_ACCESS_GRANT_EXPIRY_TZ`. */
export const PLAN_ACCESS_GRANT_EXPIRY_REMINDER_CRON = "0 9 * * *";
