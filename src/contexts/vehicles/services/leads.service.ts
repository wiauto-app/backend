import { Logger } from "@nestjs/common";

import { Injectable } from "@/src/contexts/shared/dependency-injectable/injectable";
import { ValidationException } from "@/src/contexts/shared/exceptions/validation.exception";
import { NotificationChannelDispatcher } from "@/src/contexts/alerts/services/notification-channel-dispatcher.service";
import { ChatMessageService } from "@/src/contexts/chat/services/chat-message.service";
import { ChatService } from "@/src/contexts/chat/services/chat.service";
import { CHAT_TYPE, Chat } from "@/src/contexts/chat/types/chat";
import { CHAT_MESSAGE_TYPE } from "@/src/contexts/chat/types/chatMessage";
import { ChatAlreadyExistsException } from "@/src/contexts/chat/exceptions/chat-already-exist.exception";
import { TypeOrmChatRepository } from "@/src/contexts/chat/repositories/typeorm.chat-repository";
import { TypeOrmDealershipMemberRepository } from "@/src/contexts/dealership/repositories/typeorm.dealership-member-repository";
import { TypeOrmProfileRepository } from "@/src/contexts/profiles/repositories/typeorm.profile-repository";
import { UserBlocksService } from "@/src/contexts/user-blocks/services/user-blocks.service";

import {
  ANONYMOUS_BUYER_NAME,
  LEAD_TYPE,
  Lead,
  PrimitiveLead,
} from "../types/lead";
import { STATUS_VEHICLE } from "../types/vehicle";
import { VehicleNotFoundException } from "../exceptions/vehicle-not-found.exception";
import { TypeOrmVehicleRepository } from "@/src/contexts/vehicles/repositories/typeorm.vehicle-repository";
import { formatVehicleDisplayName } from "../utils/format-vehicle-display-name";
import {
  formatTransmissionLabel,
  humanizeSlug,
} from "@/src/contexts/shared/mail/mail-template.format";
import {
  TypeOrmLeadRepository,
} from "../repositories/typeorm.lead-repository";
import { LEAD_SORT_BY, type LeadTier } from "../types/lead-scoring";
import {
  toSellerLeadsListResponse,
  type SellerLeadsListResponse,
} from "../types/seller-leads-list-response";
import { EntitlementsService } from "@/src/contexts/billing/services/entitlements.service";
import { ENTITLEMENT_FEATURE } from "@/src/contexts/billing/types/entitlement-features";
import { getBooleanFromEntitlement } from "@/src/contexts/billing/types/entitlement-resolve";
import { LeadScoringService } from "./lead-scoring.service";
import { DealershipFinancingService } from "@/src/contexts/financing/services/dealership-financing.service";
import type { CreateFinancingLeadHttpDto } from "../api/v1/leads/create-financing-lead.http-dto";
import type { LeadFinancingSnapshot } from "@/src/contexts/financing/types/vehicle-financing-offer";
import { LeadAssistantLeadHookService } from "@/src/contexts/lead-assistant/services/lead-assistant-lead-hook.service";
import type { VehicleDetail } from "../types/vehicle-detail";

export interface CreateLeadInput {
  vehicle_id: string;
  name: string;
  email: string;
  phone?: string;
  phone_code?: string;
  message: string;
  buyer_profile_id?: string;
}

export interface CreateFinancingLeadInput extends CreateFinancingLeadHttpDto {
  vehicle_id: string;
  buyer_profile_id?: string;
}

interface PersistContactLeadOptions {
  type: typeof LEAD_TYPE.CONTACT | typeof LEAD_TYPE.FINANCING;
  financing_snapshot?: LeadFinancingSnapshot | null;
}

export interface CreateCallMeLeadInput {
  vehicle_id: string;
  name: string;
  phone: string;
  phone_code: string;
  callback_scheduled_at: string;
  buyer_profile_id?: string;
}

export interface CreateCallLeadInput {
  vehicle_id: string;
  email: string;
  name?: string;
  phone?: string;
  phone_code?: string;
  buyer_profile_id?: string;
}

interface BuyerIdentity {
  name: string;
  email: string;
}

