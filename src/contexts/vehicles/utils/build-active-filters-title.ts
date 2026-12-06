import { ActiveFilterItem } from "../types/active-filter-item";
import { ActiveFiltersResolved } from "../types/active-filters-response";
import { FindActiveFiltersDto } from "../dto/find-active-filters.dto";
import {
  CONDITION_VEHICLE,
  ConditionVehicle,
  PUBLISHER_TYPE,
  TRANSMISSION_TYPE,
  PublisherType,
  TransmissionType,
} from "../types/vehicle";
import {
  PublicListingOrderBy,
  resolve_public_listing_order_by,
} from "../validators/vehicle-listing-order.utils";

const PUBLISHER_TYPE_MAP: Record<PublisherType, string> = {
  [PUBLISHER_TYPE.PARTICULAR]: "particulares",
  [PUBLISHER_TYPE.DEALERSHIP]: "concesionarios",
};

const TRANSMISSION_TYPE_MAP: Record<TransmissionType, string> = {
  [TRANSMISSION_TYPE.MANUAL]: "manual",
  [TRANSMISSION_TYPE.AUTOMATIC]: "automático",
};

const CONDITION_MAP: Record<ConditionVehicle, string> = {
  [CONDITION_VEHICLE["0KM"]]: "0KM",
  [CONDITION_VEHICLE.NEW]: "nuevo",
  [CONDITION_VEHICLE.USED]: "usado",
};

type ListingOrderDirection = "ASC" | "DESC";

const ORDER_LABELS: Record<
  `${PublicListingOrderBy}:${ListingOrderDirection}`,
  string
> = {
  "created_at:DESC": "más recientes",
  "created_at:ASC": "más antiguos",
  "price:ASC": "más baratos",
  "price:DESC": "más caros",
  "mileage:ASC": "menor kilometraje",
  "mileage:DESC": "mayor kilometraje",
  "views:DESC": "más vistos",
  "views:ASC": "menos vistos",
  // `featured` ignora la dirección (boost + rotación).
  "featured:DESC": "destacados",
  "featured:ASC": "destacados",
};

const resolveOrderLabel = (
  order_by?: string,
  order_direction?: ListingOrderDirection,
): string => {
  const field = resolve_public_listing_order_by(order_by);
  const direction = order_direction ?? "DESC";
  return ORDER_LABELS[`${field}:${direction}`] || ORDER_LABELS["created_at:DESC"];
};

interface PushRangeOptions {
  unit?: string;
}

const capitalize = (value: string): string => {
  if (!value) {
    return value;
  }
  return value.charAt(0).toUpperCase() + value.slice(1);
};

const joinNames = (items: ActiveFilterItem[]): string | null => {
  if (items.length === 0) {
    return null;
  }
  const names = items
    .map((item) => item.name.trim())
    .filter(Boolean);
  if (names.length === 0) {
    return null;
  }
  return capitalize(names.join(", "));
};

const formatRangeValue = (value: number, unit?: string): string => {
  const formatted = Number.isInteger(value)
    ? String(value)
    : String(Math.round(value));
  return unit ? `${formatted} ${unit}` : formatted;
};

const pushRange = (
  parts: string[],
  since: number | null | undefined,
  until: number | null | undefined,
  options: PushRangeOptions = {},
): void => {
  const { unit } = options;
  if (since == null && until == null) {
    return;
  }
  if (since != null && until != null) {
    parts.push(
      `desde ${formatRangeValue(since, unit)} hasta ${formatRangeValue(until, unit)}`,
    );
    return;
  }
  if (since != null) {
    parts.push(`desde ${formatRangeValue(since, unit)}`);
    return;
  }
  parts.push(`hasta ${formatRangeValue(until ?? 0, unit)}`);
};

const pushIfPresent = (parts: string[], segment: string | null): void => {
  if (segment) {
    parts.push(segment);
  }
};

export const buildActiveFiltersTitle = (
  resolved: ActiveFiltersResolved,
  dto: FindActiveFiltersDto,
): string => {
  const parts: string[] = [];

  const makes = joinNames(resolved.makes);
  const models = joinNames(resolved.models);
  pushIfPresent(parts, makes);
  pushIfPresent(parts, models);
  pushIfPresent(parts, joinNames(resolved.categories));

  if (!makes && !models) {
    parts.push("Vehículos");
  }

  if (resolved.vehicle_type?.name) {
    parts.push(`de tipo ${capitalize(resolved.vehicle_type.name.trim())}`);
  }

  pushIfPresent(parts, joinNames(resolved.colors));

  const motorAttrs: string[] = [];
  const fuels = joinNames(resolved.fuels);
  const tractions = joinNames(resolved.tractions);
  if (fuels) {
    motorAttrs.push(fuels);
  }
  if (tractions) {
    motorAttrs.push(tractions);
  }
  if (
    Array.isArray(dto.transmission_types) &&
    dto.transmission_types.length > 0
  ) {
    const transmissionLabels = dto.transmission_types
      .map((type) => TRANSMISSION_TYPE_MAP[type])
      .filter(Boolean);
    if (transmissionLabels.length > 0) {
      motorAttrs.push(capitalize(transmissionLabels.join(", ")));
    }
  }
  if (motorAttrs.length > 0) {
    parts.push(`con ${motorAttrs.join(" ")}`);
  }

  pushRange(parts, dto.since_year, dto.until_year);
  pushRange(parts, dto.since_mileage, dto.until_mileage, { unit: "km" });
  pushRange(parts, dto.since_price, dto.until_price, { unit: "€" });

  if (dto.condition != null && CONDITION_MAP[dto.condition]) {
    parts.push(CONDITION_MAP[dto.condition]);
  } else {
    parts.push("de segunda mano");
  }

  const locationNames = [
    ...resolved.municipalities,
    ...resolved.provinces,
    ...resolved.communities,
  ];
  const location = joinNames(locationNames);
  if (location) {
    parts.push(`en ${location}`);
  }

  pushIfPresent(parts, joinNames(resolved.services));
  pushIfPresent(parts, joinNames(resolved.warranties));
  pushIfPresent(parts, joinNames(resolved.dgt_labels));
  pushIfPresent(parts, joinNames(resolved.features));
  pushIfPresent(parts, joinNames(resolved.cuotas));

  if (
    Array.isArray(dto.publisher_types) &&
    dto.publisher_types.length > 0
  ) {
    const publisherLabels = dto.publisher_types
      .map((type) => PUBLISHER_TYPE_MAP[type])
      .filter(Boolean);
    if (publisherLabels.length > 0) {
      parts.push(`de ${capitalize(publisherLabels.join(", "))}`);
    }
  }

  const orderLabel = resolveOrderLabel(dto.order_by, dto.order_direction);
  parts.push(orderLabel);

  return parts.join(" ").trim();
};
