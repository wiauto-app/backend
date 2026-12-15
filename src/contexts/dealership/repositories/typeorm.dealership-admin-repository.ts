import { Injectable } from "@/src/contexts/shared/dependency-injectable/injectable";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository, SelectQueryBuilder } from "typeorm";

import { PaginatedResult } from "@/src/contexts/shared/types/paginated-result.vo";
import { getSkip } from "@/src/contexts/shared/getSkip";
import { ProfileEntity } from "@/src/contexts/profiles/entities/profile.entity";

import { DealershipEntity } from "../entities/dealership.entity";
import { DealershipMembersEntity } from "../entities/dealership-members.entity";
import { DealershipReviewEntity } from "../entities/dealership-review.entity";
import { sql_active_vehicles_count_subquery } from "./dealership-geo-filter.applier";
import {
  applyDealershipPlanJoin,
  DEALERSHIP_PLAN_ALIAS,
  DEALERSHIP_PLAN_STATUS,
  DEALERSHIP_PLAN_STATUS_EXPR,
} from "./dealership-plan-summary.sql";
import type {
  DealershipAdminFilter,
  DealershipAdminStats,
  DealershipAdminWithPlan,
} from "../types/admin/dealership-admin-with-plan";
import { toDealershipAddressDetailsResponse } from "../utils/format-dealership-address";
import {
  addDealershipAddressSelects,
  raw_row_to_address_details,
} from "./typeorm.dealership-repository";

/** Orden permitido para el listado admin; evita inyectar columnas arbitrarias. */
const ADMIN_ORDER_COLUMNS: Record<string, string> = {
  name: "d.name",
  slug: "d.slug",
  created_at: "d.created_at",
  is_featured: "d.is_featured",
  plan_name: `${DEALERSHIP_PLAN_ALIAS}.plan_name`,
  plan_ends_at: `${DEALERSHIP_PLAN_ALIAS}.plan_ends_at`,
  plan_price_cents: `${DEALERSHIP_PLAN_ALIAS}.plan_price_cents`,
  plan_status: DEALERSHIP_PLAN_STATUS_EXPR,
};

const ACTIVE_STATUSES = [
  DEALERSHIP_PLAN_STATUS.TRIAL,
  DEALERSHIP_PLAN_STATUS.ACTIVE,
  DEALERSHIP_PLAN_STATUS.COURTESY,
  DEALERSHIP_PLAN_STATUS.EXPIRING,
] as const;

const toNullableDate = (value: unknown): Date | null =>
  value ? new Date(value as string) : null;

const toNullableNumber = (value: unknown): number | null =>
  value == null ? null : Number(value);

export function raw_row_to_admin_with_plan(
  row: Record<string, unknown>,
): DealershipAdminWithPlan {
  const has_owner = row.owner_profile_id != null;
  const has_plan = row.plan_id != null;

  return {
    id: row.d_id as string,
    name: row.d_name as string,
    slug: row.d_slug as string,
    avatar_url: (row.d_avatar_url as string | null) ?? undefined,
    banner_url: (row.d_banner_url as string | null) ?? undefined,
    description: row.d_description as string,
    website_url: (row.d_website_url as string | null) ?? undefined,
    email: row.d_email as string,
    phone_code: row.d_phone_code as string,
    phone: row.d_phone as string,
    address: row.d_address as string,
    address_details: toDealershipAddressDetailsResponse(
      raw_row_to_address_details(row),
      row.d_address as string,
    ),
    lat: toNullableNumber(row.d_lat) ?? undefined,
    lng: toNullableNumber(row.d_lng) ?? undefined,
    is_featured: Boolean(row.d_is_featured),
    rating: toNullableNumber(row.d_rating),
    max_listings: Number(row.d_max_listings),
    max_photos: Number(row.d_max_photos),
    allow_videos: Boolean(row.d_allow_videos),
    created_at: new Date(row.d_created_at as string),
    updated_at: new Date(row.d_updated_at as string),
    members_count: Number(row.members_count ?? 0),
    reviews_count: Number(row.reviews_count ?? 0),
    vehicles_count: Number(row.vehicles_count ?? 0),
    owner: has_owner
      ? {
          profile_id: row.owner_profile_id as string,
          name: (row.owner_name as string | null) ?? null,
          last_name: (row.owner_last_name as string | null) ?? null,
          email: (row.owner_email as string | null) ?? null,
          phone_code: (row.owner_phone_code as string | null) ?? null,
          phone: (row.owner_phone as string | null) ?? null,
        }
      : null,
    plan: has_plan
      ? {
          plan_id: row.plan_id as string,
          plan_name: row.plan_name as string,
          source: row.plan_source as "subscription" | "grant",
          starts_at: toNullableDate(row.plan_starts_at),
          ends_at: toNullableDate(row.plan_ends_at),
          auto_renew:
            row.auto_renew == null ? null : Boolean(row.auto_renew),
          price_cents: toNullableNumber(row.plan_price_cents),
          currency: (row.plan_currency as string | null) ?? null,
        }
      : null,
    plan_status: (row.plan_status as DealershipAdminWithPlan["plan_status"]) ??
      DEALERSHIP_PLAN_STATUS.NONE,
  };
}