/** Mismos datos de contacto sobre el mismo anuncio: un solo aviso en esta ventana. */
const CALL_LEAD_DEDUPLICATION_WINDOW_MS = 60 * 60 * 1000;

export interface FindSellerLeadsInput {
  viewer_profile_id: string;
  from?: string;
  to?: string;
  sort: "asc" | "desc";
  sort_by?: "date" | "score";
  tier?: LeadTier;
  page?: number;
  limit?: number;
}

@Injectable()
export class LeadsService {
  private readonly logger = new Logger(LeadsService.name);

  constructor(
    private readonly vehicle_repository: TypeOrmVehicleRepository,
    private readonly lead_repository: TypeOrmLeadRepository,
    private readonly notification_channel_dispatcher: NotificationChannelDispatcher,
    private readonly chat_service: ChatService,
    private readonly chat_message_service: ChatMessageService,
    private readonly chat_repository: TypeOrmChatRepository,
    private readonly profile_repository: TypeOrmProfileRepository,
    private readonly dealership_member_repository: TypeOrmDealershipMemberRepository,
    private readonly entitlements_service: EntitlementsService,
    private readonly lead_scoring_service: LeadScoringService,
    private readonly lead_assistant_lead_hook_service: LeadAssistantLeadHookService,
    private readonly dealership_financing_service: DealershipFinancingService,
    private readonly user_blocks_service: UserBlocksService,
  ) {}

  async findForSeller(
    input: FindSellerLeadsInput,
  ): Promise<SellerLeadsListResponse> {
    const page = input.page && input.page > 0 ? input.page : 1;
    const limit =
      input.limit && input.limit > 0 ? Math.min(input.limit, 100) : 20;

    const viewer_dealership_id = await this.resolveDealershipId(
      input.viewer_profile_id,
    );

    const resolved = await this.entitlements_service.resolve(
      input.viewer_profile_id,
    );
    const has_scoring =
      resolved.is_unlimited ||
      getBooleanFromEntitlement(
        resolved.features[ENTITLEMENT_FEATURE.LEAD_SCORING],
      );

    const scope_base = {
      viewer_profile_id: input.viewer_profile_id,
      viewer_dealership_id,
      from: input.from ? this.parseRangeStart(input.from) : undefined,
      to: input.to ? this.parseRangeEnd(input.to) : undefined,
    };

    const paginated = await this.lead_repository.findForSellerScope(
      {
        ...scope_base,
        sort: input.sort,
        sort_by:
          has_scoring && input.sort_by === LEAD_SORT_BY.SCORE
            ? LEAD_SORT_BY.SCORE
            : LEAD_SORT_BY.DATE,
        tier: has_scoring ? input.tier : undefined,
        page,
        limit,
      },
      has_scoring,
    );

    const tier_counts = has_scoring
      ? await this.lead_repository.countTierForSellerScope(scope_base)
      : null;

    return toSellerLeadsListResponse(
      paginated,
      tier_counts,
      !has_scoring,
    );
  }

  async createContact(
    input: CreateLeadInput,
  ): Promise<{ lead: PrimitiveLead; chat_id: string | null }> {
    return this.persistContactLead(input, { type: LEAD_TYPE.CONTACT });
  }

  async createFinancing(
    input: CreateFinancingLeadInput,
  ): Promise<{ lead: PrimitiveLead; chat_id: string | null }> {
    const { quote, snapshot } =
      await this.dealership_financing_service.resolveQuote(input.vehicle_id, {
        down_payment_percent: input.down_payment_percent,
        term_months: input.term_months,
      });

    const summary = `Solicitud de financiación: entrada del ${quote.down_payment_percent} % (${quote.down_payment} €), plazo de ${quote.term_months} meses, cuota orientativa de ${quote.monthly_payment} €/mes (TIN ${quote.tin} %).`;
    const message = input.message?.trim()
      ? `${summary}\n\n${input.message.trim()}`
      : summary;

    return this.persistContactLead(
      {
        vehicle_id: input.vehicle_id,
        name: input.name,
        email: input.email,
        phone: input.phone,
        phone_code: input.phone_code,
        message,
        buyer_profile_id: input.buyer_profile_id,
      },
      { type: LEAD_TYPE.FINANCING, financing_snapshot: snapshot },
    );
  }

