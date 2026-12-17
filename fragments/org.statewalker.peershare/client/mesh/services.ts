// The Sharer's Services in the page (sandclaw's peershare.share SharerManager, its mesh half): the
// runtime keeps them, the Sharer view hands them here, and this serves them to Guests at `/s`
// (httpeers-share's service table) and tests each one through the upstream Guests use (`probe`).
// Health is the page's: it says what this page can reach.

import { probe, type ServiceEntry, serviceTable } from "@statewalker/httpeers-share";
import type { Upstream } from "@statewalker/webrun-http-proxy";
import type { SharedService } from "../../src/api.js";
import type { UpstreamKind } from "./kinds.js";
import type { ServiceHealth } from "./types.js";

export class SharedServices {
  private services: SharedService[] = [];
  private readonly upstreams = new Map<string, Upstream>();
  private readonly health = new Map<string, ServiceHealth>();

  constructor(
    private readonly kinds: Readonly<Record<string, UpstreamKind>>,
    private readonly sharerName: () => string,
    private readonly notify: () => void = () => {},
  ) {}

  /** The Services as the runtime has them now; a changed or new one is tested again. */
  set(services: readonly SharedService[]): void {
    const before = new Map(this.services.map((s) => [s.id, s]));
    this.services = services.map((s) => ({ ...s }));
    for (const id of this.health.keys())
      if (!this.services.some((s) => s.id === id)) this.health.delete(id);
    for (const s of this.services) {
      const old = before.get(s.id);
      if (!old || old.target !== s.target || old.kind !== s.kind || old.enabled !== s.enabled)
        void this.probe(s.id);
    }
    this.notify();
  }

  list(): SharedService[] {
    return this.services.map((s) => ({ ...s }));
  }

  healthOf(id: string): ServiceHealth | undefined {
    return this.health.get(id);
  }

  /** "Test again": one request through the upstream Guests use. */
  async probe(id: string): Promise<void> {
    const service = this.services.find((s) => s.id === id);
    if (!service) return;
    if (!service.enabled) return this.report(id, { health: "disabled", warnings: [] });
    this.report(id, { health: "checking" });
    const report = await probe(
      this.upstreamOf(service),
      service.kind === "direct" ? { direct: service.target } : {},
    ).catch(() => ({ health: "down" as const, cause: "service-down" as const, warnings: [] }));
    // Gone or changed meanwhile: this answer is about something else.
    const now = this.services.find((s) => s.id === id);
    if (!now || now.target !== service.target || now.kind !== service.kind) return;
    // Both kinds carry live connections, which makes "ws-needed" moot.
    this.report(id, {
      health: report.health,
      ...(report.cause ? { cause: report.cause } : {}),
      warnings: report.warnings.filter((w) => w !== "ws-needed"),
    });
  }

  /** What Guests reach over the mesh, at `/s`. */
  mount(): (request: Request) => Promise<Response> {
    const table = serviceTable(() => this.entries(), { sharerName: this.sharerName });
    return async (request) => table(request);
  }

  private report(id: string, health: ServiceHealth): void {
    this.health.set(id, health);
    this.notify();
  }

  private entries(): ServiceEntry[] {
    return this.services.map((s) => ({
      id: s.id,
      name: s.name,
      enabled: s.enabled,
      isDefault: s.isDefault,
      upstream: this.upstreamOf(s),
      socket: (path: string, protocols: string[]) => {
        const kind = this.kinds[s.kind];
        if (!kind) throw new Error(`${s.kind} cannot carry live connections`);
        return kind.socket(s.target, path, protocols);
      },
    }));
  }

  private upstreamOf(service: SharedService): Upstream {
    const key = `${service.kind} ${service.target}`;
    let upstream = this.upstreams.get(key);
    if (!upstream) {
      upstream =
        this.kinds[service.kind]?.create(service.target) ??
        (async () => new Response("unknown kind", { status: 502 }));
      this.upstreams.set(key, upstream);
    }
    return upstream;
  }
}
