import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";

import { configureSharp } from "@/src/common/sharp-config";

describe("configureSharp", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("limita los hilos de libvips y desactiva su caché", () => {
    const concurrency = vi.spyOn(sharp, "concurrency");
    const cache = vi.spyOn(sharp, "cache");

    configureSharp(1);

    expect(concurrency).toHaveBeenCalledWith(1);
    expect(cache).toHaveBeenCalledWith(false);
  });
});
