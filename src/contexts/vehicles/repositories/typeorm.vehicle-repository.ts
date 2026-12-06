import { TypeOrmVehicleAnalyticsRepository } from "./typeorm.vehicle-analytics-repository";
import { Injectable } from "@/src/contexts/shared/dependency-injectable/injectable";
import { InjectRepository } from "@nestjs/typeorm";
import { DeepPartial, FindOptionsWhere, In, Repository } from "typeorm";

import {
  normalizeNullableUuid,
  PrimitiveVehicle,
  PUBLISHER_TYPE,
  VehicleUpdateFields,
} from "../types/vehicle";
import { InvalidVehicleFeatureIdsException } from "../exceptions/invalid-vehicle-feature-ids.exception";
import { InvalidVehicleServiceIdsException } from "../exceptions/invalid-vehicle-service-ids.exception";
import { InvalidVehicleCatalogIdException } from "../exceptions/invalid-vehicle-catalog-id.exception";
import { VehicleNotFoundException } from "../exceptions/vehicle-not-found.exception";
import {
  isVehicleRefUniqueViolation,
  VehicleRefAlreadyExistsException,
} from "../exceptions/vehicle-ref-already-exists.exception";
import { PaginatedResult } from "@/src/contexts/shared/types/paginated-result.vo";
import { VehicleFilter } from "../types/vehicle.filter";
import {
  AdminVehicleListItem,
  VehicleListItem,
  VehicleListItemImage,
  VehicleVersionSummary,
} from "../types/vehicle-list-item";
import type { VehicleImagesEntity } from "../vehicle-images/entities/vehicle-images.entity";
import { get_vehicle_images_entity } from "../entities/vehicle-images-entity.relation-type";
import { AdminVehicleDetail } from "../types/admin-vehicle-detail";
import type { VehicleDetailVideo } from "../types/vehicle-detail";
import type { VideosEntity } from "../entities/videos.entity";
import { envs } from "@/src/common/envs";
import {
  VehicleDetail,
} from "../types/vehicle-detail";
import type { SellerContactFields } from "../types/seller-contact-fields";
import { ColorEntity } from "../entities/color.entity";
import { DgtLabelEntity } from "../entities/dgt-label.entity";
import { FeaturesEntity } from "../entities/features.entity";
import { ServiceEntity } from "../entities/service.entity";
import { ProfileEntity } from "@/src/contexts/profiles/entities/profile.entity";
import { VehicleEntity } from "../entities/vehicle.entity";
import { VehicleTypeEntity } from "../entities/vehicle-type.entity";
import { WarrantyTypeEntity } from "../entities/warranty-type.entity";
import { TractionEntity } from "../entities/traction.entity";
import { CuotaEntity } from "../entities/cuota.entity";
import { CategoryEntity } from "../entities/category.entity";
import { VehiclePriceEntity } from "../vehicle-prices/entities/vehicle-price.entity";
import { VEHICLE_PRICE_STATUS } from "../vehicle-prices/types/vehicle-price";
import { applyAdminFilters, applyFilters } from "../validators/filters.applier";
import { apply_public_listing_order } from "../validators/vehicle-listing-order.utils";
import { getSkip } from "@/src/contexts/shared/getSkip";
import { AdminVehicleFilter } from "../types/admin-vehicle.filter";
import { MakeEntity } from "../catalog/makes/entities/make.entity";
import { CatalogModelEntity } from "../catalog/models/entities/catalog-model.entity";
import type { VersionEntity } from "../catalog/versions/entities/version.entity";
import {
  MakeModelFilterMode,
  resolveMakeModelFilterMode,
} from "../validators/make-model-filter-mode.utils";
import { DealershipMembersEntity } from "@/src/contexts/dealership/entities/dealership-members.entity";
import { uuidv4 } from "@/src/contexts/shared/uuid-generator/uuid-generator";
import { OwnerVehicleFilter } from "../types/owner-vehicle.filter";
import { OwnerVehicleListItem } from "../types/owner-vehicle-list-item";
import { LeadEntity } from "../entities/lead.entity";
import { VehicleReport } from "../types/vehicle-report";
import { CONTACT_CLICK_TYPE } from "../types/contact-click";
import { resolveVehicleContactVisibility } from "../helpers/public-vehicle-contact";
import { formatVehicleDisplayName } from "../utils/format-vehicle-display-name";
import {
  buildStatTrend,
  canFeatureVehicle,
  canRenewVehicle,
  canScheduleVehicle,
  getDaysUntilExpiry,
  isFeaturedActive,
  isVehicleExpired,
  TREND_PERIOD_MS,
} from "../utils/owner-vehicle-rules";
import { STATUS_VEHICLE } from "../types/vehicle";
import {
  VehicleListingSitemapEntry,
  VehicleListingSitemapVariant,
} from "../types/vehicle-listing-sitemap";

const unique_string_ids = (ids: string[]): string[] => [...new Set(ids)];

const get_active_price = (entity: VehicleEntity): number => {
  const active = entity.vehicle_prices?.find(
    (item) => item.status === VEHICLE_PRICE_STATUS.ACTIVE,
  );
  return active?.price ?? 0;
};

const map_vehicle_prices_history = (
  vehicle_prices: VehiclePriceEntity[] | undefined,
) =>
  [...(vehicle_prices ?? [])]
    .sort((a, b) => b.created_at.getTime() - a.created_at.getTime())
    .map((item) => ({
      id: item.id,
      price: item.price,
      status: item.status,
      created_at: item.created_at,
    }));

const vehicle_catalog_relations = {
  features: true,
  images: true,
  traction: true,
  vehicle_type: true,
  category: true,
  color: true,
  dgt_label: true,
  warranty_type: true,
  cuotas: true,
  services: true,
  profile: true,
} as const;

const map_vehicle_list_images = (
  images: VehicleImagesEntity[] | undefined,
): VehicleListItemImage[] =>
  [...(images ?? [])]
    .filter((image) => image.status === "ready" && image.url !== null)
    .sort((a, b) => a.order - b.order)
    .map((image) => ({ id: image.id, url: image.url ?? "", order: image.order }));

/** URL absoluta: los vídeos legacy guardan el pathname del objeto en R2. */
const to_public_media_url = (stored: string | null): string | null => {
  const value = stored?.trim();
  if (!value) {
    return null;
  }
  if (/^https?:\/\//i.test(value)) {
    return value;
  }
  return `${envs.R2_PUBLIC_URL.replace(/\/$/, "")}/${value.replace(/^\/+/, "")}`;
};

const map_vehicle_videos = (
  videos: VideosEntity[] | undefined,
): VehicleDetailVideo[] =>
  [...(videos ?? [])]
    .sort((a, b) => a.order - b.order)
    .map((video) => ({
      id: video.id,
      url: video.status === "ready" ? to_public_media_url(video.url) : null,
      thumbnail_url: to_public_media_url(video.thumbnail_url as string | null),
      status: video.status,
      duration_s: video.duration_s,
      width: video.width,
      height: video.height,
      order: video.order,
    }));

const map_version_summary = (entity: VehicleEntity): VehicleVersionSummary => ({
  make_name: entity.version.make.name,
  model_name: entity.version.model.name,
  version_name: entity.version.name,
  fuel_name: entity.version.fuel_type.name,
});

/**
 * La versión puede existir en varios años: el año real es el del vehículo.
 * Se sobreescribe `version.year_id`/`version.year` para no romper clientes
 * que aún leen el año desde la versión.
 */
const map_vehicle_version = (entity: VehicleEntity): VersionEntity => {
  const version = entity.version;
  if (!version || entity.year_id == null) {
    return version;
  }
  return {
    ...version,
    year_id: entity.year_id,
    year: entity.year ?? version.year,
  };
};

const resolve_listing_is_premium = (entity: VehicleEntity): boolean => {
  if (entity.dealership_id != null) {
    return true;
  }
  return entity.profile.user.is_admin;
};

