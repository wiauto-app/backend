import "dotenv/config";

import { z } from "zod";
export const ONE_HOUR = 1 * 60 * 60 * 1000;
export const MONTH = 30 * 24 * 60 * 60 * 1000;
const envsSchema = z.object({
  PORT: z.coerce.number(),
  DATABASE_URL: z.url(),
  JWT_SECRET: z.string(),
  ENVIRONMENT: z.string(),
  /** Alineado con cookie access (15 min) en authCookieConfig */
  ACCESS_TOKEN_EXPIRES_IN: z.string().default("60m"),
  
  /** Callback Next (ej. http://localhost:3000/api/auth/callback) — OAuth */
  FRONTEND_REDIRECT_URL: z.string().default(""),

  GOOGLE_CLIENT_ID: z.string().default(""),
  GOOGLE_CLIENT_SECRET: z.string().default(""),
  GOOGLE_CALLBACK_URL: z.string().default(""),
  GOOGLE_IOS_CLIENT_ID: z.string().default(""),

  APPLE_CLIENT_ID: z.string().default(""),
  /** Bundle identifier de la app iOS; audiencia de los identity tokens nativos. */
  APPLE_APP_BUNDLE_ID: z.string().default(""),
  APPLE_TEAM_ID: z.string().default(""),
  APPLE_KEY_ID: z.string().default(""),
  APPLE_PRIVATE_KEY: z.string().default(""),
  APPLE_CALLBACK_URL: z.string().default(""),

  TWO_FACTOR_ENCRYPTION_KEY: z.string(),
  TWO_FACTOR_ISSUER:z.string(),

  SESSION_SECRET: z.string().default("change-me-session-secret-32bytes-min"),

  MAIL_HOST: z.string(),
  MAIL_PORT: z.coerce.number().default(587),
  MAIL_USER: z.string(),
  MAIL_PASSWORD: z.string(),
  MAIL_FROM: z.string().default('"No Reply" <noreply@example.com>'),
  /** URL absoluta del logo en correos; si vacío, usa `MAIL_BRAND_LOGO_URL` de frontend-routes */
  MAIL_BRAND_LOGO_URL: z.string().default(""),

  /** newsletter@wiauto.es — transporte nombrado "newsletter" (en uso) */
  MAIL_NEWSLETTER_EMAIL: z.string(),
  /** alertas@wiauto.es — transporte nombrado "alerts" (aún sin uso) */
  MAIL_ALERTS_EMAIL: z.string().default(""),
  /** facturacion@wiauto.es — transporte nombrado "billing" (aún sin uso) */
  MAIL_BILLING_EMAIL: z.string().default(""),

  /** Legado: ya no arma el link del mail; el cliente envía redirect_url */
  FRONTEND_PASSWORD_RESET_URL: z.string().default(""),
  PASSWORD_RESET_TOKEN_EXPIRES_IN: z.string().default("15m"),

  /**
   * Redirect post-confirmación de email (Universal/App Links + web).
   * Vacío → se deriva a `{FRONTEND_URL}/auth/email-callback` en `envs`.
   */
  FRONTEND_EMAIL_VERIFICATION_URL: z.string().default(""),
  FRONTEND_URL: z.string(),
  /**
   * Secreto compartido con Next (`REVALIDATE_SECRET`) para invalidar su caché
   * del detalle de anuncios al editarlos. Vacío = desactivado.
   */
  FRONTEND_REVALIDATE_SECRET: z.string().default(""),
  /**
   * URL del endpoint de revalidación de Next. Vacío = `{FRONTEND_URL}/api/revalidate/vehicle`.
   * En Docker local suele hacer falta `http://host.docker.internal:3000/...`.
   */
  FRONTEND_REVALIDATE_URL: z.string().default(""),
  /** Origen del dashboard admin (allowlist de redirect_url en password recovery) */
  DASHBOARD_URL: z.string(),

  BACKEND_URL: z.string().default("http://localhost:4000"),
  /** Segundos hasta expirar el enlace de verificación (por defecto 48 h) */
  EMAIL_VERIFICATION_TOKEN_EXPIRES_SEC: z.coerce.number().default(86_400),

  REDIS_URL: z.string().default("redis://redis:6379"),

  /**
   * Rol del proceso: `api` (HTTP, sin procesadores pesados), `worker`
   * (FFmpeg de vídeos, sin HTTP) o `all` (ambos; desarrollo local).
   */
  APP_ROLE: z.enum(["api", "worker", "all"]).default("all"),
  /**
   * Transcodificación FFmpeg de vídeos de vehículos. Apagado: el original se
   * sirve tal cual en cuanto se publica (sin MP4 optimizado ni miniatura).
   */
  VIDEO_PROCESSING_ENABLED: z.stringbool().default(false),
  /**
   * Preset de libx264. `veryfast` usa ~3× menos CPU que `medium` a cambio de
   * archivos ~10-20 % más pesados con el mismo CRF.
   */
  VIDEO_FFMPEG_PRESET: z
    .enum(["ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow"])
    .default("veryfast"),
  /** Hilos de FFmpeg: igual a las CPUs del contenedor worker (no a las del host). */
  VIDEO_FFMPEG_THREADS: z.coerce.number().int().min(1).max(16).default(2),
  /**
   * Hilos de libvips por imagen (sharp). Por defecto sharp usa tantos como
   * núcleos ve el contenedor (los del host), lo que satura la CPU cuando se
   * procesan varias imágenes a la vez.
   */
  SHARP_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(1),
  
  /** Endpoint S3 de cuenta R2. Ej: https://<ACCOUNT_ID>.r2.cloudflarestorage.com */
  R2_S3_ENDPOINT: z.string(),
  /** Base CDN pública path-style. Ej: https://media.wiauto.es */
  R2_PUBLIC_URL: z.string(),
  R2_ACCESS_KEY_ID: z.string(),
  R2_SECRET_ACCESS_KEY: z.string(),
  /** Único bucket R2 físico. Los “buckets” lógicos son directorios en código. */
  R2_BUCKET_NAME: z.string(),

  OPENSEARCH_URL: z.string().default("http://localhost:9200"),
  OPENSEARCH_INDEX_HERO: z.string().default("vehicles_hero_v1"),

  GOOGLE_MAPS_API_KEY: z.string(),

  STRIPE_SECRET_KEY: z.string(),
  STRIPE_WEBHOOK_SECRET: z.string().default(""),
  
  IA_API_KEY: z.string(),

  DEEPSEEK_API_KEY: z.string(),
  DEEPSEEK_MODEL: z.string().default("deepseek-v4-flash"),

  OPENAI_API_KEY: z.string(),
  /** Modelo para generación de descripción de anuncio (vehicle AI). */
  OPENAI_MODEL: z.string().default("gpt-4o-mini"),

  WIAUTO_SUPPORT_PHONE: z.string().default("+34 91 123 45 67"),
  WIAUTO_FAQ_URL: z.string().default(""),

  ASSISTANT_MONTHLY_FREE_QUOTA: z.coerce.number().default(30),

  VEHICLE_AI_THROTTLE_LIMIT: z.coerce.number().default(5),
  VEHICLE_AI_THROTTLE_TTL_MS: z.coerce.number().default(60_000),

  AI_SEARCH_FILTERS_THROTTLE_LIMIT: z.coerce.number().default(10),
  AI_SEARCH_FILTERS_THROTTLE_TTL_MS: z.coerce.number().default(60_000),

  SUPPORT_TICKETS_THROTTLE_LIMIT: z.coerce.number().default(5),
  SUPPORT_TICKETS_THROTTLE_TTL_MS: z.coerce.number().default(60_000),

  // Subidas temporales de fotos de invitados (sin sesión); 2 peticiones por foto
  GUEST_TEMP_UPLOAD_THROTTLE_LIMIT: z.coerce.number().default(100),
  GUEST_TEMP_UPLOAD_THROTTLE_TTL_MS: z.coerce.number().default(600_000),

  // Formulario de publicación para invitados (sin sesión). Por IP y por endpoint.
  /** Endpoints con coste LLM (precio recomendado, descripción IA). */
  GUEST_PUBLISH_AI_THROTTLE_LIMIT: z.coerce.number().default(15),
  GUEST_PUBLISH_AI_THROTTLE_TTL_MS: z.coerce.number().default(3_600_000),
  /**
   * Ficha técnica por versión: se dispara al cambiar de versión; cacheada en Redis
   * pero en caché fría la infiere un LLM con búsqueda web, de ahí la ventana de 1 h.
   */
  GUEST_PUBLISH_LOOKUP_THROTTLE_LIMIT: z.coerce.number().default(30),
  GUEST_PUBLISH_LOOKUP_THROTTLE_TTL_MS: z.coerce.number().default(3_600_000),

  // Antispam de formularios públicos (por IP y por endpoint)
  /** Leads: /contacto, contacto y "llámame" de vehículo, contacto de planes. */
  PUBLIC_LEADS_THROTTLE_LIMIT: z.coerce.number().default(5),
  PUBLIC_LEADS_THROTTLE_TTL_MS: z.coerce.number().default(600_000),
  /** Alta en la newsletter. */
  NEWSLETTER_SUBSCRIBE_THROTTLE_LIMIT: z.coerce.number().default(3),
  NEWSLETTER_SUBSCRIBE_THROTTLE_TTL_MS: z.coerce.number().default(3_600_000),
  /** Vista previa de dirección (`POST v1/locations/reverse-geocode`): cada llamada cuesta Geocoding. */
  REVERSE_GEOCODE_THROTTLE_LIMIT: z.coerce.number().default(30),
  REVERSE_GEOCODE_THROTTLE_TTL_MS: z.coerce.number().default(60_000),

  /**
   * Valor de Express `trust proxy`. "false" desactiva; número = saltos de proxy;
   * o lista de IPs/subredes/presets (loopback, linklocal, uniquelocal).
   * Por defecto solo confía en proxies de red privada (Docker, LB interno): un
   * cliente público directo no puede falsear X-Forwarded-For.
   */
  TRUST_PROXY: z.string().default("loopback, linklocal, uniquelocal"),
  /**
   * Cabecera opcional con la IP real del cliente (p. ej. "cf-connecting-ip" tras
   * Cloudflare). Solo activarla si el origen únicamente acepta tráfico de ese proxy.
   */
  CLIENT_IP_HEADER: z
    .string()
    .default("")
    .transform((val) => val.trim().toLowerCase()),

  APIVEHICULO_API_KEY: z.string(),
  APIVEHICULO_BASE_URL: z
    .string(),
  VEHICLE_IDENTIFICATION_THROTTLE_LIMIT: z.coerce.number().default(10),
  VEHICLE_IDENTIFICATION_THROTTLE_TTL_MS: z.coerce.number().default(60_000),

  WHATSAPP_ACCESS_TOKEN: z.string(),
  PHONE_NUMBER_ID: z.string(),
  WHATSAPP_API_VERSION: z.string().default("v25.0"),
  WHATSAPP_TEMPLATE_NAME: z
    .string()
    .default("jaspers_market_order_confirmation_v1"),
  WHATSAPP_TEMPLATE_LANGUAGE: z.string().default("en_US"),

  /** Secreto opcional para validar POST /strapi/webhook (header X-Strapi-Webhook-Secret o Authorization Bearer) */
  STRAPI_WEBHOOK_SECRET: z.string().default(""),
  STRAPI_API_URL: z.string().default(""),
  STRAPI_API_TOKEN: z.string().default(""),

  META_PIXEL_ID: z.string().default(""),
  META_CAPI_TOKEN: z.string().default(""),
  META_API_VERSION: z.string().default("v21.0"),
  META_TEST_EVENT_CODE: z.string().default(""),

  ADMIN_PASSWORD: z.string(),

  /**
   * Destinatarios (separados por comas) de las alertas de errores: fatales,
   * webhooks de Stripe fallidos y jobs de BullMQ agotados.
   */
  ERROR_ALERTS_EMAILS: z
    .string()
    .transform((val) => val.split(",").map((s) => s.trim()).filter(Boolean)),

  /**
   * Token para endpoints de operación (p. ej. GET /v1/admin/system/fatal-logs),
   * enviado en la cabecera `X-Ops-Token`. Vacío = endpoints desactivados (404).
   * Generar con: openssl rand -hex 32
   */
  OPS_TOKEN: z
    .string()
    .default("")
    .transform((val) => val.trim())
    .refine((val) => val === "" || val.length >= 32, {
      message: "OPS_TOKEN debe tener al menos 32 caracteres (o vacío para desactivar)",
    }),

  //firebase credentials
  FIREBASE_PROJECT_ID: z.string(),
  FIREBASE_CLIENT_EMAIL: z.string(),
  FIREBASE_PRIVATE_KEY: z.string(),

  /** Interruptor maestro del push. Apagado por defecto: nada sale hasta activarlo. */
  PUSH_NOTIFICATIONS_ENABLED: z.stringbool().default(false),
  /** CSV de user ids que pueden recibir push (rollout). Vacío = sin restricción. */
  PUSH_ALLOWED_USER_IDS: z
    .string()
    .default("")
    .transform((val) => val.split(",").map((s) => s.trim()).filter(Boolean)),
  /** Solo registra en logs, no envía. Por defecto activo salvo NODE_ENV=production. */
  PUSH_DRY_RUN: z.stringbool().optional(),
  /** Días sin señal de vida para borrar un dispositivo. 0 = limpieza desactivada. */
  PUSH_DEVICE_STALE_DAYS: z.coerce.number().int().min(0).default(0),

  ADMIN_ALERTS_EMAILS: z
    .string()
    .transform((val) => val.split(',').map((s) => s.trim()).filter(Boolean)),

  /** Secret de Cloudflare Turnstile (siteverify). Vacío = no exigir captcha en formularios públicos. */
  TURNSTILE_SECRET_KEY: z.string().default(""),

  /** Ruta al Chrome/Chromium del sistema (Docker prod: /usr/bin/chromium). Vacío = binario de Puppeteer. */
  PUPPETEER_EXECUTABLE_PATH: z.string().default(""),
});

const parsed_envs = envsSchema.parse(process.env);

export const envs = {
  ...parsed_envs,
  PUSH_DRY_RUN:
    parsed_envs.PUSH_DRY_RUN ?? process.env.NODE_ENV !== "production",
  FRONTEND_EMAIL_VERIFICATION_URL:
    process.env.FRONTEND_EMAIL_VERIFICATION_URL?.trim() ??
    `${parsed_envs.FRONTEND_URL.replace(/\/$/, "")}/auth/email-callback`,
  STRIPE_SUCCESS_URL:
    process.env.STRIPE_SUCCESS_URL?.trim() ??
    `${parsed_envs.FRONTEND_URL}/usuario/monetizacion?checkout=success`,
  STRIPE_CANCEL_URL:
    process.env.STRIPE_CANCEL_URL?.trim() ??
    `${parsed_envs.FRONTEND_URL}/usuario/monetizacion?checkout=cancel`,
};
