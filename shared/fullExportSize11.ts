import { getSkuMetaCompositeKey, type SkuMetaIdentity } from "./skuMetaIdentity";
import { sampleReceiptIdentity, type SampleReceiptSku } from "./sampleReceiptTracking";
import { hasSize11ForAllColourways } from "./size11";

/** Full exports must agree with By Style, not independently infer sizing from
 * a cached single Upper 1 record. Explicit seasonal parent choices win; absent
 * those, every active physical colourway must be confirmed. */
export function buildFullExportSize11Map(
  skus: readonly SampleReceiptSku[],
  metadata: readonly (SkuMetaIdentity & { isSize11?: boolean | null })[],
  parents: readonly { style: string; isSize11?: boolean | null }[],
): Map<string, boolean> {
  const flagsByIdentity = new Map<string, boolean[]>();
  const metadataVariants = new Map<string, Set<string>>();
  const activeVariants = new Map<string, Set<string>>();
  const primaryKey = (sku: SkuMetaIdentity) => getSkuMetaCompositeKey({ ...sku, colour2: "", leather2: "" });
  for (const meta of metadata) {
    const key = getSkuMetaCompositeKey(meta);
    const flags = flagsByIdentity.get(key) ?? [];
    flags.push(meta.isSize11 === true);
    flagsByIdentity.set(key, flags);
    const primary = primaryKey(meta);
    if (!metadataVariants.has(primary)) metadataVariants.set(primary, new Set());
    metadataVariants.get(primary)!.add(key);
  }
  const skusByStyle = new Map<string, SampleReceiptSku[]>();
  for (const sku of skus) {
    const identity = sampleReceiptIdentity(sku);
    const primary = primaryKey(identity);
    if (!activeVariants.has(primary)) activeVariants.set(primary, new Set());
    activeVariants.get(primary)!.add(getSkuMetaCompositeKey(identity));
    const styleSkus = skusByStyle.get(sku.style) ?? [];
    styleSkus.push(sku);
    skusByStyle.set(sku.style, styleSkus);
  }
  const parentMap = new Map(parents.map(parent => [parent.style, parent.isSize11]));
  const result = new Map<string, boolean>();
  for (const [style, styleSkus] of Array.from(skusByStyle.entries())) {
    const savedParent = parentMap.get(style);
    if (savedParent !== null && savedParent !== undefined) {
      result.set(style, savedParent === true);
      continue;
    }
    result.set(style, hasSize11ForAllColourways(styleSkus, sku => {
      const identity = sampleReceiptIdentity(sku);
      const exact = flagsByIdentity.get(getSkuMetaCompositeKey(identity));
      if (exact) return exact.every(Boolean);
      // Legacy blank Upper 2 metadata is valid only for a sole physical variant.
      // Never let one dual-upper sibling lend its sizing to another.
      const primary = primaryKey(identity);
      if (activeVariants.get(primary)?.size !== 1 || metadataVariants.get(primary)?.size !== 1) return false;
      const legacy = flagsByIdentity.get(primary);
      return legacy !== undefined && legacy.every(Boolean);
    }));
  }
  return result;
}