const resolve_vehicle_publisher_email = (entity: VehicleEntity): string =>
  entity.profile.user.email;

function entity_to_list_item(entity: VehicleEntity): VehicleListItem {
  return {
    id: entity.id,
    is_premium: resolve_listing_is_premium(entity),
    ref: entity.ref,
    price: get_active_price(entity),
    mileage: entity.mileage,
    lat: Number(entity.lat),
    lng: Number(entity.lng),
    condition: entity.condition,
    // Regla activa: un destacado expirado sin barrer por el job ya no cuenta.
    is_featured: isFeaturedActive({
      is_featured: entity.is_featured,
      featured_expires_at: entity.featured_expires_at,
    }),
    version_summary: map_version_summary(entity),
    created_at: entity.created_at,
    publisher_type: entity.publisher_type,
    power: entity.power,
    transmission_type: entity.transmission_type,
    displacement: entity.displacement,
    show_first_cuota: entity.show_first_cuota,
    by_brand_warranty: entity.by_brand_warranty,
    show_exact_location: entity.show_exact_location,
    show_review_collab: entity.show_review_collab,
    finance_price: entity.finance_price,
    offer_financing: entity.offer_financing,
    financing_offer: null,
    dealership: entity.dealership,
    images: map_vehicle_list_images(entity.images),
    features: entity.features && entity.features.length > 0 ? (entity.features).map((feature) => ({
      id: feature.id,
      name: feature.name,
      slug: feature.slug,
    })) : [],
    services: entity.services && entity.services.length > 0 ? (entity.services).map((service) => ({
      id: service.id,
      name: service.name,
      slug: service.slug,
    })) : [],
    vehicle_type: entity.vehicle_type
      ? {
        id: entity.vehicle_type.id,
        name: entity.vehicle_type.name,
        slug: entity.vehicle_type.slug,
      }
      : null,
    category: entity.category
      ? {
        id: entity.category.id,
        name: entity.category.name,
        slug: entity.category.slug,
      }
      : null,
    color: entity.color
      ? {
        id: entity.color.id,
        name: entity.color.name,
        slug: entity.color.slug,
        hex_code: entity.color.hex_code,
      }
      : null,
    dgt_label: entity.dgt_label
      ? {
        id: entity.dgt_label.id,
        name: entity.dgt_label.name,
        code: entity.dgt_label.code,
        slug: entity.dgt_label.slug,
      }
      : null,
    warranty_type: entity.warranty_type
      ? {
        id: entity.warranty_type.id,
        name: entity.warranty_type.name,
        slug: entity.warranty_type.slug,
      }
      : null,
    cuotas:
      entity.cuotas.length > 0
        ? entity.cuotas.map((c) => ({
          id: c.id,
          name: c.name,
          slug: c.slug,
          value: c.value,
        }))
        : [],
    publisher: {
      id: entity.profile.id,
      name: entity.profile.name,
      avatar_url: entity.profile.avatar_url ?? "",
    },
    version: map_vehicle_version(entity),
  };
}

const pathname_to_compound_path = (pathname: string): string =>
  pathname.trim().replace(/^\/+/, "");

const is_public_http_url = (value: string): boolean => {
  const normalized = value.trim().toLowerCase();
  return (
    normalized.startsWith("http://") || normalized.startsWith("https://")
  );
};

const resolve_admin_form_image_storage_path = (
  image: VehicleImagesEntity,
): string => {
  const source_path = image.source_path?.trim() ?? "";
  if (source_path && !is_public_http_url(source_path)) {
    return pathname_to_compound_path(source_path);
  }

  const url = image.url?.trim() ?? "";
  if (url && !is_public_http_url(url)) {
    return pathname_to_compound_path(url);
  }

  return "";
};

const resolve_admin_form_image_preview = (
  image: VehicleImagesEntity,
): string | undefined => {
  const url = image.url?.trim();
  if (url && is_public_http_url(url)) {
    return url;
  }
  return undefined;
};

const map_admin_vehicle_form_images = (
  images: VehicleImagesEntity[] | undefined,
): AdminVehicleDetail["images"] =>
  [...(images ?? [])]
    .filter((image) => image.url !== null)
    .sort((a, b) => a.order - b.order)
    .map((image, index) => ({
      id: image.id,
      path: resolve_admin_form_image_storage_path(image),
      preview_url: resolve_admin_form_image_preview(image),
      order: index,
    }));

function entity_to_admin_vehicle_detail(entity: VehicleEntity): AdminVehicleDetail {
  const base = entity_to_primitives(entity);
  const active_price = get_active_price(entity);

  return {
    id: base.id,
    vin_code: base.vin_code ?? null,
    vehicle_type_id: base.vehicle_type_id,
    category_id: base.category_id,
    description: base.description,
    price: active_price,
    vehicle_prices: map_vehicle_prices_history(entity.vehicle_prices),
    mileage: base.mileage,
    condition: base.condition,
    lat: base.lat,
    lng: base.lng,
    version_id: base.version_id,
    version_catalog: {
      make_id: entity.version.make_id,
      model_id: entity.version.model_id,
      body_type_id: entity.version.body_type_id,
      fuel_type_id: entity.version.fuel_type_id,
      year_id: entity.year_id,
    },
    traction_id: base.traction_id,
    transmission_type: base.transmission_type,
    power: base.power,
    displacement: base.displacement,
    autonomy: base.autonomy,
    battery_capacity: base.battery_capacity,
    time_to_charge: base.time_to_charge,
    license_plate: base.license_plate,
    publisher_type: base.publisher_type,
    phone_code: base.phone_code ?? "",
    phone: base.phone ?? "",
    has_whatsapp: base.has_whatsapp ?? false,
    show_phone: base.show_phone ?? true,
    email: resolve_vehicle_publisher_email(entity),
    features_ids: base.features_ids,
    services_ids: base.services_ids,
    color_id: base.color_id,
    dgt_label_id: base.dgt_label_id,
    warranty_type_id: base.warranty_type_id,
    cuota_ids: base.cuota_ids,
    images: map_admin_vehicle_form_images(entity.images),
    videos: map_vehicle_videos(entity.videos),
  };
}

function entity_to_vehicle_detail(entity: VehicleEntity, dealership_members: DealershipMembersEntity[], profile_id?: string): VehicleDetail {
  const base = entity_to_list_item(entity);
  const membership = dealership_members.find(
    (member) => member.profile_id === entity.profile.id,
  );
  const resolved_publisher_type = membership
    ? PUBLISHER_TYPE.DEALERSHIP
    : PUBLISHER_TYPE.PARTICULAR;
  const resolved_dealership = membership?.dealership ?? null;
  const contactVisibility = resolveVehicleContactVisibility({
    show_phone: entity.show_phone,
    has_whatsapp: entity.has_whatsapp,
    phone_code: entity.phone_code,
    phone: entity.phone,
  });

  return {
    ...base,
    show_review_collab: entity.show_review_collab,
    description: entity.description ?? "",
    publisher_type: resolved_publisher_type,
    status: entity.status,
    status_change_message: entity.status_change_message ?? null,
    is_featured: entity.is_featured,
    expires_at: entity.expires_at,
    views: entity.views,
    favorites: entity.favorites,
    shares: entity.shares,
    updated_at: entity.updated_at,
    transmission_type: entity.transmission_type,
    power: entity.power,
    displacement: entity.displacement,
    autonomy: entity.autonomy,
    battery_capacity: entity.battery_capacity,
    time_to_charge: entity.time_to_charge,
    license_plate: entity.license_plate,
    vin_code: entity.vin_code,
    version_id: entity.version_id,
    version: map_vehicle_version(entity),
    year_id: entity.year_id,
    year: entity.year ?? entity.version.year ?? null,
    traction: entity.traction
      ? {
        id: entity.traction.id,
        name: entity.traction.name,
        slug: entity.traction.slug,
      }
      : null,
    phone_code: entity.profile.id === profile_id ? entity.phone_code : null,
    phone: entity.profile.id === profile_id ? entity.phone : null,
    has_whatsapp: entity.has_whatsapp,
    show_phone: entity.show_phone,
    show_whatsapp: contactVisibility.show_whatsapp,
    email: resolve_vehicle_publisher_email(entity),
    profile_id: entity.profile.id,
    suggestions: entity.suggestions,
    prices: map_vehicle_prices_history(entity.vehicle_prices),
    address: entity.address ?? null,
    address_details: entity.address_details ?? null,
    show_first_cuota: entity.show_first_cuota,
    by_brand_warranty: entity.by_brand_warranty,
    show_exact_location: entity.show_exact_location,
    finance_price: entity.finance_price,
    first_cuota: entity.first_cuota,
    dealership: resolved_dealership,
    financing_offer: null,
    videos: map_vehicle_videos(entity.videos),
  };
}

