import { ConflictException, NotFoundException } from "@nestjs/common";

import { MeSessionCacheService } from "@/src/contexts/auth/services/me-session-cache.service";
import { Injectable } from "@/src/contexts/shared/dependency-injectable/injectable";
import { TypeOrmProfileRepository } from "@/src/contexts/profiles/repositories/typeorm.profile-repository";
import { PaginatedResult } from "@/src/contexts/shared/types/paginated-result.vo";
import { RemoveFilesService } from "@/src/contexts/shared/file/services/remove-files.service";
import { STORAGE_DIRECTORIES } from "@/src/contexts/shared/file/storage-directories";
import { slugify } from "@/src/contexts/shared/slugify-string/slugify";

import { Dealership, DealershipView, PrimitiveDealership } from "../types/dealership";
import { DealershipNotFoundException } from "../exceptions/dealership-not-found.exception";
import { DealershipsFilter } from "../types/dealerships.filter";
import { CreateDealershipPayload } from "../types/create-dealership.payload";
import { UpdateDealershipPayload } from "../types/update-dealership.payload";
import { DealershipAdminList } from "../types/dealership-admin-list";
import { DealershipDetail } from "../types/dealership-detail";
import { TypeOrmDealershipMemberRepository } from "@/src/contexts/dealership/repositories/typeorm.dealership-member-repository";
import { TypeOrmDealershipRepository } from "@/src/contexts/dealership/repositories/typeorm.dealership-repository";
import { CreateDealershipDto } from "../dto/create-dealership.dto";
import { CreateMyDealershipDto } from "../dto/create-my-dealership.dto";
import { FindAllDealershipDto } from "../dto/find-all-dealership.dto";
import { FindOneDealershipBySlugDto } from "../dto/find-one-dealership-by-slug.dto";
import { FindOneDealershipDto } from "../dto/find-one-dealership.dto";
import { RemoveDealershipDto } from "../dto/remove-dealership.dto";
import { UpdateDealershipDto } from "../dto/update-dealership.dto";
import { DealershipMembersService } from "./dealership-members.service";
import { DealershipScheduleService } from "./dealership-schedule.service";
import { normalizeDealershipWebsiteUrl } from "../utils/normalize-dealership-website-url";
import { VehiclePublisherSyncService } from "@/src/contexts/vehicles/services/vehicle-publisher-sync.service";
import { AdminDealershipMinimalInput } from "../dto/admin-dealership-minimal.dto";
import { AddressLookupService } from "@/src/contexts/locations/geocoding/services/address-lookup.service";
import type { DealershipAddressDetails } from "../types/dealership-address-details";
import { DealershipAddressDetailsDto } from "../dto/dealership-address.dto";
import {
  composeDealershipAddress,
  emptyDealershipAddressDetails,
  isDealershipAddressDetailsEmpty,
  normalizeDealershipAddressDetails,
} from "../utils/format-dealership-address";

const roundCoordinate = (value: number | null | undefined): string | null =>
  value == null || Number.isNaN(Number(value)) ? null : Number(value).toFixed(6);

/** Compara coordenadas redondeadas a 6 decimales (la base devuelve decimales como texto). */
const samePoint = (
  a: number | null | undefined,
  b: number | null | undefined,
): boolean => roundCoordinate(a) === roundCoordinate(b);

/** `null` si las 8 claves quedan vacías (se guardan todas a null). */
const detailsOrNull = (
  details: DealershipAddressDetails,
): DealershipAddressDetails | null =>
  isDealershipAddressDetailsEmpty(details) ? null : details;

export interface DealershipMembershipSummary {
  dealership_id: string;
  dealership_name: string;
  billing_plan_id: string | null;
  role: "owner" | "admin" | "member";
}

@Injectable()
export class DealershipService {
  constructor(
    private readonly dealership_repository: TypeOrmDealershipRepository,
    private readonly dealership_member_repository: TypeOrmDealershipMemberRepository,
    private readonly dealership_members_service: DealershipMembersService,
    private readonly dealership_schedule_service: DealershipScheduleService,
    private readonly remove_image_service: RemoveFilesService,
    private readonly profileRepository: TypeOrmProfileRepository,
    private readonly meSessionCacheService: MeSessionCacheService,
    private readonly vehicle_publisher_sync_service: VehiclePublisherSyncService,
    private readonly address_lookup_service: AddressLookupService,
  ) {}