  private async persistContactLead(
    input: CreateLeadInput,
    options: PersistContactLeadOptions,
  ): Promise<{ lead: PrimitiveLead; chat_id: string | null }> {
    const vehicle = await this.vehicle_repository.findOne(input.vehicle_id);
    if (!vehicle) {
      throw new VehicleNotFoundException(input.vehicle_id);
    }

    if (vehicle.status !== STATUS_VEHICLE.ACTIVE) {
      throw new ValidationException(
        "El vehículo no está disponible para consultas",
      );
    }

    const buyer_profile_id = input.buyer_profile_id ?? null;

    if (buyer_profile_id && buyer_profile_id === vehicle.profile_id) {
      throw new ValidationException("No puedes contactar tu propio anuncio");
    }

    const { phone, phone_code } = await this.resolveContactPhone(
      input,
      buyer_profile_id,
    );

    const seller_profile_id = vehicle.profile_id;
    const dealership_id = await this.resolveDealershipId(seller_profile_id);

    const chat = buyer_profile_id
      ? await this.findOrCreateVehicleChat(
          seller_profile_id,
          buyer_profile_id,
          input.vehicle_id,
        )
      : null;
    const chat_id = chat?.id ?? null;

    const lead = Lead.create({
      vehicle_id: input.vehicle_id,
      type: options.type,
      name: input.name.trim(),
      email: input.email.trim(),
      phone,
      phone_code,
      message: input.message.trim(),
      financing_snapshot: options.financing_snapshot ?? null,
      profile_id: buyer_profile_id,
      seller_profile_id,
      dealership_id,
      chat_id,
    });

    await this.lead_repository.save(lead);

    const lead_primitive = lead.toPrimitives();
    const vehicle_title = formatVehicleDisplayName({
      make_name: vehicle.version.make.name,
      model_name: vehicle.version.model.name,
      version_name: vehicle.version.name,
    });

    await this.notify_lead_created({
      publisher_profile_id: seller_profile_id,
      lead: lead_primitive,
      vehicle_title,
      vehicle,
    });

    if (chat && buyer_profile_id) {
      await this.chat_message_service.create({
        chat_id: chat.id,
        sender_id: buyer_profile_id,
        content: input.message.trim(),
        type: CHAT_MESSAGE_TYPE.TEXT,
      });
      await this.chat_message_service.emitUnreadUpdatedForOthers(
        chat,
        buyer_profile_id,
      );
    }

    if (!buyer_profile_id) {
      await this.lead_assistant_lead_hook_service.handleGuestLead(lead_primitive);
    }

    await this.lead_scoring_service.recalculateForLeadId(lead_primitive.id);

    return { lead: lead_primitive, chat_id };
  }

  async createCallMe(
    input: CreateCallMeLeadInput,
  ): Promise<{ lead: PrimitiveLead; chat_id: null }> {
    const vehicle = await this.vehicle_repository.findOne(input.vehicle_id);
    if (!vehicle) {
      throw new VehicleNotFoundException(input.vehicle_id);
    }

    if (vehicle.status !== STATUS_VEHICLE.ACTIVE) {
      throw new ValidationException(
        "El vehículo no está disponible para consultas",
      );
    }

    const buyer_profile_id = input.buyer_profile_id ?? null;

    if (buyer_profile_id && buyer_profile_id === vehicle.profile_id) {
      throw new ValidationException("No puedes contactar tu propio anuncio");
    }

    const phone = input.phone.trim() || null;
    const phone_code = input.phone_code.trim() || null;

    if (!phone || !phone_code) {
      throw new ValidationException("El teléfono es obligatorio");
    }

    await this.validateAuthenticatedName(input.name.trim(), buyer_profile_id);

    const callback_scheduled_at = this.parseAndValidateCallbackDate(
      input.callback_scheduled_at,
    );

    const seller_profile_id = vehicle.profile_id;
    const dealership_id = await this.resolveDealershipId(seller_profile_id);

    const lead = Lead.create({
      vehicle_id: input.vehicle_id,
      type: LEAD_TYPE.CALL_ME,
      name: input.name.trim(),
      email: null,
      phone,
      phone_code,
      message: null,
      callback_scheduled_at,
      profile_id: buyer_profile_id,
      seller_profile_id,
      dealership_id,
    });

    await this.lead_repository.save(lead);

    const lead_primitive = lead.toPrimitives();
    const vehicle_title = formatVehicleDisplayName({
      make_name: vehicle.version.make.name,
      model_name: vehicle.version.model.name,
      version_name: vehicle.version.name,
    });

    await this.notify_lead_created({
      publisher_profile_id: seller_profile_id,
      lead: lead_primitive,
      vehicle_title,
      vehicle,
    });

    return { lead: lead_primitive, chat_id: null };
  }