function entity_to_admin_list_item(entity: VehicleEntity): AdminVehicleListItem {
  return {
    ...entity_to_list_item(entity),
    status: entity.status,
    status_change_message: entity.status_change_message ?? null,
    publisher_type: entity.publisher_type,
    is_featured: entity.is_featured,
    expires_at: entity.expires_at,
    views: entity.views,
    favorites: entity.favorites,
    shares: entity.shares,
    updated_at: entity.updated_at,
    transmission_type: entity.transmission_type,
    power: entity.power,
    displacement: entity.displacement,
    license_plate: entity.license_plate,
    autonomy: entity.autonomy,
    battery_capacity: entity.battery_capacity,
    time_to_charge: entity.time_to_charge,
    phone_code: entity.phone_code,
    phone: entity.phone,
    email: resolve_vehicle_publisher_email(entity),
    version_id: entity.version_id,
    traction: entity.traction
      ? {
        id: entity.traction.id,
        name: entity.traction.name,
        slug: entity.traction.slug,
      }
      : null,
  };
}

function entity_to_primitives(entity: VehicleEntity): PrimitiveVehicle {
  return {
    id: entity.id,
    ref: entity.ref,
    mileage: entity.mileage,
    lat: Number(entity.lat),
    lng: Number(entity.lng),
    condition: entity.condition,
    description: entity.description ?? "",
    version_id: entity.version_id,
    year_id: entity.year_id,
    status: entity.status,
    status_change_message: entity.status_change_message ?? null,
    is_featured: entity.is_featured,
    featured_expires_at: entity.featured_expires_at ?? null,
    featured_boost_weight: entity.featured_boost_weight ?? null,
    expires_at: entity.expires_at,
    scheduled_publish_at: entity.scheduled_publish_at ?? null,
    renewed_at: entity.renewed_at ?? null,
    views: entity.views,
    favorites: entity.favorites,
    shares: entity.shares,
    created_at: entity.created_at,
    updated_at: entity.updated_at,
    publisher_type: entity.publisher_type,
    transmission_type: entity.transmission_type,
    phone_code: entity.phone_code,
    phone: entity.phone,
    has_whatsapp: entity.has_whatsapp,
    show_phone: entity.show_phone,
    email: resolve_vehicle_publisher_email(entity) || null,
    traction_id: entity.traction?.id ?? entity.traction_id ?? null,
    power: entity.power,
    displacement: entity.displacement,
    autonomy: entity.autonomy,
    battery_capacity: entity.battery_capacity,
    time_to_charge: entity.time_to_charge,
    license_plate: entity.license_plate,
    vin_code: entity.vin_code,
    features_ids: entity.features && entity.features.length > 0 ? (entity.features).map((feature) => feature.id) : [],
    services_ids: entity.services && entity.services.length > 0 ? (entity.services).map((service) => service.id) : [],
    vehicle_type_id: entity.vehicle_type?.id ?? entity.vehicle_type_id ?? null,
    category_id: entity.category?.id ?? entity.category_id ?? null,
    color_id: entity.color?.id ?? entity.color_id ?? null,
    dgt_label_id: entity.dgt_label?.id ?? entity.dgt_label_id ?? null,
    warranty_type_id: entity.warranty_type?.id ?? entity.warranty_type_id ?? null,
    cuota_ids:
      entity.cuotas.length > 0
        ? entity.cuotas.map((c) => c.id)
        : [],
    suggestions: entity.suggestions,
    profile_id: entity.profile_id ?? undefined,
    dealership_id: entity.dealership_id ?? undefined,
    finance_price: entity.finance_price,
    first_cuota: entity.first_cuota,
    show_exact_location: entity.show_exact_location,
    by_brand_warranty: entity.by_brand_warranty,
    show_first_cuota: entity.show_first_cuota,
    show_review_collab: entity.show_review_collab,
    offer_financing: entity.offer_financing,
    address: entity.address ?? null,
    address_details: entity.address_details ?? null,
  };
}

/**
 * Claves de `PrimitiveVehicle` que no se copian tal cual a la entity: `id` se
 * fija aparte, `created_at` lo genera la BD y los `*_ids` se resuelven
 * como relaciones many-to-many.
 */
const NON_PATCHABLE_VEHICLE_FIELDS = new Set<string>([
  "id",
  "created_at",
  "features_ids",
  "services_ids",
  "cuota_ids",
  "tracking",
  "email",
]);

@Injectable()
export class TypeOrmVehicleRepository {
  constructor(
    @InjectRepository(VehicleEntity)
    private readonly vehicle_repository: Repository<VehicleEntity>,
    @InjectRepository(MakeEntity)
    private readonly make_repository: Repository<MakeEntity>,
    @InjectRepository(FeaturesEntity)
    private readonly features_repository: Repository<FeaturesEntity>,
    @InjectRepository(ServiceEntity)
    private readonly service_repository: Repository<ServiceEntity>,
    @InjectRepository(VehicleTypeEntity)
    private readonly vehicle_type_repository: Repository<VehicleTypeEntity>,
    @InjectRepository(ColorEntity)
    private readonly color_repository: Repository<ColorEntity>,
    @InjectRepository(DgtLabelEntity)
    private readonly dgt_label_repository: Repository<DgtLabelEntity>,
    @InjectRepository(WarrantyTypeEntity)
    private readonly warranty_type_repository: Repository<WarrantyTypeEntity>,
    @InjectRepository(TractionEntity)
    private readonly traction_repository: Repository<TractionEntity>,
    @InjectRepository(CuotaEntity)
    private readonly cuota_repository: Repository<CuotaEntity>,
    @InjectRepository(CategoryEntity)
    private readonly category_repository: Repository<CategoryEntity>,
    @InjectRepository(CatalogModelEntity)
    private readonly model_repository: Repository<CatalogModelEntity>,
    @InjectRepository(DealershipMembersEntity)
    private readonly dealership_members_repository: Repository<DealershipMembersEntity>,
    @InjectRepository(VehiclePriceEntity)
    private readonly vehicle_price_repository: Repository<VehiclePriceEntity>,
    @InjectRepository(get_vehicle_images_entity())
    private readonly vehicle_images_repository: Repository<VehicleImagesEntity>,
    private readonly vehicle_analytics_repository: TypeOrmVehicleAnalyticsRepository,
  ) {
  }

  private trim_slug_array(value: string[] | undefined): string[] {
    if (!Array.isArray(value) || value.length === 0) {
      return [];
    }
    return value.map((s) => s.trim()).filter((s) => s.length > 0);
  }

  private async lookupMakeSlugsForModelSlugs(
    models_slugs: string[],
  ): Promise<string[]> {
    if (models_slugs.length === 0) {
      return [];
    }
    const rows = await this.model_repository
      .createQueryBuilder("catalog_model")
      .innerJoin(MakeEntity, "make", "make.id = catalog_model.make_id")
      .select("make.slug", "make_slug")
      .where("catalog_model.slug IN (:...models_slugs)", { models_slugs })
      .getRawMany<{ make_slug: string }>();
    return [...new Set(rows.map((row) => row.make_slug))];
  }

