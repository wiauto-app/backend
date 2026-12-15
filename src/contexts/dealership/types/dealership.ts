import { uuidv4 } from "@/src/contexts/shared/uuid-generator/uuid-generator";

import { FREE_PLAN_QUOTAS } from "@/src/contexts/billing/types/plan-quotas";
import { CreateDealershipPayload } from "../types/create-dealership.payload";
import { UpdateDealershipPayload } from "../types/update-dealership.payload";
import { toDealershipAddressDetailsResponse } from "../utils/format-dealership-address";
import type {
  DealershipAddressDetails,
  DealershipAddressDetailsResponse,
} from "./dealership-address-details";

export interface PrimitiveDealership {
  id: string;
  name: string;
  slug: string;
  avatar_url?: string;
  banner_url?: string;
  description: string;
  website_url?: string;
  email: string;
  phone_code: string;
  phone: string;
  address: string;
  /** `null` cuando las 8 columnas están vacías. */
  address_details: DealershipAddressDetails | null;
  lat?: number;
  lng?: number;
  is_featured: boolean;
  show_phone: boolean;
  rating: number | null;
  max_listings: number;
  max_photos: number;
  allow_videos: boolean;
  created_at: Date;
  updated_at: Date;
}

/** Forma de respuesta: `address_details` con `formatted_lines`. */
export interface DealershipView extends Omit<PrimitiveDealership, "address_details"> {
  address_details: DealershipAddressDetailsResponse | null;
}

export class Dealership {
  constructor(private readonly primitive_dealership: PrimitiveDealership) {}

  static create(payload: CreateDealershipPayload): Dealership {
    const today = new Date();
    return new Dealership({
      id: uuidv4(),
      name: payload.name,
      slug: payload.slug,
      avatar_url: payload.avatar_url,
      banner_url: payload.banner_url,
      description: payload.description,
      website_url: payload.website_url,
      email: payload.email,
      phone_code: payload.phone_code,
      phone: payload.phone,
      address: payload.address,
      address_details: payload.address_details ?? null,
      lat: payload.lat,
      lng: payload.lng,
      is_featured: false,
      show_phone: payload.show_phone ?? true,
      rating: null,
      max_listings: payload.max_listings ?? FREE_PLAN_QUOTAS.max_listings,
      max_photos: payload.max_photos ?? FREE_PLAN_QUOTAS.max_photos,
      allow_videos: payload.allow_videos ?? FREE_PLAN_QUOTAS.allow_videos,
      created_at: today,
      updated_at: today,
    });
  }

  update(payload: UpdateDealershipPayload): Dealership {
    return new Dealership({
      ...this.primitive_dealership,
      ...payload,
      // Sin la clave (o con `undefined`) se conserva la dirección detallada actual.
      address_details:
        payload.address_details === undefined
          ? this.primitive_dealership.address_details
          : payload.address_details,
      updated_at: new Date(),
    });
  }

  static fromPrimitives(primitive: PrimitiveDealership): Dealership {
    return new Dealership(primitive);
  }

  toPrimitives(): PrimitiveDealership {
    return { ...this.primitive_dealership };
  }

  toView(): DealershipView {
    const primitives = this.toPrimitives();
    return {
      ...primitives,
      address_details: toDealershipAddressDetailsResponse(
        primitives.address_details,
        primitives.address,
      ),
    };
  }
}
