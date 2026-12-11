import { apiJson } from "@/lib/api";
import type { BackendsApiResponse, RolesApiResponse } from "@/types";

let rolesCache: RolesApiResponse | null = null;
let rolesInFlight: Promise<RolesApiResponse> | null = null;

let agentsCache: BackendsApiResponse | null = null;
let agentsInFlight: Promise<BackendsApiResponse> | null = null;

export function getCachedRoles(): RolesApiResponse | null {
  return rolesCache;
}

export function setCachedRoles(next: RolesApiResponse): void {
  rolesCache = next;
}

export function invalidateRolesCache(): void {
  rolesCache = null;
  rolesInFlight = null;
}

export async function fetchRolesConfig(options: { forceRefresh?: boolean; fast?: boolean } = {}): Promise<RolesApiResponse> {
  const { forceRefresh = false, fast = true } = options;
  if (!forceRefresh && rolesCache) return rolesCache;
  if (!forceRefresh && rolesInFlight) return rolesInFlight;

  const qs = forceRefresh ? "?refresh=1" : fast ? "?fast=1" : "";
  const req = apiJson<RolesApiResponse>(`/api/config/roles${qs}`)
    .then((res) => {
      rolesCache = res;
      return res;
    })
    .finally(() => {
      if (rolesInFlight === req) rolesInFlight = null;
    });

  rolesInFlight = req;
  return req;
}

export function getCachedAgents(): BackendsApiResponse | null {
  return agentsCache;
}

export function setCachedAgents(next: BackendsApiResponse): void {
  agentsCache = next;
}

export function invalidateAgentsCache(): void {
  agentsCache = null;
  agentsInFlight = null;
}

export async function fetchAgentsConfig(options: { forceRefresh?: boolean } = {}): Promise<BackendsApiResponse> {
  const { forceRefresh = false } = options;
  if (!forceRefresh && agentsCache) return agentsCache;
  if (!forceRefresh && agentsInFlight) return agentsInFlight;

  const req = apiJson<BackendsApiResponse>("/api/config/backends")
    .then((res) => {
      agentsCache = res;
      return res;
    })
    .finally(() => {
      if (agentsInFlight === req) agentsInFlight = null;
    });

  agentsInFlight = req;
  return req;
}

/** Silently warm role & agent caches in the background after boot so opening Settings is instant. */
export function prefetchConfigCaches(): void {
  void fetchRolesConfig({ fast: true }).catch(() => {});
  void fetchAgentsConfig().catch(() => {});
}