  private async resolveMakeModelFilterModeForFilter(
    filter: VehicleFilter,
  ): Promise<MakeModelFilterMode | undefined> {
    const makes_slugs = this.trim_slug_array(filter.makes_slugs);
    const models_slugs = this.trim_slug_array(filter.models_slugs);
    if (makes_slugs.length === 0 || models_slugs.length === 0) {
      return undefined;
    }
    const model_make_slugs = await this.lookupMakeSlugsForModelSlugs(models_slugs);
    return resolveMakeModelFilterMode(makes_slugs, model_make_slugs);
  }

  private async assert_feature_ids_exist(feature_ids: string[]): Promise<void> {
    const unique_ids = unique_string_ids(feature_ids);
    if (unique_ids.length === 0) {
      return;
    }
    const found = await this.features_repository.findBy({ id: In(unique_ids) });
    if (found.length !== unique_ids.length) {
      const found_set = new Set(found.map((f) => f.id));
      const missing = unique_ids.filter((id) => !found_set.has(id));
      throw new InvalidVehicleFeatureIdsException(missing);
    }
  }

  private async assert_cuota_ids_exist(cuota_ids: string[]): Promise<void> {
    const unique_ids = unique_string_ids(cuota_ids);
    if (unique_ids.length === 0) {
      return;
    }
    const found = await this.cuota_repository.findBy({ id: In(unique_ids) });
    if (found.length !== unique_ids.length) {
      const found_set = new Set(found.map((c) => c.id));
      const missing = unique_ids.find((id) => !found_set.has(id));
      throw new InvalidVehicleCatalogIdException("cuota_ids", missing ?? "");
    }
  }

  private async assert_service_ids_exist(service_ids: string[]): Promise<void> {
    const unique_ids = unique_string_ids(service_ids);
    if (unique_ids.length === 0) {
      return;
    }
    const found = await this.service_repository.findBy({ id: In(unique_ids) });
    if (found.length !== unique_ids.length) {
      const found_set = new Set(found.map((s) => s.id));
      const missing = unique_ids.filter((id) => !found_set.has(id));
      throw new InvalidVehicleServiceIdsException(missing);
    }
  }

  private async assert_optional_fk<T extends { id: string }>(
    repo: Repository<T>,
    id: string | null | undefined,
    field: string,
  ): Promise<void> {
    if (id === null || id === undefined) {
      return;
    }
    const found = await repo.findOne({
      where: { id } as FindOptionsWhere<T>,
    });
    if (!found) {
      throw new InvalidVehicleCatalogIdException(field, id);
    }
  }

  private async assert_vehicle_catalog_refs(p: PrimitiveVehicle): Promise<void> {
    await this.assert_feature_ids_exist(p.features_ids);
    await this.assert_service_ids_exist(p.services_ids);
    await this.assert_optional_fk(
      this.vehicle_type_repository,
      p.vehicle_type_id,
      "vehicle_type_id",
    );
    await this.assert_optional_fk(
      this.category_repository,
      p.category_id,
      "category_id",
    );
    await this.assert_optional_fk(this.color_repository, p.color_id, "color_id");
    await this.assert_optional_fk(
      this.dgt_label_repository,
      p.dgt_label_id,
      "dgt_label_id",
    );
    await this.assert_optional_fk(
      this.warranty_type_repository,
      p.warranty_type_id,
      "warranty_type_id",
    );
    await this.assert_cuota_ids_exist(p.cuota_ids);
    await this.assert_optional_fk(
      this.traction_repository,
      p.traction_id,
      "traction_id",
    );
  }

  private map_primitive_to_entity_payload(p: PrimitiveVehicle) {
    const feature_ids = unique_string_ids(p.features_ids);
    const service_ids = unique_string_ids(p.services_ids);
    const payload: DeepPartial<VehicleEntity> & {
      features: FeaturesEntity[];
      services: ServiceEntity[];
    } = {
      id: p.id,
      mileage: p.mileage,
      lat: p.lat,
      lng: p.lng,
      condition: p.condition,
      description: p.description,
      version_id: p.version_id,
      publisher_type: p.publisher_type,
      transmission_type: p.transmission_type,
      traction: p.traction_id
        ? this.traction_repository.create({ id: p.traction_id })
        : undefined,
      power: p.power,
      displacement: p.displacement,
      autonomy: p.autonomy,
      battery_capacity: p.battery_capacity,
      time_to_charge: p.time_to_charge,
      license_plate: p.license_plate,
      vin_code: p.vin_code,
      phone_code: p.phone_code ?? "",
      phone: p.phone ?? "",
      has_whatsapp: p.has_whatsapp ?? false,
      show_phone: p.show_phone ?? true,
      features: feature_ids.map((id) => this.features_repository.create({ id })),
      services: service_ids.map((id) => this.service_repository.create({ id })),
      vehicle_type: p.vehicle_type_id
        ? this.vehicle_type_repository.create({ id: p.vehicle_type_id })
        : null,
      category: p.category_id
        ? this.category_repository.create({ id: p.category_id })
        : null,
      color: p.color_id ? this.color_repository.create({ id: p.color_id }) : null,
      dgt_label: p.dgt_label_id
        ? this.dgt_label_repository.create({ id: p.dgt_label_id })
        : null,
      warranty_type: p.warranty_type_id
        ? this.warranty_type_repository.create({ id: p.warranty_type_id })
        : null,
      cuotas: unique_string_ids(p.cuota_ids).map((id) =>
        this.cuota_repository.create({ id }),
      ),
      profile: p.profile_id
        ? ({ id: p.profile_id } as ProfileEntity)
        : undefined,
      address: p.address ?? null,
      address_details: p.address_details ?? null,
      dealership_id: normalizeNullableUuid(p.dealership_id),
      finance_price: p.finance_price ?? null,
      first_cuota: p.first_cuota ?? null,
      show_exact_location: p.show_exact_location ?? false,
      by_brand_warranty: p.by_brand_warranty ?? false,
      show_first_cuota: p.show_first_cuota ?? false,
      show_review_collab: p.show_review_collab ?? false,
      offer_financing: p.offer_financing ?? false,
    };
    if (p.status !== undefined) {
      payload.status = p.status;
    }
    if (p.status_change_message !== undefined) {
      payload.status_change_message = p.status_change_message;
    }
    if (p.is_featured !== undefined) {
      payload.is_featured = p.is_featured;
    }
    if (p.featured_expires_at !== undefined) {
      payload.featured_expires_at = p.featured_expires_at;
    }
    if (p.featured_boost_weight !== undefined) {
      payload.featured_boost_weight = p.featured_boost_weight;
    }
    if (p.expires_at !== undefined) {
      payload.expires_at = p.expires_at;
    }
    if (p.scheduled_publish_at !== undefined) {
      payload.scheduled_publish_at = p.scheduled_publish_at;
    }
    if (p.renewed_at !== undefined) {
      payload.renewed_at = p.renewed_at;
    }
    if (p.views !== undefined) {
      payload.views = p.views;
    }
    if (p.created_at !== undefined) {
      payload.created_at = p.created_at;
    }
    if (p.updated_at !== undefined) {
      payload.updated_at = p.updated_at;
    }
    return payload;
  }

  async count_active_by_profile_id(profile_id: string): Promise<number> {
    return this.vehicle_repository.count({
      where: {
        profile: { id: profile_id },
        status: STATUS_VEHICLE.ACTIVE,
      },
    });
  }

  async count_active_by_profile_ids(profile_ids: string[]): Promise<number> {
    if (profile_ids.length === 0) {
      return 0;
    }

    return this.vehicle_repository.count({
      where: {
        profile: { id: In(profile_ids) },
        status: STATUS_VEHICLE.ACTIVE,
      },
    });
  }

