/** Días de antelación permitidos para avisar del vencimiento de un grant manual. */
export const PLAN_GRANT_NOTIFY_DAYS_BEFORE_OPTIONS = [1, 3, 5, 7, 10, 15, 30] as const;

export type PlanGrantNotifyDaysBefore =
  (typeof PLAN_GRANT_NOTIFY_DAYS_BEFORE_OPTIONS)[number];

/** Valor por defecto cuando el grant vence y el admin no indica antelación. */
export const PLAN_GRANT_NOTIFY_DAYS_BEFORE_DEFAULT: PlanGrantNotifyDaysBefore = 5;

/** Categoría de notificación (in-app/push) del aviso de vencimiento. */
export const PLAN_EXPIRING_NOTIFICATION_CATEGORY = "plan_expiring";
