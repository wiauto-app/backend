import { Injectable } from "@/src/contexts/shared/dependency-injectable/injectable";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { PaginatedResult } from "@/src/contexts/shared/types/paginated-result.vo";
import { getSkip } from "@/src/contexts/shared/getSkip";

import { Dealership, PrimitiveDealership } from "../types/dealership";
import { VehicleEntity } from "@/src/contexts/vehicles/entities/vehicle.entity";
import { DealershipsFilter } from "../types/dealerships.filter";
import { DealershipAdminList } from "../types/dealership-admin-list";
import { DealershipEntity } from "../entities/dealership.entity";
import { DealershipMembersEntity } from "../entities/dealership-members.entity";
import { DealershipReviewEntity } from "../entities/dealership-review.entity";
import { DEALERSHIP_ADDRESS_FIELDS } from "../constants/dealership-address";
import type { DealershipAddressDetails } from "../types/dealership-address-details";
import { DealershipAddressEmbedded } from "../entities/dealership-address.embedded";
import {
  isDealershipAddressDetailsEmpty,
  normalizeDealershipAddressDetails,
  toDealershipAddressDetailsResponse,
} from "../utils/format-dealership-address";
import { applyDealershipGeoFilters, applyDealershipRatingSinceFilter, applyDealershipVehiclesNumberFilter, sql_active_vehicles_count_subquery } from "./dealership-geo-filter.applier";

const dealership_scalar_order_columns = new Set([
  "id",
  "name",
  "slug",
  "email",
  "is_featured",
  "rating",
  "created_at",
  "updated_at"]);

const dealership_aggregate_order_columns = new Set([
  "reviews_count",
  "vehicles_count",
  "distance"]);

/**
 * TypeORM 0.3 hidrata el embedded como objeto aunque las 8 columnas sean null
 * (`ColumnMetadata.setEntityValue` crea el objeto al asignar cada columna):
 * ese caso se expone como `null`.
 */
export function embedded_to_address_details(
  embedded: Partial<DealershipAddressEmbedded> | null | undefined,
): DealershipAddressDetails | null {
  if (isDealershipAddressDetailsEmpty(embedded)) {
    return null;
  }
  return normalizeDealershipAddressDetails(embedded);
}

/**
 * Siempre las 8 claves (null incluido): `preload`/`merge` ignoran `undefined`,
 * así que pasar null explícito es lo que permite vaciar columnas.
 */
export function address_details_to_embedded(
  details: DealershipAddressDetails | null | undefined,
): DealershipAddressEmbedded {
  return Object.assign(
    new DealershipAddressEmbedded(),
    normalizeDealershipAddressDetails(details),
  );
}

/** Columnas `d_<campo>` de los `getRawMany` con selects explícitos. */
export function raw_row_to_address_details(
  row: Record<string, unknown>,
): Partial<Record<keyof DealershipAddressDetails, string | null>> {
  return Object.fromEntries(
    DEALERSHIP_ADDRESS_FIELDS.map((field) => [
      field,
      (row[`d_${field}`] as string | null | undefined) ?? null,
    ]),
  );
}

/** `addSelect("d.<campo>", "d_<campo>")` para las 8 columnas. */
export function addDealershipAddressSelects<
  T extends { addSelect(selection: string, alias: string): T },
>(qb: T): T {
  let selected = qb;
  for (const field of DEALERSHIP_ADDRESS_FIELDS) {
    selected = selected.addSelect(`d.${field}`, `d_${field}`);
  }
  return selected;
}

export function entity_to_primitives(entity: DealershipEntity): PrimitiveDealership {
  return {
    id: entity.id,
    name: entity.name,
    slug: entity.slug,
    avatar_url: entity.avatar_url,
    banner_url: entity.banner_url,
    description: entity.description,
    website_url: entity.website_url,
    email: entity.email,
    phone_code: entity.phone_code,
    phone: entity.phone,
    address: entity.address,
    address_details: embedded_to_address_details(entity.address_details),
    lat: entity.lat != null ? Number(entity.lat) : undefined,
    lng: entity.lng != null ? Number(entity.lng) : undefined,
    is_featured: entity.is_featured,
    show_phone: entity.show_phone,
    rating: entity.rating != null ? Number(entity.rating) : null,
    max_listings: entity.max_listings ?? 3,
    max_photos: entity.max_photos ?? 6,
    allow_videos: entity.allow_videos ?? false,
    created_at: entity.created_at,
    updated_at: entity.updated_at,
  };
}

