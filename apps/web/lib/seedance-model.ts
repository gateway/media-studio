export function isSeedanceModel(modelKey: string | null | undefined) {
  const normalized = String(modelKey ?? "").trim().toLowerCase().replaceAll("_", "-");
  return ["seedance-2.5", "seedance-2.6"].includes(normalized) || normalized === "seedance-2.0" || normalized.startsWith("seedance-2.0-");
}

export function isHappyWanModel(modelKey: string | null | undefined) {
  return ["happywan", "happywan-prime"].includes(String(modelKey ?? "").trim().toLowerCase().replaceAll("_", "-"));
}

export function isFrameReferenceVideoModel(modelKey: string | null | undefined) {
  return isSeedanceModel(modelKey) || isHappyWanModel(modelKey);
}