  /** Lead capturado justo antes de que el comprador llame al vendedor. */
  async createCall(
    input: CreateCallLeadInput,
  ): Promise<{ lead: PrimitiveLead; chat_id: null }> {
    const vehicle = await this.vehicle_repository.findOne(input.vehicle_id);
    if (!vehicle) {
      throw new VehicleNotFoundException(input.vehicle_id);
    }

    if (vehicle.status !== STATUS_VEHICLE.ACTIVE || !vehicle.profile_id) {
      throw new ValidationException(
        "El vehículo no está disponible para consultas",
      );
    }

    const seller_profile_id = vehicle.profile_id;
    const buyer_profile_id = input.buyer_profile_id ?? null;

    if (buyer_profile_id === seller_profile_id) {
      throw new ValidationException("No puedes contactar tu propio anuncio");
    }

    if (!vehicle.show_phone) {
      throw new ValidationException(
        "El teléfono no está disponible para este anuncio",
      );
    }

    const buyer = await this.resolveCallBuyer(input, buyer_profile_id);
    const phone_number = input.phone?.trim() ?? "";
    const phone_prefix = input.phone_code?.trim() ?? "";
    // Un prefijo sin número equivale a no dar teléfono.
    const has_phone = Boolean(phone_number && phone_prefix);

    const lead = Lead.create({
      vehicle_id: vehicle.id,
      type: LEAD_TYPE.CALL,
      name: buyer.name,
      email: buyer.email,
      phone: has_phone ? phone_number : null,
      phone_code: has_phone ? phone_prefix : null,
      message: null,
      profile_id: buyer_profile_id,
      seller_profile_id,
      dealership_id: await this.resolveDealershipId(seller_profile_id),
    });
    const lead_primitive = lead.toPrimitives();
    // Bloqueados y repetidos reciben esta misma respuesta, construida solo con
    // los datos del solicitante: no revela ni el bloqueo ni el lead existente.
    const response = { lead: lead_primitive, chat_id: null };

    if (
      buyer_profile_id &&
      (await this.user_blocks_service.areBlockedEitherDirection(
        buyer_profile_id,
        seller_profile_id,
      ))
    ) {
      return response;
    }

    const is_duplicate = await this.lead_repository.existsRecentCallLead({
      vehicle_id: vehicle.id,
      email: buyer.email,
      phone: lead_primitive.phone,
      phone_code: lead_primitive.phone_code,
      since: new Date(Date.now() - CALL_LEAD_DEDUPLICATION_WINDOW_MS),
    });
    if (is_duplicate) {
      return response;
    }

    await this.lead_repository.save(lead);

    // El lead ya está guardado: un fallo posterior no debe llegar al comprador.
    try {
      await this.notify_lead_created({
        publisher_profile_id: seller_profile_id,
        lead: lead_primitive,
        vehicle_title: formatVehicleDisplayName({
          make_name: vehicle.version.make.name,
          model_name: vehicle.version.model.name,
          version_name: vehicle.version.name,
        }),
        vehicle,
      });
    } catch (error) {
      this.logCallLeadError("avisar al vendedor", lead_primitive.id, error);
    }

    try {
      await this.lead_scoring_service.recalculateForLeadId(lead_primitive.id);
    } catch (error) {
      this.logCallLeadError("puntuar", lead_primitive.id, error);
    }

    return response;
  }

