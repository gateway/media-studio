import type { MediaAsset } from "@/lib/types";
import { isRecord } from "@/lib/utils";

export type StudioLayerSlot = {
  ordinal: number;
  label: string;
  status: string;
  assetId: string | null;
  originalPath: string | null;
};
export type StudioLayerUsage = {
  estimatedImages: number | null;
  returnedImages: number | null;
  estimatedCredits: number | null;
  reportedCredits: number | null;
};
export type StudioLayerResult = {
  id: string;
  complete: boolean;
  expectedCount: number;
  usage: StudioLayerUsage | null;
  issues: string[];
  slots: StudioLayerSlot[];
};

function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function slotLabel(slot: Record<string, unknown>, ordinal: number) {
  return stringOrNull(slot.label) ?? (ordinal === 0 ? "Background" : `Layer ${ordinal}`);
}

function parseSlot(slot: Record<string, unknown>): StudioLayerSlot[] {
  const ordinal = slot.ordinal;
  if (typeof ordinal !== "number" || !Number.isInteger(ordinal) || ordinal < 0) return [];
  return [{ ordinal, label: slotLabel(slot, ordinal), status: String(slot.status ?? "missing"),
    assetId: stringOrNull(slot.asset_id), originalPath: stringOrNull(slot.original_path) }];
}

function parseSlots(value: unknown): StudioLayerSlot[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).flatMap(parseSlot).sort((left, right) => left.ordinal - right.ordinal);
}

function completeSlot(slot: StudioLayerSlot, index: number) {
  return slot.ordinal === index && slot.status === "available" && Boolean(slot.assetId) && Boolean(slot.originalPath);
}

function completeGroup(group: Record<string, unknown>, slots: StudioLayerSlot[], expectedCount: number) {
  return group.complete === true && expectedCount >= 3 && expectedCount <= 6 &&
    slots.length === expectedCount && slots.every(completeSlot);
}

function usageNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseLayerUsage(value: unknown): StudioLayerUsage | null {
  if (!isRecord(value)) return null;
  return { estimatedImages: usageNumber(value.estimated_images), returnedImages: usageNumber(value.returned_images),
    estimatedCredits: usageNumber(value.estimated_credits), reportedCredits: usageNumber(value.reported_credits) };
}

function groupForAsset(asset: MediaAsset) {
  const graph = asRecord(asset.payload?.graph);
  const metadata = asRecord(graph.output_metadata);
  const group = asRecord(metadata.result_group);
  return group.group_id === asset.job_id ? group : {};
}

export function studioLayerResult(asset: MediaAsset): StudioLayerResult | null {
  if (asset.model_key !== "nano-banana-3-layer-decomposition") return null;
  const group = groupForAsset(asset);
  const slots = parseSlots(group.slots);
  const expectedCount = typeof group.expected_count === "number" ? group.expected_count : slots.length;
  return {
    id: String(asset.job_id ?? asset.asset_id), complete: completeGroup(group, slots, expectedCount), expectedCount,
    issues: Array.isArray(group.issues) ? group.issues.filter((issue): issue is string => typeof issue === "string") : [],
    slots, usage: parseLayerUsage(group.usage),
  };
}
