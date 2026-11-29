import type { ImageDecodeInput } from "./image-decode-input.interface";

export interface ImageFormatAdapter {
  readonly id: string;
  readonly mimeTypes: readonly string[];
  readonly extensions: readonly string[];
  /** Coincide por magic bytes (contenido real). Tiene prioridad sobre el tipo declarado. */
  matchesContent(input: ImageDecodeInput): boolean;
  /** Coincide por MIME/extensión declarados por el cliente. Solo se usa como fallback. */
  matchesDeclaredType(input: ImageDecodeInput): boolean;
  /** Decodifica a raster apto para Sharp (p. ej. JPEG/PNG intermedio). */
  toSharpInput(input: ImageDecodeInput): Promise<Buffer>;
}
