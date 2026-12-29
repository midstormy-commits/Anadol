import { createContext, useContext, useEffect, useState } from 'react';
import type { Product, ShopType, FacilityType } from '../../server/catalog.ts';

export interface Catalog {
  products: Record<string, Product>; shops: Record<string, ShopType>; facilities: Record<string, FacilityType>;
  land: Record<string, { name: string; price: number }>; assets: Record<string, { id: string; name: string; unit: string }>;
  menu: Record<string, { per: number; inputs: Record<string, number> }>; tradable: string[];
  warehouse: { capacity: number; cost: number }; depositRates: Record<string, number>; daySeconds: number;
}

export async function api<T = any>(path: string, body?: unknown): Promise<T> {
  const post = body !== undefined;
  const res = await fetch('/api' + path, {
    method: post ? 'POST' : 'GET',
    headers: post ? { 'content-type': 'application/json', 'x-game': '1', 'x-idempotency-key': crypto.getRandomValues(new Uint32Array(4)).join('-') } : {},
    body: post ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({ error: 'Sunucuya ulaşılamadı.' }));
  if (!res.ok) throw Object.assign(new Error(data.error ?? 'Hata'), { status: res.status });
  return data as T;
}

export interface App {
  cat: Catalog; me: any; cities: any[]; city: (id: number) => any; rev: number;
  /** Sunucu eylemi çalıştırır, sonucu bildirir ve verileri yeniler. */
  act: (name: string, body: unknown, ok?: string) => Promise<boolean>;
  go: (path: string) => void;
}
export const AppContext = createContext<App>(null as unknown as App);
export const useApp = () => useContext(AppContext);

/** Sunucudan veri okur; her oyun güncellemesinde tazeler. */
export function useData<T = any>(path: string): T | undefined {
  const { rev } = useApp();
  const [state, setState] = useState<{ path: string; data: T }>();
  useEffect(() => {
    let alive = true;
    api<T>(path).then((data) => alive && setState({ path, data })).catch(() => {});
    return () => { alive = false; };
  }, [path, rev]);
  return state?.path === path ? state.data : undefined;
}
