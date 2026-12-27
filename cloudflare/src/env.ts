/** L0 shared runtime environment contract and pure value helpers. */

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  IDE_KV: KVNamespace;
  ARTIFACTS?: R2Bucket;
  KAKUIN_API_TOKEN?: string;
  ENVIRONMENT?: string;
}

export const IDE_KV_PREFIX = "ide:sess:";
export const IDE_TTL_SECS = 90;

export function nowSec(): number {
  return Math.round(Date.now()) / 1000;
}

export function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