export function raw_row_to_admin_list(row: Record<string, unknown>): DealershipAdminList {
  return {
    id: row.d_id as string,
    name: row.d_name as string,
    slug: row.d_slug as string,
    avatar_url: row.d_avatar_url as string | undefined,
    banner_url: row.d_banner_url as string | undefined,
    description: row.d_description as string,
    website_url: row.d_website_url as string | undefined,
    email: row.d_email as string,
    phone_code: row.d_phone_code as string,
    phone: row.d_phone as string,
    address: row.d_address as string,
    address_details: toDealershipAddressDetailsResponse(
      raw_row_to_address_details(row),
      row.d_address as string,
    ),
    lat: row.d_lat != null ? Number(row.d_lat) : undefined,
    lng: row.d_lng != null ? Number(row.d_lng) : undefined,
    is_featured: Boolean(row.d_is_featured),
    rating: row.d_rating != null ? Number(row.d_rating) : null,
    max_listings: Number(row.d_max_listings ?? 3),
    max_photos: Number(row.d_max_photos ?? 6),
    allow_videos: Boolean(row.d_allow_videos),
    created_at: row.d_created_at as Date,
    updated_at: row.d_updated_at as Date,
    members_count: Number(row.members_count ?? 0),
    reviews_count: Number(row.reviews_count ?? 0),
    vehicles_count: Number(row.vehicles_count ?? 0),
  };
}

@Injectable()
export class TypeOrmDealershipRepository {
  constructor(
    @InjectRepository(DealershipEntity)
    private readonly dealership_entity_repository: Repository<DealershipEntity>,
  ) {}

  async save(dealership: Dealership): Promise<void> {
    const p = dealership.toPrimitives();
    const entity = this.dealership_entity_repository.create({
      id: p.id,
      name: p.name,
      slug: p.slug,
      avatar_url: p.avatar_url,
      banner_url: p.banner_url,
      description: p.description,
      website_url: p.website_url,
      email: p.email,
      phone_code: p.phone_code,
      phone: p.phone,
      address: p.address,
      address_details: address_details_to_embedded(p.address_details),
      lat: p.lat,
      lng: p.lng,
      is_featured: p.is_featured,
      show_phone: p.show_phone,
      rating: p.rating,
      max_listings: p.max_listings,
      max_photos: p.max_photos,
      allow_videos: p.allow_videos,
      created_at: p.created_at,
      updated_at: p.updated_at,
    });
    await this.dealership_entity_repository.save(entity);
  }

  async findOne(id: string): Promise<Dealership | null> {
    const entity = await this.dealership_entity_repository.findOne({ where: { id } });
    if (!entity) {
      return null;
    }
    return Dealership.fromPrimitives(entity_to_primitives(entity));
  }

  async findOneBySlug(slug: string): Promise<Dealership | null> {
    const entity = await this.dealership_entity_repository.findOne({
      where: { slug },
    });
    if (!entity) {
      return null;
    }
    return Dealership.fromPrimitives(entity_to_primitives(entity));
  }

  async findPublicAggregatesById(
    dealership_id: string,
  ): Promise<{ reviews_count: number; vehicles_count: number }> {
    const reviews_subquery = this.dealership_entity_repository
      .createQueryBuilder("d")
      .subQuery()
      .select("COUNT(r.id)")
      .from(DealershipReviewEntity, "r")
      .where("r.dealership_id = d.id")
      .getQuery();

    const row = await this.dealership_entity_repository
      .createQueryBuilder("d")
      .select(`(${reviews_subquery})`, "reviews_count")
      .addSelect(sql_active_vehicles_count_subquery, "vehicles_count")
      .where("d.id = :dealership_id", { dealership_id })
      .getRawOne<{ reviews_count: string; vehicles_count: string }>();

    return {
      reviews_count: Number(row?.reviews_count ?? 0),
      vehicles_count: Number(row?.vehicles_count ?? 0),
    };
  }