@Injectable()
export class TypeOrmDealershipAdminRepository {
  constructor(
    @InjectRepository(DealershipEntity)
    private readonly dealership_entity_repository: Repository<DealershipEntity>,
  ) {}

  async findAll(
    filter: DealershipAdminFilter,
  ): Promise<PaginatedResult<DealershipAdminWithPlan>> {
    const count_qb = this.buildBaseQuery(filter);
    const total = await count_qb.getCount();

    const members_subquery = this.dealership_entity_repository
      .createQueryBuilder("m_d")
      .subQuery()
      .select("COUNT(m.id)")
      .from(DealershipMembersEntity, "m")
      .where("m.dealership_id = d.id")
      .getQuery();

    const reviews_subquery = this.dealership_entity_repository
      .createQueryBuilder("r_d")
      .subQuery()
      .select("COUNT(r.id)")
      .from(DealershipReviewEntity, "r")
      .where("r.dealership_id = d.id")
      .getQuery();

    const data_qb = addDealershipAddressSelects(this.buildBaseQuery(filter)
      .select("d.id", "d_id")
      .addSelect("d.name", "d_name")
      .addSelect("d.slug", "d_slug")
      .addSelect("d.avatar_url", "d_avatar_url")
      .addSelect("d.banner_url", "d_banner_url")
      .addSelect("d.description", "d_description")
      .addSelect("d.website_url", "d_website_url")
      .addSelect("d.email", "d_email")
      .addSelect("d.phone_code", "d_phone_code")
      .addSelect("d.phone", "d_phone")
      .addSelect("d.address", "d_address")
      .addSelect("d.lat", "d_lat")
      .addSelect("d.lng", "d_lng")
      .addSelect("d.is_featured", "d_is_featured")
      .addSelect("d.rating", "d_rating")
      .addSelect("d.max_listings", "d_max_listings")
      .addSelect("d.max_photos", "d_max_photos")
      .addSelect("d.allow_videos", "d_allow_videos")
      .addSelect("d.created_at", "d_created_at")
      .addSelect("d.updated_at", "d_updated_at")
      .addSelect(`(${members_subquery})`, "members_count")
      .addSelect(`(${reviews_subquery})`, "reviews_count")
      .addSelect(sql_active_vehicles_count_subquery, "vehicles_count")
      .addSelect("owner_m.profile_id", "owner_profile_id")
      .addSelect("owner_p.name", "owner_name")
      .addSelect("owner_p.last_name", "owner_last_name")
      .addSelect("owner_u.email", "owner_email")
      .addSelect("owner_p.phone_code", "owner_phone_code")
      .addSelect("owner_p.phone", "owner_phone")
      .addSelect(`${DEALERSHIP_PLAN_ALIAS}.plan_id`, "plan_id")
      .addSelect(`${DEALERSHIP_PLAN_ALIAS}.plan_name`, "plan_name")
      .addSelect(`${DEALERSHIP_PLAN_ALIAS}.plan_source`, "plan_source")
      .addSelect(`${DEALERSHIP_PLAN_ALIAS}.plan_starts_at`, "plan_starts_at")
      .addSelect(`${DEALERSHIP_PLAN_ALIAS}.plan_ends_at`, "plan_ends_at")
      .addSelect(`${DEALERSHIP_PLAN_ALIAS}.auto_renew`, "auto_renew")
      .addSelect(`${DEALERSHIP_PLAN_ALIAS}.plan_price_cents`, "plan_price_cents")
      .addSelect(`${DEALERSHIP_PLAN_ALIAS}.plan_currency`, "plan_currency")
      .addSelect(DEALERSHIP_PLAN_STATUS_EXPR, "plan_status"));

    this.applyOrder(data_qb, filter);
    data_qb.offset(getSkip(filter.page, filter.limit)).limit(filter.limit);

    const rows = await data_qb.getRawMany<Record<string, unknown>>();
    return new PaginatedResult(
      rows.map(raw_row_to_admin_with_plan),
      total,
      filter.page,
      filter.limit,
    );
  }

