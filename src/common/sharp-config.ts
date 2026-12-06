import sharp from "sharp";

import { envs } from "./envs";

/**
 * Configuración global de sharp/libvips. Llamar una vez al arrancar el proceso.
 *
 * - `concurrency`: hilos de libvips por imagen. El valor por defecto es el
 *   número de núcleos que ve el contenedor (los del host), y con varias
 *   imágenes en paralelo eso multiplica los hilos muy por encima de las CPUs
 *   asignadas.
 * - `cache(false)`: la caché de operaciones de libvips no aporta nada al
 *   procesar cada imagen una sola vez y retiene memoria.
 */
export function configureSharp(concurrency: number = envs.SHARP_CONCURRENCY): void {
  sharp.concurrency(concurrency);
  sharp.cache(false);
}