  async create(
    create_dealership_dto: CreateDealershipDto,
  ): Promise<DealershipView> {
    const payload = await this.toCreatePayload(create_dealership_dto);
    const dealership = Dealership.create(payload);
    await this.dealership_repository.save(dealership);

    await this.dealership_members_service.sync({
      dealership_id: dealership.toPrimitives().id,
      members: create_dealership_dto.members,
    });

    return dealership.toView();
  }

  async createMy(
    profile_id: string,
    create_my_dealership_dto: CreateMyDealershipDto,
  ): Promise<DealershipView> {
    const existing_membership =
      await this.dealership_member_repository.findOneByProfileId(profile_id);

    if (existing_membership) {
      throw new ConflictException("Ya perteneces a una concesionaria");
    }

    return this.create({
      ...create_my_dealership_dto,
      members: [{ profile_id, role: "owner" }],
    });
  }

  /**
   * Garantiza que el perfil pertenezca a un concesionario. Si ya es miembro no
   * crea nada (ignora `minimal_data`). Si no, crea uno con `minimal_data` o, sin
   * datos, un stub a partir del perfil.
   */
  async ensureForProfile(
    profile_id: string,
    minimal_data?: AdminDealershipMinimalInput,
  ): Promise<void> {
    const existingMembership =
      await this.dealership_member_repository.findOneByProfileId(profile_id);
    if (existingMembership) {
      await this.vehicle_publisher_sync_service.syncForProfile(profile_id);
      return;
    }

    if (minimal_data) {
      await this.create({
        name: minimal_data.name.trim(),
        email: minimal_data.email.trim(),
        phone_code: minimal_data.phone_code,
        phone: minimal_data.phone,
        address: minimal_data.address.trim(),
        description: "",
        show_phone: true,
        members: [{ profile_id, role: "owner" }],
      });
      return;
    }

    const profile = await this.profileRepository.findOne(profile_id);
    if (!profile?.user) {
      throw new NotFoundException("Perfil no encontrado");
    }

    const nameFromProfile = `${profile.name ?? ""} ${profile.last_name ?? ""}`.trim();
    const name = nameFromProfile || profile.name || "Concesionaria";

    await this.create({
      name,
      email: profile.user.email,
      phone_code: profile.phone_code || "+34",
      phone: profile.phone || "600000000",
      address: "Pendiente de completar",
      description: "",
      ...(profile.avatar_url ? { avatar_url: profile.avatar_url } : {}),
      members: [{ profile_id, role: "owner" }],
    });
  }

  async findMembershipSummaryByProfileId(
    profile_id: string,
  ): Promise<DealershipMembershipSummary | null> {
    const membership =
      await this.dealership_member_repository.findOneWithDealershipByProfileId(
        profile_id,
      );
    if (!membership) {
      return null;
    }
    return {
      dealership_id: membership.dealership_id,
      dealership_name: membership.dealership.name,
      billing_plan_id: membership.dealership.billing_plan_id ?? null,
      role: membership.role,
    };
  }

  /** Solo el propietario vincula el plan de facturación al concesionario. */
  async linkBillingPlanForProfile(
    profile_id: string,
    plan_id: string,
  ): Promise<void> {
    const membership =
      await this.dealership_member_repository.findOneByProfileId(profile_id);
    if (!membership || membership.role !== "owner") {
      return;
    }
    await this.dealership_repository.updateBillingPlanId(
      membership.dealership_id,
      plan_id,
    );
  }

  /**
   * Quita el plan del concesionario del propietario solo si sigue siendo
   * `plan_id` (no pisa un plan distinto asignado después).
   */
  async unlinkBillingPlanForProfile(
    profile_id: string,
    plan_id: string,
  ): Promise<void> {
    const summary = await this.findMembershipSummaryByProfileId(profile_id);
    if (
      !summary ||
      summary.role !== "owner" ||
      summary.billing_plan_id !== plan_id
    ) {
      return;
    }
    await this.dealership_repository.updateBillingPlanId(
      summary.dealership_id,
      null,
    );
  }

  async findAll(
    find_all_dealership_dto: FindAllDealershipDto,
  ): Promise<PaginatedResult<DealershipAdminList>> {
    const filter = new DealershipsFilter({ ...find_all_dealership_dto });
    return this.dealership_repository.findAll(filter);
  }

