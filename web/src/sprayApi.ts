// Spray records: talks to /api/spray (server/src/spray.ts).
import { signedOut } from "./auth.ts";

export type SprayMix = { product_id: number; product: string; kind: string; pcp_number: string | null; group_code: string | null; rate: string | null; amount: string | null };
export type SprayApp = {
  id: number; row_version: number; applied_on: string; start_time: string | null; method: string; water_litres: string | null; target: string | null;
  location_note: string | null; re_entry_hours: string | null; re_entry_note: string | null; applicators: string[]; licensed_by: string | null;
  notes: string | null; source_ref: string | null; needs_check: boolean; check_reason: string | null; created_by: string | null;
  mix: SprayMix[]; location_ids: number[];
  removed_at: string | null; removed_by: string | null; removed_reason: string | null; // kept, shaded red
};
export type SprayProduct = {
  id: number; name: string; pcp_number: string | null; group_code: string | null; kind: string; label_rate: string | null;
  re_entry_hours: string | null; notes: string | null; active: boolean; last_used: string | null; times_used: number;
  uses: string[]; // what it's used for, in the growers' own words
};
export type SprayUse = { id: number; name: string; active: boolean; products: number };

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 409) window.dispatchEvent(new Event("app-refresh"));
  if (res.status === 401) signedOut();
  if (!res.ok) throw new Error(data.message ?? data.error ?? `Something went wrong (${res.status})`);
  return data as T;
}

export const sprayApi = {
  all: () => call<{ applications: SprayApp[]; products: SprayProduct[]; uses: SprayUse[] }>("GET", "/api/spray"),
  updateUse: (id: number, body: { name?: string; active?: boolean }) => call<{ ok: boolean }>("PATCH", `/api/spray/uses/${id}`, body),
  create: (body: object) => call<SprayApp>("POST", "/api/spray", body),
  update: (id: number, body: object) => call<SprayApp>("PUT", `/api/spray/${id}`, body),
  remove: (id: number, reason: string) => call<SprayApp>("POST", `/api/spray/${id}/remove`, { reason }),
  createProduct: (body: object) => call<SprayProduct>("POST", "/api/spray/products", body),
  updateProduct: (id: number, body: object) => call<SprayProduct>("PATCH", `/api/spray/products/${id}`, body),
};