  async count_featured_active_by_profile_id(profile_id: string): Promise<number> {
    return this.vehicle_repository
      .createQueryBuilder("vehicle")
      .where("vehicle.profile_id = :profile_id", { profile_id })
      .andWhere("vehicle.status = :status", { status: STATUS_VEHICLE.ACTIVE })
      .andWhere("vehicle.is_featured = :is_featured", { is_featured: true })
      .andWhere(
        "(vehicle.featured_expires_at IS NULL OR vehicle.featured_expires_at > NOW())",
      )
      .getCount();
  }

  async count_featured_active_by_profile_ids(
    profile_ids: string[],
  ): Promise<number> {
    if (profile_ids.length === 0) {
      return 0;
    }

    return this.vehicle_repository
      .createQueryBuilder("vehicle")
      .where("vehicle.profile_id IN (:...profile_ids)", { profile_ids })
      .andWhere("vehicle.status = :status", { status: STATUS_VEHICLE.ACTIVE })
      .andWhere("vehicle.is_featured = :is_featured", { is_featured: true })
      .andWhere(
        "(vehicle.featured_expires_at IS NULL OR vehicle.featured_expires_at > NOW())",
      )
      .getCount();
  }

  async findOne(id: string, profile_id?: string): Promise<VehicleDetail | null> {
    const vehicle = await this.vehicle_repository.findOne({
      where: { id },
      relations: {
        ...vehicle_catalog_relations,
        videos: true,
        profile: { user: true },
        dealership: true,
        vehicle_prices: true,
        year: true,
        version: {
          make: true,
          model: true,
          body_type: true,
          fuel_type: true,
          year: true,
        }
      },
    });
    if (!vehicle) {
      return null;
    }
    const dealership_members = await this.dealership_members_repository.find({
      where: { profile_id: vehicle.profile.id },
      relations: {
        dealership: {
          schedules: {
            open_times: true,
          },
        },
      },
    });
    return entity_to_vehicle_detail(vehicle, dealership_members, profile_id);
  }

  async findReportByIdAndProfileId(
    id: string,
    profile_id: string,
  ): Promise<VehicleReport | null> {
    const vehicle = await this.vehicle_repository.findOne({
      where: { id, profile: { id: profile_id } },
      relations: {
        images: true,
        vehicle_prices: true,
        version: {
          make: true,
          model: true,
        },
      },
    });
    if (!vehicle) {
      return null;
    }

    const stats = await this.vehicle_analytics_repository.countTotalsByVehicleId(id);
    const display_name = formatVehicleDisplayName({
      make_name: vehicle.version.make.name,
      model_name: vehicle.version.model.name,
      version_name: vehicle.version.name,
    });

    return {
      id: vehicle.id,
      display_name,
      status: vehicle.status,
      condition: vehicle.condition,
      price: get_active_price(vehicle),
      mileage: vehicle.mileage,
      created_at: vehicle.created_at,
      renewed_at: vehicle.renewed_at ?? null,
      expires_at: vehicle.expires_at,
      images: map_vehicle_list_images(vehicle.images),
      version_summary: map_version_summary(vehicle),
      price_history: map_vehicle_prices_history(vehicle.vehicle_prices),
      stats,
    };
  }

  async findAll(
    filter: VehicleFilter,
  ): Promise<PaginatedResult<VehicleListItem>> {
    const { page, limit, order_by, order_direction } = filter;
    const skip = getSkip(page, limit);
    const qb = this.vehicle_repository.createQueryBuilder("vehicle")
      .leftJoinAndSelect("vehicle.features", "features")
      .leftJoinAndSelect("vehicle.services", "services")
      .leftJoinAndSelect("vehicle.vehicle_type", "vehicle_type")
      .leftJoinAndSelect("vehicle.category", "category")
      .leftJoinAndSelect("vehicle.color", "color")
      .leftJoinAndSelect("vehicle.dgt_label", "dgt_label")
      .leftJoinAndSelect("vehicle.warranty_type", "warranty_type")
      .leftJoinAndSelect("vehicle.cuotas", "cuotas")
      .leftJoinAndSelect("vehicle.images", "images")
      .leftJoinAndSelect("vehicle.traction", "traction")
      .leftJoinAndSelect("vehicle.profile", "profile")
      .leftJoinAndSelect("profile.user", "profile_user")
      .leftJoinAndSelect("vehicle.version", "version")
      .leftJoinAndSelect("version.fuel_type", "fuel_type")
      .leftJoinAndSelect("version.make", "version_make")
      .leftJoinAndSelect("version.model", "version_model")
      .leftJoinAndSelect("vehicle.dealership", "dealership")
      .leftJoinAndSelect(
        "vehicle.vehicle_prices",
        "vehicle_prices",
        "vehicle_prices.status = :active_vehicle_price_status",
        { active_vehicle_price_status: VEHICLE_PRICE_STATUS.ACTIVE },
      );

    const make_model_filter_mode =
      await this.resolveMakeModelFilterModeForFilter(filter);

    const apply_filters_options =
      make_model_filter_mode === undefined
        ? undefined
        : { make_model_filter_mode };

    let makes_slugs: string[] = [];
    if (filter.makes_slugs && filter.makes_slugs.length > 0) {
      const makes = await this.make_repository.find({
        where: {
          slug: In(filter.makes_slugs),
        },
      });
      makes_slugs = makes.map((make) => make.slug);
    }

    let models_slugs: string[] = [];
    if (filter.models_slugs && filter.models_slugs.length > 0) {
      const models = await this.model_repository.find({
        where: {
          slug: In(filter.models_slugs),
        },
      });
      models_slugs = models.map((model) => model.slug);
    }


    applyFilters(qb, { ...filter, makes_slugs, models_slugs }, apply_filters_options);

    const order_field = order_by ?? "created_at";
    apply_public_listing_order(
      qb,
      order_field,
      order_direction,
      undefined,
      filter.featured_rotation_bucket,
    );

    const count_qb = qb.clone();
    (
      count_qb as unknown as { expressionMap: { orderBys: unknown[] } }
    ).expressionMap.orderBys = [];
    count_qb.select("COUNT(DISTINCT vehicle.id)", "cnt");

    qb.skip(skip).take(limit);

    const [count_row, rows] = await Promise.all([
      count_qb.getRawOne<{ cnt: string }>(),
      qb.getMany(),
    ]);
    const total_count = Number(count_row?.cnt ?? 0);
    const vehicles = rows.map((row) => entity_to_list_item(row));
    return new PaginatedResult(vehicles, total_count, filter.page, filter.limit);
  }

  async update(vehicle: PrimitiveVehicle): Promise<void> {
    await this.assert_vehicle_catalog_refs(vehicle);
    const payload = this.map_primitive_to_entity_payload(vehicle);
    const preloaded = await this.vehicle_repository.preload(payload);
    if (!preloaded) {
      throw new VehicleNotFoundException(vehicle.id);
    }
    try {
      await this.vehicle_repository.save(preloaded);
    } catch (error) {
      if (isVehicleRefUniqueViolation(error)) {
        throw new VehicleRefAlreadyExistsException();
      }
      throw error;
    }
  }

