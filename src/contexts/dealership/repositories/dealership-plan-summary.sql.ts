import type { ObjectLiteral, SelectQueryBuilder } from "typeorm";

export const PLAN_EXPIRING_DAYS = 7;

export const DEALERSHIP_PLAN_STATUS = {
  TRIAL: "trial",
  ACTIVE: "active",
  EXPIRING: "expiring",
  EXPIRED: "expired",
  COURTESY: "courtesy",
  NONE: "none",
} as const;

export type DealershipPlanStatus =
  (typeof DEALERSHIP_PLAN_STATUS)[keyof typeof DEALERSHIP_PLAN_STATUS];

export const DEALERSHIP_PLAN_ALIAS = "plan";

/**
 * Plan de cada concesionario según su owner (`dealership_members.role = 'owner'`).
 * Prioridad: suscripción o grant vigente > el más reciente terminado.
 * Entre vigentes gana la suscripción. Devuelve una fila por concesionario
 * con plan. Sin owner o sin plan, no hay fila (el join deja NULL).
 *
 * Mismo criterio que `EntitlementsService.resolve` (owner → suscripción → grant).
 */
export const DEALERSHIP_PLAN_SUMMARY_SQL = `
WITH owners AS (
  SELECT dm.dealership_id, dm.profile_id AS owner_profile_id
  FROM dealership_members dm
  WHERE dm.role = 'owner'
),
candidates AS (
  SELECT o.dealership_id,
         s.plan_id,
         TRUE AS is_subscription,
         (s.status IN ('active', 'trialing', 'past_due')) AS is_live,
         (s.status = 'trialing') AS is_trial,
         s.created_at AS starts_at,
         s.current_period_end AS ends_at,
         NOT s.cancel_at_period_end AS auto_renew
  FROM owners o
  JOIN subscriptions s ON s.profile_id = o.owner_profile_id
  UNION ALL
  SELECT o.dealership_id,
         g.plan_id,
         FALSE AS is_subscription,
         (g.expires_at IS NULL OR g.expires_at > now()) AS is_live,
         FALSE AS is_trial,
         g.created_at AS starts_at,
         g.expires_at AS ends_at,
         NULL AS auto_renew
  FROM owners o
  JOIN plan_access_grants g ON g.profile_id = o.owner_profile_id AND g.revoked_at IS NULL
),
chosen AS (
  SELECT DISTINCT ON (c.dealership_id) c.*
  FROM candidates c
  ORDER BY c.dealership_id, c.is_live DESC, c.is_subscription DESC, c.starts_at DESC
),
prices AS (
  SELECT DISTINCT ON (pr.plan_id) pr.plan_id, pr.amount_cents, pr.currency
  FROM subscription_plan_prices pr
  WHERE pr.is_active AND pr."interval" = 'month'
  ORDER BY pr.plan_id, pr.amount_cents DESC
)
SELECT ch.dealership_id,
       ch.plan_id,
       p.name AS plan_name,
       CASE WHEN ch.is_subscription THEN 'subscription' ELSE 'grant' END AS plan_source,
       ch.starts_at AS plan_starts_at,
       ch.ends_at AS plan_ends_at,
       ch.auto_renew AS auto_renew,
       CASE WHEN ch.is_subscription THEN pz.amount_cents ELSE 0 END AS plan_price_cents,
       pz.currency AS plan_currency,
       CASE
         WHEN NOT ch.is_subscription AND ch.is_live THEN 'courtesy'
         WHEN ch.is_live AND ch.is_trial THEN 'trial'
         WHEN ch.is_live AND ch.ends_at IS NOT NULL AND ch.ends_at <= now() + INTERVAL '${PLAN_EXPIRING_DAYS} days' THEN 'expiring'
         WHEN ch.is_live THEN 'active'
         ELSE 'expired'
       END AS plan_status
FROM chosen ch
JOIN subscription_plans p ON p.id = ch.plan_id
LEFT JOIN prices pz ON pz.plan_id = ch.plan_id AND ch.is_subscription
`;

/** Une el plan resuelto al query de concesionarios. Columnas: `plan_*` y `plan_status` (COALESCE a 'none'). */
export const applyDealershipPlanJoin = <T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  dealership_alias = "d",
): SelectQueryBuilder<T> =>
  qb.leftJoin(
    `(${DEALERSHIP_PLAN_SUMMARY_SQL})`,
    DEALERSHIP_PLAN_ALIAS,
    `${DEALERSHIP_PLAN_ALIAS}.dealership_id = ${dealership_alias}.id`,
  );

/** Expresión de estado con 'none' cuando no hay plan. Úsala en WHERE y SELECT. */
export const DEALERSHIP_PLAN_STATUS_EXPR = `COALESCE(${DEALERSHIP_PLAN_ALIAS}.plan_status, '${DEALERSHIP_PLAN_STATUS.NONE}')`;