  async findAll(
    filter: DealershipsFilter,
  ): Promise<PaginatedResult<DealershipAdminList>> {
    const count_qb = this.dealership_entity_repository.createQueryBuilder("d");

    if (filter.id) {
      count_qb.andWhere("d.id = :id", { id: filter.id });
    }
    if (filter.name) {
      count_qb.andWhere("d.name ILIKE :name", { name: `%${filter.name}%` });
    }
    if (filter.slug) {
      count_qb.andWhere("d.slug ILIKE :slug", { slug: `%${filter.slug}%` });
    }
    if (filter.email) {
      count_qb.andWhere("d.email ILIKE :email", { email: `%${filter.email}%` });
    }
    if (filter.is_featured !== undefined) {
      count_qb.andWhere("d.is_featured = :is_featured", {
        is_featured: filter.is_featured,
      });
    }
    applyDealershipRatingSinceFilter(count_qb, filter.rating_since);
    if (filter.query) {
      const q = `%${filter.query}%`;
      count_qb.andWhere(
        "(d.name ILIKE :q OR d.slug ILIKE :q OR d.email ILIKE :q OR d.description ILIKE :q)",
        { q },
      );
    }

    const geo_context = applyDealershipGeoFilters(count_qb, filter);

    const members_subquery = count_qb
      .subQuery()
      .select("COUNT(m.id)")
      .from(DealershipMembersEntity, "m")
      .where("m.dealership_id = d.id")
      .getQuery();

    const reviews_subquery = count_qb
      .subQuery()
      .select("COUNT(r.id)")
      .from(DealershipReviewEntity, "r")
      .where("r.dealership_id = d.id")
      .getQuery();

    applyDealershipVehiclesNumberFilter(count_qb, filter.vehicles_number);

    const total = await count_qb.getCount();

    const direction = filter.order_direction ?? "DESC";
    const order_by = filter.order_by;

    const data_qb = addDealershipAddressSelects(count_qb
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
      .addSelect(sql_active_vehicles_count_subquery, "vehicles_count"));

    if (order_by === "distance" && geo_context.distanceOrderSql) {
      if (geo_context.distanceOrderParams) {
        data_qb.setParameters(geo_context.distanceOrderParams);
      }
      data_qb
        .orderBy(geo_context.distanceOrderSql, direction === "ASC" ? "ASC" : "DESC")
        .addOrderBy("d.is_featured", "DESC")
        .addOrderBy("d.rating", "DESC", "NULLS LAST");
    } else if (order_by && dealership_aggregate_order_columns.has(order_by)) {
      if (order_by === "reviews_count") {
        data_qb.orderBy(`(${reviews_subquery})`, direction);
      } else if (order_by === "vehicles_count") {
        data_qb.orderBy(sql_active_vehicles_count_subquery, direction);
      } else {
        data_qb.orderBy(order_by, direction);
      }
    } else if (order_by && dealership_scalar_order_columns.has(order_by)) {
      data_qb.orderBy(`d.${order_by}`, direction);
    } else {
      data_qb
        .orderBy("d.is_featured", "DESC")
        .addOrderBy("d.rating", "DESC", "NULLS LAST");
    }

    data_qb.offset(getSkip(filter.page, filter.limit)).limit(filter.limit);

    const rows = await data_qb.getRawMany();
    const data = rows.map((row) => raw_row_to_admin_list(row));

    return new PaginatedResult(data, total, filter.page, filter.limit);
  }

  async update(dealership: Dealership): Promise<void> {
    const p = dealership.toPrimitives();
    const preloaded = await this.dealership_entity_repository.preload({
      id: p.id,
      name: p.name,
      slug: p.slug,
      avatar_url: p.avatar_url,
      banner_url: p.banner_url,
      description: p.description,
      website_url: p.website_url,
      email: p.email,
      phone_code: p.phone_code,
      phone: p.phone,
      address: p.address,
      address_details: address_details_to_embedded(p.address_details),
      lat: p.lat,
      lng: p.lng,
      is_featured: p.is_featured,
      show_phone: p.show_phone,
      max_listings: p.max_listings,
      max_photos: p.max_photos,
      allow_videos: p.allow_videos,
      created_at: p.created_at,
      updated_at: p.updated_at,
    });
    if (!preloaded) {
      return;
    }
    await this.dealership_entity_repository.save(preloaded);
  }

  async updateBillingPlanId(
    dealership_id: string,
    billing_plan_id: string | null,
  ): Promise<void> {
    const preloaded = await this.dealership_entity_repository.preload({
      id: dealership_id,
      billing_plan_id,
    });
    if (!preloaded) {
      return;
    }
    await this.dealership_entity_repository.save(preloaded);
  }

  async updateRating(dealership_id: string, rating: number | null): Promise<void> {
    const preloaded = await this.dealership_entity_repository.preload({
      id: dealership_id,
      rating,
    });
    if (!preloaded) {
      return;
    }
    await this.dealership_entity_repository.save(preloaded);
  }

  /**
   * `vehicles.dealership_id` no tiene `ON DELETE`, así que los anuncios se
   * desvinculan del concesionario (siguen publicados) antes de borrarlo.
   */
  async delete(id: string): Promise<void> {
    await this.dealership_entity_repository.manager.transaction(
      async (manager) => {
        await manager.update(
          VehicleEntity,
          { dealership_id: id },
          { dealership_id: null },
        );
        await manager.delete(DealershipEntity, id);
      },
    );
  }
}
