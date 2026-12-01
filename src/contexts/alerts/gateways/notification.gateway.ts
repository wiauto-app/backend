import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import { ExecutionContext, Logger, type OnModuleDestroy } from "@nestjs/common";
import { Emitter } from "@socket.io/redis-emitter";
import { Redis } from "ioredis";
import type { Server, Socket } from "socket.io";

import { envs } from "@/src/common/envs";
import { WsJwtGuard } from "@/src/contexts/auth/guards/ws-jwt.guard";

import type { PrimitiveNotification } from "../types/notification";
import { NOTIFICATION_SOCKET_EVENTS } from "./notification-socket.events";

const FRONTEND_ORIGINS = (
  process.env.FRONTEND_ORIGINS ?? "http://localhost:3000,http://localhost:5173"
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const NOTIFICATIONS_NAMESPACE = "/notifications";

@WebSocketGateway({
  namespace: NOTIFICATIONS_NAMESPACE,
  cors: {
    origin: FRONTEND_ORIGINS.length > 0 ? FRONTEND_ORIGINS : true,
    credentials: true,
  },
})
export class NotificationGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy
{
  private readonly logger = new Logger(NotificationGateway.name);
  private redis_client?: Redis;
  private emitter?: ReturnType<Emitter["of"]>;

  constructor(private readonly ws_jwt_guard: WsJwtGuard) {}

  /** `null` en el worker: no hay servidor HTTP ni Socket.IO. */
  @WebSocketServer()
  server: Server | null = null;

  async handleConnection(client: Socket): Promise<void> {
    try {
      const context = this.buildWsContext(client);
      const allowed = await this.ws_jwt_guard.canActivate(context);
      if (!allowed) {
        client.disconnect(true);
        return;
      }

      const profile_id = this.tryGetProfileIdFromClient(client);
      if (!profile_id) {
        client.disconnect(true);
        return;
      }

      (client.data as { profile_id?: string }).profile_id = profile_id;
      await client.join(this.getUserRoom(profile_id));
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(_client: Socket): void {
    // Room membership is cleaned up by socket.io on disconnect.
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.redis_client?.quit();
    } catch {
      // Conexión ya cerrada: nada que liberar.
    }
  }

  /**
   * Emite a la sala del usuario. En la API (`server` presente) emite directo;
   * el adapter Redis lo reparte entre réplicas. En el worker no hay servidor
   * Socket.IO (`createApplicationContext`), así que publica vía redis-emitter
   * y la API lo entrega. Nunca lanza: el tiempo real es best-effort y no debe
   * tumbar el job de alertas (la notificación ya está persistida).
   */
  emitNew(notification: PrimitiveNotification): void {
    const room = this.getUserRoom(notification.profile_id);
    try {
      if (this.server) {
        this.server.to(room).emit(NOTIFICATION_SOCKET_EVENTS.NEW, notification);
        return;
      }
      this.getEmitter()
        .to(room)
        .emit(NOTIFICATION_SOCKET_EVENTS.NEW, notification);
    } catch (error) {
      this.logger.warn(
        `No se pudo emitir la notificación ${notification.id} en tiempo real: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private getEmitter(): ReturnType<Emitter["of"]> {
    if (!this.emitter) {
      this.redis_client = new Redis(envs.REDIS_URL);
      this.redis_client.on("error", (error: Error) => {
        this.logger.warn(`Redis emitter: ${error.message}`);
      });
      this.emitter = new Emitter(this.redis_client).of(NOTIFICATIONS_NAMESPACE);
    }
    return this.emitter;
  }

  private getUserRoom(profile_id: string): string {
    return `user:${profile_id}`;
  }

  private tryGetProfileIdFromClient(client: Socket): string | undefined {
    const data_profile_id = (client.data as { profile_id?: string }).profile_id;
    if (data_profile_id) {
      return data_profile_id;
    }

    const request_user_unknown: unknown = (client.request as { user?: unknown })
      .user;
    const request_user =
      typeof request_user_unknown === "object" && request_user_unknown
        ? (request_user_unknown as { id?: unknown })
        : undefined;
    const profile_id =
      typeof request_user?.id === "string" ? request_user.id : undefined;
    if (!profile_id) {
      return undefined;
    }

    (client.data as { profile_id?: string }).profile_id = profile_id;
    return profile_id;
  }

  private buildWsContext(client: Socket): ExecutionContext {
    return {
      switchToWs: () => ({
        getClient: () => client,
      }),
      switchToHttp: () => ({
        getRequest: () => client.request,
        getResponse: () => null,
      }),
      getType: () => "ws",
      getClass: () => NotificationGateway,
      getHandler: () => this.handleConnection.bind(this),
    } as unknown as ExecutionContext;
  }
}