  /**
   * Escribe únicamente las claves presentes en `fields`. Los nombres de
   * `PrimitiveVehicle` coinciden con las columnas de la entity, así que un campo
   * nuevo no requiere tocar este método.
   */
  async patch(id: string, fields: VehicleUpdateFields): Promise<void> {
    await this.assert_patch_catalog_refs(fields);

    const payload: Record<string, unknown> = { id };
    for (const [key, value] of Object.entries(
      fields as Record<string, unknown>,
    )) {
      if (value === undefined || NON_PATCHABLE_VEHICLE_FIELDS.has(key)) {
        continue;
      }
      payload[key] = value;
    }

    if (fields.dealership_id !== undefined) {
      payload.dealership_id = normalizeNullableUuid(fields.dealership_id);
    }
    if (fields.features_ids !== undefined) {
      payload.features = unique_string_ids(fields.features_ids).map(
        (feature_id) => this.features_repository.create({ id: feature_id }),
      );
    }
    if (fields.services_ids !== undefined) {
      payload.services = unique_string_ids(fields.services_ids).map(
        (service_id) => this.service_repository.create({ id: service_id }),
      );
    }
    if (fields.cuota_ids !== undefined) {
      payload.cuotas = unique_string_ids(fields.cuota_ids).map((cuota_id) =>
        this.cuota_repository.create({ id: cuota_id }),
      );
    }

    const preloaded = await this.vehicle_repository.preload(
      payload as DeepPartial<VehicleEntity>,
    );
    if (!preloaded) {
      throw new VehicleNotFoundException(id);
    }
    try {
      await this.vehicle_repository.save(preloaded);
    } catch (error) {
      if (isVehicleRefUniqueViolation(error)) {
        throw new VehicleRefAlreadyExistsException();
      }
      throw error;
    }
  }

  private async assert_patch_catalog_refs(
    fields: VehicleUpdateFields,
  ): Promise<void> {
    if (fields.features_ids !== undefined) {
      await this.assert_feature_ids_exist(fields.features_ids);
    }
    if (fields.services_ids !== undefined) {
      await this.assert_service_ids_exist(fields.services_ids);
    }
    if (fields.cuota_ids !== undefined) {
      await this.assert_cuota_ids_exist(fields.cuota_ids);
    }
    if (fields.vehicle_type_id !== undefined) {
      await this.assert_optional_fk(
        this.vehicle_type_repository,
        fields.vehicle_type_id,
        "vehicle_type_id",
      );
    }
    if (fields.category_id !== undefined) {
      await this.assert_optional_fk(
        this.category_repository,
        fields.category_id,
        "category_id",
      );
    }
    if (fields.color_id !== undefined) {
      await this.assert_optional_fk(
        this.color_repository,
        fields.color_id,
        "color_id",
      );
    }
    if (fields.dgt_label_id !== undefined) {
      await this.assert_optional_fk(
        this.dgt_label_repository,
        fields.dgt_label_id,
        "dgt_label_id",
      );
    }
    if (fields.warranty_type_id !== undefined) {
      await this.assert_optional_fk(
        this.warranty_type_repository,
        fields.warranty_type_id,
        "warranty_type_id",
      );
    }
    if (fields.traction_id !== undefined) {
      await this.assert_optional_fk(
        this.traction_repository,
        fields.traction_id,
        "traction_id",
      );
    }
  }

  async remove(id: string): Promise<void> {
    await this.vehicle_repository.softDelete(id);
  }

  async adminFindAll(filter: AdminVehicleFilter): Promise<PaginatedResult<AdminVehicleListItem>> {
    const { page, limit, order_by, order_direction } = filter;
    const skip = getSkip(page, limit);
    const qb = this.vehicle_repository.createQueryBuilder("vehicle")
      .leftJoinAndSelect("vehicle.features", "features")
      .leftJoinAndSelect("vehicle.services", "services")
      .leftJoinAndSelect("vehicle.vehicle_type", "vehicle_type")
      .leftJoinAndSelect("vehicle.category", "category")
      .leftJoinAndSelect("vehicle.color", "color")
      .leftJoinAndSelect("vehicle.dgt_label", "dgt_label")
      .leftJoinAndSelect("vehicle.warranty_type", "warranty_type")
      .leftJoinAndSelect("vehicle.cuotas", "cuotas")
      .leftJoinAndSelect("vehicle.traction", "traction")
      .leftJoinAndSelect("vehicle.images", "images")
      .leftJoinAndSelect("vehicle.profile", "profile")
      .leftJoinAndSelect("profile.user", "profile_user")
      .leftJoinAndSelect("vehicle.version", "version")
      .leftJoinAndSelect("version.make", "version_make")
      .leftJoinAndSelect("version.fuel_type", "version_fuel_type")
      .leftJoinAndSelect("version.model", "version_model")
      .leftJoinAndSelect(
        "vehicle.vehicle_prices",
        "vehicle_prices",
        "vehicle_prices.status = :active_vehicle_price_status",
        { active_vehicle_price_status: VEHICLE_PRICE_STATUS.ACTIVE },
      );

    applyAdminFilters(qb, filter);

    const count_qb = qb.clone();
    (
      count_qb as unknown as { expressionMap: { orderBys: unknown[] } }
    ).expressionMap.orderBys = [];
    count_qb.select("COUNT(DISTINCT vehicle.id)", "cnt");
    const count_row = await count_qb.getRawOne<{ cnt: string }>();
    const total_count = Number(count_row?.cnt ?? 0);

    if (order_by) {
      qb.orderBy(`vehicle.${order_by}`, order_direction);
    }
    qb.skip(skip).take(limit);
    const rows = await qb.getMany();
    const vehicles = rows.map((row) => entity_to_admin_list_item(row));

    return new PaginatedResult(vehicles, total_count, filter.page, filter.limit);
  }

  async adminFindOne(id: string): Promise<AdminVehicleDetail | null> {
    const row = await this.vehicle_repository.findOne({
      where: { id },
      relations: {
        ...vehicle_catalog_relations,
        videos: true,
        version: true,
        vehicle_prices: true,
        profile: { user: true },
      },
    });
    if (!row) {
      return null;
    }
    return entity_to_admin_vehicle_detail(row);
  }

  async findById(id: string): Promise<PrimitiveVehicle | null> {
    const row = await this.vehicle_repository.findOne({
      where: { id },
      relations: {
        features: true,
        services: true,
        cuotas: true,
        profile: { user: true },
        traction: true,
      },
    });
    if (!row) {
      return null;
    }
    return entity_to_primitives(row);
  }

  async findActiveIdByRef(ref: string | number): Promise<string | null> {
    const row = await this.vehicle_repository.findOne({
      where: { ref: String(ref), status: STATUS_VEHICLE.ACTIVE },
      select: { id: true },
    });
    return row?.id ?? null;
  }

  /** Contacto del vendedor sin pasar por toPublicVehicleContact. */
  async findSellerContactFields(
    id: string,
  ): Promise<SellerContactFields | null> {
    const row = await this.vehicle_repository.findOne({
      where: { id },
      relations: { profile: { user: true } },
    });
    if (!row?.profile) {
      return null;
    }

    return {
      id: row.id,
      ref: row.ref,
      has_whatsapp: row.has_whatsapp,
      show_phone: row.show_phone,
      phone_code: row.phone_code,
      phone: row.phone,
      email: row.profile.user.email,
      profile_id: row.profile.id,
    };
  }

  private build_owner_stats_map(
    rows: { vehicle_id: string; current: number; previous: number }[],
  ): Map<string, { current: number; previous: number }> {
    return new Map(
      rows.map((row) => [
        row.vehicle_id,
        { current: row.current, previous: row.previous }]),
    );
  }

  private get_trend_from_map(
    map: Map<string, { current: number; previous: number }>,
    vehicle_id: string,
  ) {
    const counts = map.get(vehicle_id) ?? { current: 0, previous: 0 };
    return buildStatTrend(counts.current, counts.previous);
  }