  async getStats(): Promise<DealershipAdminStats> {
    const stats_qb = this.dealership_entity_repository
      .createQueryBuilder("d")
      .select(DEALERSHIP_PLAN_STATUS_EXPR, "plan_status")
      .addSelect("COUNT(d.id)", "count");
    applyDealershipPlanJoin(stats_qb);
    const grouped = await stats_qb
      .groupBy(DEALERSHIP_PLAN_STATUS_EXPR)
      .getRawMany<{ plan_status: string; count: string }>();

    const count_of = (status: string) =>
      Number(grouped.find((row) => row.plan_status === status)?.count ?? 0);

    return {
      total: grouped.reduce((sum, row) => sum + Number(row.count), 0),
      active: ACTIVE_STATUSES.reduce((sum, status) => sum + count_of(status), 0),
      expiring: count_of(DEALERSHIP_PLAN_STATUS.EXPIRING),
      expired: count_of(DEALERSHIP_PLAN_STATUS.EXPIRED),
    };
  }

  /** Query base con joins y filtros (sin select ni paginación). */
  private buildBaseQuery(filter: DealershipAdminFilter) {
    const qb = this.dealership_entity_repository.createQueryBuilder("d");

    qb.leftJoin(
      DealershipMembersEntity,
      "owner_m",
      "owner_m.dealership_id = d.id AND owner_m.role = 'owner'",
    )
      .leftJoin(ProfileEntity, "owner_p", "owner_p.id = owner_m.profile_id")
      .leftJoin("owner_p.user", "owner_u");
    applyDealershipPlanJoin(qb);

    if (filter.id) {
      qb.andWhere("d.id = :id", { id: filter.id });
    }
    if (filter.query) {
      qb.andWhere(
        "(d.name ILIKE :q OR d.slug ILIKE :q OR d.email ILIKE :q OR d.description ILIKE :q)",
        { q: `%${filter.query}%` },
      );
    }
    if (filter.name) {
      qb.andWhere("d.name ILIKE :name", { name: `%${filter.name}%` });
    }
    if (filter.slug) {
      qb.andWhere("d.slug ILIKE :slug", { slug: `%${filter.slug}%` });
    }
    if (filter.email) {
      qb.andWhere("d.email ILIKE :email", { email: `%${filter.email}%` });
    }
    if (filter.is_featured !== undefined) {
      qb.andWhere("d.is_featured = :is_featured", {
        is_featured: filter.is_featured,
      });
    }
    if (filter.plan_id) {
      qb.andWhere(`${DEALERSHIP_PLAN_ALIAS}.plan_id = :plan_id`, {
        plan_id: filter.plan_id,
      });
    }
    if (filter.plan_status) {
      qb.andWhere(`${DEALERSHIP_PLAN_STATUS_EXPR} = :plan_status`, {
        plan_status: filter.plan_status,
      });
    }
    if (filter.auto_renew !== undefined) {
      qb.andWhere(`${DEALERSHIP_PLAN_ALIAS}.auto_renew = :auto_renew`, {
        auto_renew: filter.auto_renew,
      });
    }

    return qb;
  }

  private applyOrder(
    qb: SelectQueryBuilder<DealershipEntity>,
    filter: DealershipAdminFilter,
  ) {
    const direction = filter.order_direction ?? "ASC";
    const column = filter.order_by ? ADMIN_ORDER_COLUMNS[filter.order_by] : undefined;

    if (column) {
      qb.orderBy(column, direction, "NULLS LAST");
    } else {
      qb.orderBy("d.is_featured", "DESC").addOrderBy("d.created_at", "DESC");
    }
    qb.addOrderBy("d.id", "ASC");
  }
}