  /** Con sesión manda el perfil; el formulario solo cubre lo que le falte. */
  private async resolveCallBuyer(
    input: CreateCallLeadInput,
    buyer_profile_id: string | null,
  ): Promise<BuyerIdentity> {
    const form_name = input.name?.trim() ?? "";
    const form_email = input.email.trim();

    if (!buyer_profile_id) {
      return { name: form_name || ANONYMOUS_BUYER_NAME, email: form_email };
    }

    const profile = await this.profile_repository.findOne(buyer_profile_id);
    if (!profile) {
      throw new ValidationException("Perfil de usuario no encontrado");
    }

    const profile_name = [profile.name, profile.last_name]
      .filter(Boolean)
      .join(" ")
      .trim();

    return {
      name: profile_name || form_name || ANONYMOUS_BUYER_NAME,
      email: profile.user.email || form_email,
    };
  }

  /** Solo el tipo de error: su mensaje podría incluir datos del comprador. */
  private logCallLeadError(
    action: string,
    lead_id: string,
    error: unknown,
  ): void {
    const error_name = error instanceof Error ? error.name : "desconocido";
    this.logger.error(
      `No se pudo ${action} el lead de llamada ${lead_id} (${error_name})`,
    );
  }

  private async resolveDealershipId(
    profile_id: string,
  ): Promise<string | null> {
    const membership =
      await this.dealership_member_repository.findMembershipDetailByProfileId(
        profile_id,
      );

    return membership?.dealership_id ?? null;
  }

  private async notify_lead_created(payload: {
    publisher_profile_id: string;
    lead: PrimitiveLead;
    vehicle_title: string;
    vehicle: VehicleDetail;
  }): Promise<void> {
    let title = `Nueva consulta: ${payload.vehicle_title}`;
    let body = `${payload.lead.name} envió una consulta sobre ${payload.vehicle_title}`;
    if (payload.lead.type === LEAD_TYPE.CALL_ME) {
      title = `Solicitud de llamada: ${payload.vehicle_title}`;
      body = `${payload.lead.name} solicitó que lo llamen sobre ${payload.vehicle_title}`;
    } else if (payload.lead.type === LEAD_TYPE.FINANCING) {
      title = `Solicitud de financiación: ${payload.vehicle_title}`;
      body = `${payload.lead.name} solicitó financiación para ${payload.vehicle_title}`;
    }

    if (payload.lead.type === LEAD_TYPE.CALL) {
      title = "Un posible comprador te ha llamado";
      // Sin nombre, repetir "Un posible comprador" duplicaría el título.
      body =
        payload.lead.name === ANONYMOUS_BUYER_NAME
          ? `Te ha llamado por tu anuncio ${payload.vehicle_title}.`
          : `${payload.lead.name} te ha llamado por tu anuncio ${payload.vehicle_title}.`;
    }

    const vehicle = payload.vehicle;

    await this.notification_channel_dispatcher.notify({
      profile_id: payload.publisher_profile_id,
      category: "lead",
      title,
      body,
      data: {
        lead_id: payload.lead.id,
        vehicle_id: payload.lead.vehicle_id,
        type: payload.lead.type,
        name: payload.lead.name,
        email: payload.lead.email,
        phone: payload.lead.phone,
        phone_code: payload.lead.phone_code,
        message: payload.lead.message,
        financing_snapshot: payload.lead.financing_snapshot,
        callback_scheduled_at: payload.lead.callback_scheduled_at
          ? new Date(payload.lead.callback_scheduled_at)
              .toISOString()
              .slice(0, 10)
          : null,
        vehicle_title: payload.vehicle_title,
        buyer_profile_id: payload.lead.profile_id,
        vehicle_price: vehicle.price,
        vehicle_image_url: vehicle.images[0]?.url ?? null,
        vehicle_year: vehicle.year?.year ?? vehicle.version.year.year,
        vehicle_mileage: vehicle.mileage,
        vehicle_fuel_label: vehicle.version.fuel_type.slug
          ? humanizeSlug(vehicle.version.fuel_type.slug)
          : null,
        vehicle_transmission_label: formatTransmissionLabel(
          vehicle.transmission_type,
        ),
        vehicle_location_label: vehicle.address ?? null,
        publisher_type: vehicle.publisher_type,
      },
    });
  }