  async findAllByProfileId(
    filter: OwnerVehicleFilter,
  ): Promise<PaginatedResult<OwnerVehicleListItem>> {
    const { page, limit, order_by, order_direction } = filter;
    const skip = getSkip(page, limit);
    const now = new Date();
    const current_start = new Date(now.getTime() - TREND_PERIOD_MS);
    const previous_start = new Date(now.getTime() - TREND_PERIOD_MS * 2);

    const qb = this.vehicle_repository
      .createQueryBuilder("vehicle")
      .leftJoinAndSelect("vehicle.images", "images")
      .leftJoinAndSelect("vehicle.version", "version")
      .leftJoinAndSelect("version.make", "version_make")
      .leftJoinAndSelect("version.model", "version_model")
      .leftJoinAndSelect("version.fuel_type", "fuel_type")
      .leftJoinAndSelect(
        "vehicle.vehicle_prices",
        "vehicle_prices",
        "vehicle_prices.status = :active_vehicle_price_status",
        { active_vehicle_price_status: VEHICLE_PRICE_STATUS.ACTIVE },
      )
      .innerJoin("vehicle.profile", "profile")
      .where("profile.id = :profile_id", { profile_id: filter.profile_id });

    if (filter.status) {
      qb.andWhere("vehicle.status = :status", { status: filter.status });
    }

    if (filter.make_id) {
      qb.andWhere("version.make_id = :make_id", { make_id: filter.make_id });
    }

    if (filter.model_id) {
      qb.andWhere("version.model_id = :model_id", { model_id: filter.model_id });
    }

    if (filter.since_created_at) {
      qb.andWhere("vehicle.created_at >= :since_created_at", {
        since_created_at: filter.since_created_at,
      });
    }

    if (filter.until_created_at) {
      qb.andWhere("vehicle.created_at <= :until_created_at", {
        until_created_at: filter.until_created_at,
      });
    }

    const count_qb = qb.clone();
    (
      count_qb as unknown as { expressionMap: { orderBys: unknown[] } }
    ).expressionMap.orderBys = [];
    count_qb.select("COUNT(DISTINCT vehicle.id)", "cnt");
    const count_row = await count_qb.getRawOne<{ cnt: string }>();
    const total_count = Number(count_row?.cnt ?? 0);

    switch (order_by) {
      case "price": {
        qb.orderBy("vehicle_prices.price", order_direction);
        break;
      }
      case "views": {
        qb.orderBy("vehicle.views", order_direction);
        break;
      }
      case "leads": {
        qb.leftJoin(
          (sub) =>
            sub
              .select("lead.vehicle_id", "vehicle_id")
              .addSelect("COUNT(*)", "leads_count")
              .from(LeadEntity, "lead")
              .groupBy("lead.vehicle_id"),
          "owner_leads_count",
          "owner_leads_count.vehicle_id = vehicle.id",
        );
        qb.orderBy("COALESCE(owner_leads_count.leads_count, 0)", order_direction);
        break;
      }
      default: {
        qb.orderBy("vehicle.created_at", order_direction);
      }
    }
    qb.skip(skip).take(limit);

    const rows = await qb.getMany();
    const vehicle_ids = rows.map((row) => row.id);

    const [views, leads, favorites, shares, phone_clicks, whatsapp_clicks] =
      await Promise.all([
        this.vehicle_analytics_repository.countViewsByVehicleIdsInPeriods(
          vehicle_ids,
          current_start,
          previous_start,
          now,
        ),
        this.vehicle_analytics_repository.countLeadsByVehicleIdsInPeriods(
          vehicle_ids,
          current_start,
          previous_start,
          now,
        ),
        this.vehicle_analytics_repository.countFavoritesByVehicleIdsInPeriods(
          vehicle_ids,
          current_start,
          previous_start,
          now,
        ),
        this.vehicle_analytics_repository.countSharesByVehicleIdsInPeriods(
          vehicle_ids,
          current_start,
          previous_start,
          now,
        ),
        this.vehicle_analytics_repository.countContactClicksByVehicleIdsInPeriods(
          vehicle_ids,
          CONTACT_CLICK_TYPE.PHONE,
          current_start,
          previous_start,
          now,
        ),
        this.vehicle_analytics_repository.countContactClicksByVehicleIdsInPeriods(
          vehicle_ids,
          CONTACT_CLICK_TYPE.WHATSAPP,
          current_start,
          previous_start,
          now,
        )]);

    const views_map = this.build_owner_stats_map(views);
    const leads_map = this.build_owner_stats_map(leads);
    const favorites_map = this.build_owner_stats_map(favorites);
    const shares_map = this.build_owner_stats_map(shares);
    const phone_clicks_map = this.build_owner_stats_map(phone_clicks);
    const whatsapp_clicks_map = this.build_owner_stats_map(whatsapp_clicks);

    const items: OwnerVehicleListItem[] = rows.map((entity) => {
      const images = map_vehicle_list_images(entity.images);
      const display_name = formatVehicleDisplayName({
        make_name: entity.version.make.name,
        model_name: entity.version.model.name,
        version_name: entity.version.name,
      });
      const is_featured_active = isFeaturedActive({
        is_featured: entity.is_featured,
        featured_expires_at: entity.featured_expires_at ?? null,
        now,
      });

      return {
        id: entity.id,
        display_name,
        price: get_active_price(entity),
        mileage: entity.mileage,
        status: entity.status,
        expires_at: entity.expires_at,
        is_expired: isVehicleExpired(entity.expires_at, now),
        days_until_expiry: getDaysUntilExpiry(entity.expires_at, now),
        can_renew: canRenewVehicle({
          status: entity.status,
          renewed_at: entity.renewed_at ?? null,
          now,
        }),
        can_schedule: canScheduleVehicle(entity.status),
        scheduled_publish_at: entity.scheduled_publish_at ?? null,
        renewed_at: entity.renewed_at ?? null,
        is_featured: entity.is_featured,
        featured_expires_at: entity.featured_expires_at ?? null,
        featured_boost_weight: entity.featured_boost_weight ?? null,
        is_featured_active,
        can_feature: canFeatureVehicle({
          status: entity.status,
          is_featured_active,
        }),
        transmission_type: entity.transmission_type,
        fuel_type: entity.version.fuel_type.slug,
        image: images[0] ?? null,
        stats: {
          views: this.get_trend_from_map(views_map, entity.id),
          leads: this.get_trend_from_map(leads_map, entity.id),
          favorites: this.get_trend_from_map(favorites_map, entity.id),
          shares: this.get_trend_from_map(shares_map, entity.id),
          phone_clicks: this.get_trend_from_map(phone_clicks_map, entity.id),
          whatsapp_clicks: this.get_trend_from_map(whatsapp_clicks_map, entity.id),
        },
        created_at: entity.created_at,
        updated_at: entity.updated_at,
      };
    });

    return new PaginatedResult(items, total_count, filter.page, filter.limit);
  }

  async profileHasApprovedAdsBefore(
    profile_id: string,
    exclude_vehicle_id?: string,
  ): Promise<boolean> {
    const qb = this.vehicle_repository
      .createQueryBuilder("vehicle")
      .innerJoin("vehicle.profile", "profile")
      .where("profile.id = :profile_id", { profile_id })
      .andWhere(
        `(vehicle.status IN (:...approved_statuses) OR vehicle.renewed_at IS NOT NULL)`,
        {
          approved_statuses: [
            STATUS_VEHICLE.ACTIVE,
            STATUS_VEHICLE.SOLD,
            STATUS_VEHICLE.ARCHIVED],
        },
      );

    if (exclude_vehicle_id) {
      qb.andWhere("vehicle.id != :exclude_vehicle_id", { exclude_vehicle_id });
    }

    const count = await qb.getCount();
    return count > 0;
  }

  async findScheduledForPublish(now: Date): Promise<PrimitiveVehicle[]> {
    const rows = await this.vehicle_repository.find({
      where: {
        status: STATUS_VEHICLE.INACTIVE,
      },
      relations: {
        features: true,
        services: true,
        cuotas: true,
        profile: { user: true },
        traction: true,
      },
    });

    return rows
      .filter(
        (row) =>
          row.scheduled_publish_at !== null &&
          row.scheduled_publish_at.getTime() <= now.getTime(),
      )
      .map((row) => entity_to_primitives(row));
  }

