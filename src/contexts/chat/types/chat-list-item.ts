import { TicketStatus } from "@/src/contexts/support/types/ticket";
import type { StatusVehicle } from "@/src/contexts/vehicles/types/vehicle";

import { ChatType } from "./chat";
import { ChatMessageType } from "./chatMessage";
import { ChatParticipantSummary } from "./chat-participant-summary";

export interface ChatTicketSummary {
  id: string;
  title: string;
  status: TicketStatus;
}

/** Concesionario que publica el anuncio del chat. */
export interface ChatVehicleDealershipSummary {
  id: string;
  slug: string;
  name: string;
  avatar_url: string | null;
}

/** Resumen ligero del anuncio sobre el que trata el chat. */
export interface ChatVehicleSummary {
  id: string;
  title: string;
  image_url: string | null;
  price: number | null;
  mileage: number | null;
  status: StatusVehicle;
  /** true si el anuncio fue eliminado (soft delete). */
  is_deleted: boolean;
  /** `null` si lo publica un particular. */
  dealership: ChatVehicleDealershipSummary | null;
}

export interface ChatListItem {
  id: string;
  chat_type: ChatType;
  vehicle_id: string | null;
  vehicle: ChatVehicleSummary | null;
  ticket_id: string | null;
  ticket: ChatTicketSummary | null;
  created_at: Date;
  updated_at: Date;
  other_participants: ChatParticipantSummary[];
  unread_count: number;
  last_message_preview: string | null;
  last_message_at: Date | null;
  last_message_type: ChatMessageType | null;
}