  /**
   * Date-only (YYYY-MM-DD) → start of that UTC day.
   * Full ISO → interpreted as-is (frontend should send local-day bounds as ISO).
   */
  private parseRangeStart(value: string): Date {
    const trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return new Date(`${trimmed}T00:00:00.000Z`);
    }
    return new Date(trimmed);
  }

  /**
   * Date-only (YYYY-MM-DD) → inclusive end of that UTC day.
   * Full ISO → interpreted as-is (do not re-apply local setHours).
   */
  private parseRangeEnd(value: string): Date {
    const trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return new Date(`${trimmed}T23:59:59.999Z`);
    }
    return new Date(trimmed);
  }

  private async resolveContactPhone(
    input: CreateLeadInput,
    buyer_profile_id: string | null,
  ): Promise<{ phone: string | null; phone_code: string | null }> {
    const phone = input.phone ?? null;
    const phone_code = input.phone_code ?? null;

    if (!buyer_profile_id) {
      if (!phone || !phone_code) {
        throw new ValidationException(
          "El teléfono es obligatorio para consultas sin sesión",
        );
      }
      return { phone, phone_code };
    }

    const profile = await this.profile_repository.findOne(buyer_profile_id);
    if (!profile) {
      throw new ValidationException("Perfil de usuario no encontrado");
    }

    const profile_name =
      `${profile.name} ${profile.last_name ?? ""}`.trim();
    const profile_email = profile.user.email;

    if (input.name.trim() !== profile_name) {
      throw new ValidationException("El nombre no coincide con tu perfil");
    }

    if (profile_email && input.email.trim() !== profile_email) {
      throw new ValidationException("El correo no coincide con tu perfil");
    }

    return { phone, phone_code };
  }

  private async validateAuthenticatedName(
    name: string,
    buyer_profile_id: string | null,
  ): Promise<void> {
    if (!buyer_profile_id) {
      return;
    }

    const profile = await this.profile_repository.findOne(buyer_profile_id);
    if (!profile) {
      throw new ValidationException("Perfil de usuario no encontrado");
    }

    const profile_name =
      `${profile.name} ${profile.last_name ?? ""}`.trim();

    if (name !== profile_name) {
      throw new ValidationException("El nombre no coincide con tu perfil");
    }
  }

  private parseAndValidateCallbackDate(callback_scheduled_at: string): Date {
    const date_match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(
      callback_scheduled_at.trim(),
    );
    if (!date_match) {
      throw new ValidationException("La fecha de llamada no es válida");
    }

    const year = Number(date_match[1]);
    const month = Number(date_match[2]);
    const day = Number(date_match[3]);
    const parsed_date = new Date(year, month - 1, day);

    if (
      parsed_date.getFullYear() !== year ||
      parsed_date.getMonth() !== month - 1 ||
      parsed_date.getDate() !== day
    ) {
      throw new ValidationException("La fecha de llamada no es válida");
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (parsed_date < today) {
      throw new ValidationException(
        "La fecha de llamada debe ser hoy o una fecha futura",
      );
    }

    return parsed_date;
  }

  private async findOrCreateVehicleChat(
    seller_profile_id: string,
    buyer_profile_id: string,
    vehicle_id: string,
  ): Promise<Chat> {
    try {
      return await this.chat_service.create({
        participants: [seller_profile_id, buyer_profile_id],
        chat_type: CHAT_TYPE.PRIVATE,
        vehicle_id,
      });
    } catch (error) {
      if (!(error instanceof ChatAlreadyExistsException)) {
        throw error;
      }

      const existing_chat =
        await this.chat_repository.findOneByParticipantsAndVehicle(
          [seller_profile_id, buyer_profile_id],
          vehicle_id,
        );

      if (!existing_chat) {
        throw error;
      }

      return existing_chat;
    }
  }
}