  async findExpiredFeatured(now: Date): Promise<PrimitiveVehicle[]> {
    const rows = await this.vehicle_repository
      .createQueryBuilder("vehicle")
      .where("vehicle.is_featured = :is_featured", { is_featured: true })
      .andWhere("vehicle.featured_expires_at IS NOT NULL")
      .andWhere("vehicle.featured_expires_at <= :now", { now })
      .leftJoinAndSelect("vehicle.features", "features")
      .leftJoinAndSelect("vehicle.services", "services")
      .leftJoinAndSelect("vehicle.cuotas", "cuotas")
      .leftJoinAndSelect("vehicle.profile", "profile")
      .leftJoinAndSelect("profile.user", "profile_user")
      .leftJoinAndSelect("vehicle.traction", "traction")
      .getMany();

    return rows.map((row) => entity_to_primitives(row));
  }

  async duplicate(source_vehicle_id: string): Promise<string> {
    const source = await this.vehicle_repository.findOne({
      where: { id: source_vehicle_id },
      relations: {
        features: true,
        services: true,
        cuotas: true,
        images: true,
        profile: true,
        traction: true,
        vehicle_prices: true,
        vehicle_type: true,
        color: true,
        dgt_label: true,
        warranty_type: true,
        category: true,
      },
    });

    if (!source) {
      throw new VehicleNotFoundException(source_vehicle_id);
    }

    const new_id = uuidv4();
    const active_price = get_active_price(source);
    const now = new Date();

    const duplicate_entity = this.vehicle_repository.create({
      id: new_id,
      description: source.description,
      mileage: source.mileage,
      condition: source.condition,
      status: STATUS_VEHICLE.PENDING,
      status_change_message: null,
      address: source.address ?? null,
      address_details: source.address_details ?? null,
      is_featured: false,
      featured_expires_at: null,
      featured_boost_weight: null,
      views: 0,
      favorites: 0,
      shares: 0,
      publisher_type: source.publisher_type,
      expires_at: new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000),
      scheduled_publish_at: null,
      renewed_at: null,
      lat: source.lat,
      lng: source.lng,
      transmission_type: source.transmission_type,
      power: source.power,
      displacement: source.displacement,
      license_plate: source.license_plate,
      vin_code: source.vin_code,
      autonomy: source.autonomy,
      battery_capacity: source.battery_capacity,
      time_to_charge: source.time_to_charge,
      phone_code: source.phone_code,
      phone: source.phone,
      category_id: source.category_id,
      version_id: source.version_id,
      year_id: source.year_id,
      traction: source.traction,
      vehicle_type: source.vehicle_type,
      color: source.color,
      dgt_label: source.dgt_label,
      warranty_type: source.warranty_type,
      features: source.features ?? [],
      services: source.services ?? [],
      cuotas: source.cuotas,
      suggestions: source.suggestions,
      profile: source.profile,
    });

    await this.vehicle_repository.save(duplicate_entity);

    if (source.images?.length) {
      for (const image of source.images) {
        await this.vehicle_images_repository.save(
          this.vehicle_images_repository.create({
            id: uuidv4(),
            url: image.url,
            vehicle_id: new_id,
          }),
        );
      }
    }

    if (active_price > 0) {
      await this.vehicle_price_repository.save(
        this.vehicle_price_repository.create({
          id: uuidv4(),
          price: active_price,
          status: VEHICLE_PRICE_STATUS.ACTIVE,
          vehicle_id: new_id,
        }),
      );
    }

    return new_id;
  }

  private createSitemapVehiclesQueryBuilder() {
    return this.vehicle_repository
      .createQueryBuilder("vehicle")
      .where("vehicle.status = :status", { status: STATUS_VEHICLE.ACTIVE })
      .andWhere("vehicle.deleted_at IS NULL");
  }

  async countSitemapVehicles(): Promise<number> {
    return this.createSitemapVehiclesQueryBuilder().getCount();
  }

  async findSitemapVehicles({
    page,
    limit,
  }: {
    page: number;
    limit: number;
  }): Promise<{
    data: { id: string; updatedAt: string; isFeatured: boolean }[];
    total: number;
  }> {
    const skip = getSkip(page, limit);
    const [rows, total] = await this.createSitemapVehiclesQueryBuilder()
      .select([
        "vehicle.id",
        "vehicle.updated_at",
        "vehicle.is_featured",
        "vehicle.featured_expires_at",
      ])
      .orderBy("vehicle.updated_at", "DESC")
      .skip(skip)
      .take(limit)
      .getManyAndCount();

    return {
      data: rows.map((row) => ({
        id: row.id,
        updatedAt: row.updated_at.toISOString(),
        isFeatured: isFeaturedActive({
          is_featured: row.is_featured,
          featured_expires_at: row.featured_expires_at,
        }),
      })),
      total,
    };
  }

  private static readonly SQL_VEHICLE_POINT =
    "ST_SetSRID(ST_MakePoint(CAST(vehicle.lng AS double precision), CAST(vehicle.lat AS double precision)), 4326)";

  private createSitemapListingBaseQueryBuilder(
    variant: VehicleListingSitemapVariant,
  ) {
    const qb = this.vehicle_repository
      .createQueryBuilder("vehicle")
      .innerJoin("vehicle.version", "catalog_ver")
      .innerJoin("make", "cat_make", "cat_make.id = catalog_ver.make_id")
      .innerJoin("model", "cat_model", "cat_model.id = catalog_ver.model_id")
      .where("vehicle.status = :status", { status: STATUS_VEHICLE.ACTIVE })
      .andWhere("vehicle.deleted_at IS NULL")
      .andWhere("vehicle.version_id IS NOT NULL");

    if (variant === "with-province") {
      qb.andWhere("vehicle.lat IS NOT NULL")
        .andWhere("vehicle.lng IS NOT NULL")
        .innerJoin(
          "provinces",
          "province",
          `ST_Intersects(${TypeOrmVehicleRepository.SQL_VEHICLE_POINT}, province.geom)`,
        );
    }

    return qb;
  }

  private buildSitemapListingGroupedQuery(
    variant: VehicleListingSitemapVariant,
  ) {
    const qb = this.createSitemapListingBaseQueryBuilder(variant)
      .select("cat_make.slug", "make_slug")
      .addSelect("cat_model.slug", "model_slug")
      .groupBy("cat_make.slug")
      .addGroupBy("cat_model.slug");

    if (variant === "with-province") {
      qb.addSelect("province.slug", "province_slug").addGroupBy("province.slug");
    }

    return qb;
  }

  async countSitemapVehicleListings({
    variant,
  }: {
    variant: VehicleListingSitemapVariant;
  }): Promise<number> {
    const grouped = this.buildSitemapListingGroupedQuery(variant);
    const count_row = await this.vehicle_repository.manager
      .createQueryBuilder()
      .select("COUNT(*)", "total")
      .from(`(${grouped.getQuery()})`, "listing_combinations")
      .setParameters(grouped.getParameters())
      .getRawOne<{ total: string }>();

    return Number(count_row?.total ?? 0);
  }

  async findSitemapVehicleListings({
    page,
    limit,
    variant,
  }: {
    page: number;
    limit: number;
    variant: VehicleListingSitemapVariant;
  }): Promise<{
    data: VehicleListingSitemapEntry[];
    total: number;
  }> {
    const skip = getSkip(page, limit);
    const grouped = this.buildSitemapListingGroupedQuery(variant)
      .orderBy("cat_make.slug", "ASC")
      .addOrderBy("cat_model.slug", "ASC");

    if (variant === "with-province") {
      grouped.addOrderBy("province.slug", "ASC");
    }

    const rows = await grouped
      .offset(skip)
      .limit(limit)
      .getRawMany<{
        make_slug: string;
        model_slug: string;
        province_slug?: string;
      }>();

    const total = await this.countSitemapVehicleListings({ variant });

    return {
      data: rows.map((row) => ({
        makeSlug: row.make_slug,
        modelSlug: row.model_slug,
        ...(variant === "with-province"
          ? { provinceSlug: row.province_slug }
          : {}),
      })),
      total,
    };
  }
}
