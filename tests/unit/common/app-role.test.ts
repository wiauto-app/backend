import { describe, expect, it } from "vitest";

import { backgroundJobProviders, runsBackgroundJobs } from "@/src/common/app-role";

const FakeProcessor = { provide: "FakeProcessor", useValue: {} };
const FakeBootstrapService = { provide: "FakeBootstrapService", useValue: {} };

describe("runsBackgroundJobs", () => {
  it("solo la API deja de ejecutar jobs", () => {
    expect(runsBackgroundJobs("api")).toBe(false);
    expect(runsBackgroundJobs("worker")).toBe(true);
    expect(runsBackgroundJobs("all")).toBe(true);
  });
});

describe("backgroundJobProviders", () => {
  const providers = [FakeProcessor, FakeBootstrapService];

  it("no registra procesadores ni bootstraps en la API", () => {
    expect(backgroundJobProviders(providers, "api")).toEqual([]);
  });

  it("los registra en worker y en all", () => {
    expect(backgroundJobProviders(providers, "worker")).toEqual(providers);
    expect(backgroundJobProviders(providers, "all")).toEqual(providers);
  });
});