  async findOne(
    find_one_dealership_dto: FindOneDealershipDto,
  ): Promise<DealershipDetail> {
    const dealership = await this.dealership_repository.findOne(
      find_one_dealership_dto.id,
    );
    if (!dealership) {
      throw new DealershipNotFoundException(find_one_dealership_dto.id);
    }

    const members = await this.dealership_members_service.findTeam(
      find_one_dealership_dto.id,
    );
    const schedules =
      await this.dealership_schedule_service.findByDealershipId(
        find_one_dealership_dto.id,
      );
    const aggregates =
      await this.dealership_repository.findPublicAggregatesById(
        find_one_dealership_dto.id,
      );

    return {
      ...dealership.toView(),
      members,
      schedules,
      reviews_count: aggregates.reviews_count,
      vehicles_count: aggregates.vehicles_count,
    };
  }

  async findOneBySlug(
    find_one_dealership_by_slug_dto: FindOneDealershipBySlugDto,
  ): Promise<DealershipDetail> {
    const dealership = await this.dealership_repository.findOneBySlug(
      find_one_dealership_by_slug_dto.slug,
    );
    if (!dealership) {
      throw new DealershipNotFoundException(
        find_one_dealership_by_slug_dto.slug,
      );
    }

    const primitives = dealership.toView();
    const members = await this.dealership_members_service.findTeam(primitives.id);
    const schedules =
      await this.dealership_schedule_service.findByDealershipId(primitives.id);

    const should_hide_phone = primitives.show_phone === false;
    const aggregates =
      await this.dealership_repository.findPublicAggregatesById(primitives.id);

    return {
      ...primitives,
      phone: should_hide_phone ? "" : primitives.phone,
      phone_code: should_hide_phone ? "" : primitives.phone_code,
      members,
      schedules,
      reviews_count: aggregates.reviews_count,
      vehicles_count: aggregates.vehicles_count,
    };
  }

  async update(
    update_dealership_dto: UpdateDealershipDto,
  ): Promise<DealershipView> {
    const { id, members, address_details, ...patch_fields } =
      update_dealership_dto;
    const dealership = await this.dealership_repository.findOne(id);
    if (!dealership) {
      throw new DealershipNotFoundException(id);
    }

    const payload: UpdateDealershipPayload = { ...patch_fields };

    const address_update = await this.resolveAddressUpdate(
      dealership.toPrimitives(),
      { ...patch_fields, address_details },
    );
    if (address_update) {
      payload.address_details = address_update.address_details;
      if (address_update.address !== undefined) {
        payload.address = address_update.address;
      }
    }

    if (patch_fields.description !== undefined) {
      payload.description = patch_fields.description.trim();
    }

    if (patch_fields.website_url !== undefined) {
      payload.website_url = normalizeDealershipWebsiteUrl(
        patch_fields.website_url,
      );
    }

    if (patch_fields.name !== undefined) {
      payload.slug = await this.buildUniqueSlug(patch_fields.name, id);
    }

    const updated = dealership.update(payload);
    await this.dealership_repository.update(updated);

    if (members !== undefined) {
      await this.dealership_members_service.sync({
        dealership_id: id,
        members,
      });
    }

    await this.invalidateMeCacheForDealershipMembers(id);

    return updated.toView();
  }

  /**
   * Reglas de guardado de la dirección detallada (contrato compartido):
   * 1. Con `address_details`: se guarda; `address` se recompone solo si hay
   *    `route`. Sin `route` se conserva el `address` enviado (recortado) o,
   *    si llega vacío, el guardado.
   * 2. Sin él y con el punto distinto (6 decimales): provincia y municipio por
   *    PostGIS; el resto a null.
   * 3. Sin él, mismo punto y `address` distinto: calle, número y extra a null;
   *    se conserva la zona.
   * 4. Sin cambios: no se toca (`null` como resultado).
   */
  private async resolveAddressUpdate(
    current: PrimitiveDealership,
    patch: {
      address?: string;
      lat?: number;
      lng?: number;
      address_details?: DealershipAddressDetailsDto | null;
    },
  ): Promise<{
    address_details: DealershipAddressDetails | null;
    address?: string;
  } | null> {
    if (patch.address_details) {
      const details = normalizeDealershipAddressDetails(patch.address_details);
      // Con calle se recompone `address`; sin calle se conserva el texto del
      // cliente (o el guardado si llega vacío) para no perderlo tras el backfill.
      const sent_address = patch.address?.trim() ?? "";
      const next_address = details.route
        ? composeDealershipAddress(details)
        : sent_address;
      return {
        address_details: detailsOrNull(details),
        address: next_address || current.address,
      };
    }

    const next_lat = patch.lat ?? current.lat;
    const next_lng = patch.lng ?? current.lng;
    const point_changed =
      !samePoint(next_lat, current.lat) || !samePoint(next_lng, current.lng);

    if (point_changed) {
      return {
        address_details: await this.resolveAreaOnlyDetails(next_lat, next_lng),
      };
    }

    const address_changed =
      patch.address !== undefined &&
      patch.address.trim() !== current.address.trim();

    if (address_changed) {
      const details = normalizeDealershipAddressDetails({
        ...current.address_details,
        route: null,
        street_number: null,
        address_extra: null,
      });
      return { address_details: detailsOrNull(details) };
    }

    return null;
  }

