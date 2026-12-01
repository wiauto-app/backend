import type { INestApplicationContext } from "@nestjs/common";
import { IoAdapter } from "@nestjs/platform-socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import { Redis } from "ioredis";

// Tipos sacados de IoAdapter: @nestjs/platform-socket.io trae su propia copia
// de socket.io y los tipos del paquete raíz no son asignables entre sí.
type IoServer = ReturnType<IoAdapter["createIOServer"]>;
type IoServerOptions = Parameters<IoAdapter["createIOServer"]>[1];

/**
 * Socket.IO con adapter Redis: los `emit` hechos desde otros procesos
 * (worker vía `@socket.io/redis-emitter`, otras réplicas de la API) llegan a
 * los clientes conectados a esta instancia.
 */
export class RedisIoAdapter extends IoAdapter {
  private adapter_constructor?: ReturnType<typeof createAdapter>;
  private readonly clients: Redis[] = [];

  constructor(
    app: INestApplicationContext,
    private readonly redis_url: string,
  ) {
    super(app);
  }

  async connectToRedis(): Promise<void> {
    const pub_client = new Redis(this.redis_url, { lazyConnect: true });
    const sub_client = pub_client.duplicate();
    await Promise.all([pub_client.connect(), sub_client.connect()]);
    this.clients.push(pub_client, sub_client);
    this.adapter_constructor = createAdapter(pub_client, sub_client);
  }

  override createIOServer(
    port: number,
    options?: IoServerOptions,
  ): IoServer {
    const server = super.createIOServer(port, options);
    if (this.adapter_constructor) {
      server.adapter(this.adapter_constructor);
    }
    return server;
  }

  override async close(server: IoServer): Promise<void> {
    await super.close(server);
    await Promise.allSettled(this.clients.map((client) => client.quit()));
  }
}
