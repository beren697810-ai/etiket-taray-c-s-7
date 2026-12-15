import { ProductMap, ProductRecord } from "../types";

export const STORAGE_KEY = "market_urunleri_v1";
export const MAX_DESC_CHARS = 1000;

export const DEFAULT_PRODUCTS: ProductMap = {};

const LEGACY_DEMO_TITLES: Record<string, string> = {
  "8690000000017": "Örnek Zeytinyağı 1L",
  "8690504012345": "Bitter Çikolatalı Tam Buğdaylı Bisküvi 130g",
  "8690777008901": "Probiyotik Çilekli Yoğurt 125g",
  "8690632004567": "Doğal Zengin Mineralli Maden Suyu 200ml",
};

export function loadProducts(): ProductMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_PRODUCTS));
      return {};
    }
    const parsed = JSON.parse(raw) as ProductMap;
    if (!parsed || typeof parsed !== "object") {
      return {};
    }
    let changed = false;
    const cleaned: ProductMap = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (LEGACY_DEMO_TITLES[key] && val?.title === LEGACY_DEMO_TITLES[key]) {
        changed = true;
        continue;
      }
      cleaned[key] = val;
    }
    if (changed) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
    }
    return cleaned;
  } catch {
    return {};
  }
}

export function saveProducts(products: ProductMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(products));
  } catch {
    // Ignore quota errors gracefully
  }
}

export function findCustomProductByBarcode(
  products: ProductMap,
  rawBarcode: string
): { key: string; record: ProductRecord } | undefined {
  const compact = rawBarcode
    .replace(/[\s\r\n\t\-_.\u200B-\u200D\uFEFF]+/g, "")
    .trim();
  const norm = /^\d+$/.test(compact) ? compact.replace(/^0+/, "") || "0" : compact;
  if (!compact) return undefined;

  if (products[rawBarcode.trim()]) {
    return { key: rawBarcode.trim(), record: products[rawBarcode.trim()] };
  }
  if (products[compact]) {
    return { key: compact, record: products[compact] };
  }
  if (products[norm]) {
    return { key: norm, record: products[norm] };
  }
  for (const [k, rec] of Object.entries(products)) {
    const kCompact = k.replace(/[\s\r\n\t\-_.\u200B-\u200D\uFEFF]+/g, "").trim();
    const kNorm = /^\d+$/.test(kCompact) ? kCompact.replace(/^0+/, "") || "0" : kCompact;
    if (kCompact === compact || kNorm === norm) {
      return { key: k, record: rec };
    }
  }
  return undefined;
}