  /** Solo provincia y municipio por PostGIS; sin punto, todo null. */
  private async resolveAreaOnlyDetails(
    lat: number | null | undefined,
    lng: number | null | undefined,
  ): Promise<DealershipAddressDetails | null> {
    if (lat == null || lng == null) {
      return null;
    }
    const area = await this.address_lookup_service.resolveAdministrativeArea(
      Number(lat),
      Number(lng),
    );
    return detailsOrNull({
      ...emptyDealershipAddressDetails(),
      municipality: area.municipality,
      province: area.province,
    });
  }

  private async invalidateMeCacheForDealershipMembers(
    dealership_id: string,
  ): Promise<void> {
    const members =
      await this.dealership_member_repository.findAllByDealershipId(
        dealership_id,
      );

    await Promise.all(
      members.map((member) =>
        this.meSessionCacheService.invalidateByProfileId(member.profile_id),
      ),
    );
  }

  async remove(remove_dealership_dto: RemoveDealershipDto): Promise<void> {
    const dealership = await this.dealership_repository
      .findOne(remove_dealership_dto.id)
      .then((row) => row?.toPrimitives());
    if (!dealership) {
      throw new DealershipNotFoundException(remove_dealership_dto.id);
    }

    const directory = STORAGE_DIRECTORIES.DEALERSHIP_IMAGES;
    const images = [
      dealership.avatar_url ? `/${dealership.avatar_url}` : undefined,
      dealership.banner_url ? `/${dealership.banner_url}` : undefined].filter((image) => image !== undefined);
    const formated_images = images
      .filter(Boolean)
      .map((url) =>
        url
          .replace(/^\/+/, "")
          .replace(`${directory}/`, ""),
      );
    await this.dealership_repository.delete(remove_dealership_dto.id);

    await this.remove_image_service.execute({
      paths: formated_images,
      bucket_name: directory,
    });
  }

  private async buildUniqueSlug(
    name: string,
    exclude_id?: string,
  ): Promise<string> {
    const base = slugify(name) || "concesionaria";
    let candidate = base;
    let suffix = 2;

    while (true) {
      const existing =
        await this.dealership_repository.findOneBySlug(candidate);
      if (!existing) {
        return candidate;
      }

      if (exclude_id && existing.toPrimitives().id === exclude_id) {
        return candidate;
      }

      candidate = `${base}-${suffix}`;
      suffix += 1;
    }
  }

  private async toCreatePayload(
    dto: CreateDealershipDto,
  ): Promise<CreateDealershipPayload> {
    const payload = new CreateDealershipPayload();
    payload.name = dto.name;
    payload.slug = await this.buildUniqueSlug(dto.name);
    payload.avatar_url = dto.avatar_url;
    payload.banner_url = dto.banner_url;
    payload.description = dto.description?.trim() ?? "";
    payload.website_url = normalizeDealershipWebsiteUrl(dto.website_url);
    payload.email = dto.email;
    payload.phone_code = dto.phone_code;
    payload.phone = dto.phone;
    payload.address = dto.address;
    if (dto.address_details) {
      // Regla 1: se guarda lo confirmado; `address` se recompone solo con calle.
      const details = normalizeDealershipAddressDetails(dto.address_details);
      payload.address_details = detailsOrNull(details);
      payload.address = details.route
        ? composeDealershipAddress(details)
        : dto.address.trim() || dto.address;
    } else {
      // Sin detalles: con punto, provincia y municipio por PostGIS; sin punto, todo null.
      payload.address_details = await this.resolveAreaOnlyDetails(
        dto.lat,
        dto.lng,
      );
    }
    payload.lat = dto.lat;
    payload.lng = dto.lng;
    payload.show_phone = dto.show_phone;
    payload.max_listings = dto.max_listings;
    payload.max_photos = dto.max_photos;
    payload.allow_videos = dto.allow_videos;
    return payload;
  }
}
