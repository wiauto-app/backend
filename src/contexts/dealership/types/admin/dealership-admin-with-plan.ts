import type { DealershipAdminList } from "../dealership-admin-list";
import type { DealershipPlanStatus } from "../../repositories/dealership-plan-summary.sql";

export interface DealershipAdminOwner {
  profile_id: string;
  name: string | null;
  last_name: string | null;
  email: string | null;
  phone_code: string | null;
  phone: string | null;
}

export interface DealershipAdminPlan {
  plan_id: string;
  plan_name: string;
  source: "subscription" | "grant";
  starts_at: Date | null;
  ends_at: Date | null;
  /** null en grants: no tienen renovación. */
  auto_renew: boolean | null;
  price_cents: number | null;
  currency: string | null;
}

export interface DealershipAdminWithPlan extends DealershipAdminList {
  owner: DealershipAdminOwner | null;
  plan: DealershipAdminPlan | null;
  plan_status: DealershipPlanStatus;
}

export interface DealershipAdminStats {
  total: number;
  /** trial + active + courtesy + expiring: todo PRO vigente. */
  active: number;
  expiring: number;
  expired: number;
}

export interface DealershipAdminFilter {
  page: number;
  limit: number;
  id?: string;
  query?: string;
  name?: string;
  slug?: string;
  email?: string;
  is_featured?: boolean;
  plan_id?: string;
  plan_status?: DealershipPlanStatus;
  auto_renew?: boolean;
  order_by?: string;
  order_direction?: "ASC" | "DESC";
}
