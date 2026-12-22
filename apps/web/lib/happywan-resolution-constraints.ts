// Copyright (c) 2026 Gateway. Noncommercial use. See repository LICENSE and ADDITIONAL_TERMS.md.
export function constrainHappywanResolution(options: Record<string, unknown>) {
  if (String(options.resolution).toUpperCase() === "4K") return { ...options, output_format: "mp4" };
  const next = { ...options };
  delete next.dynamic_range;
  if (["UHD", "DCI"].includes(String(next.aspect_ratio))) next.aspect_ratio = "adaptive";
  return next;
}

export function happywanChoiceAllowed(name: string, value: unknown, resolution: unknown) {
  const is4k = String(resolution).toUpperCase() === "4K";
  if (name === "aspect_ratio") return is4k || !["UHD", "DCI"].includes(String(value));
  if (name === "output_format") return !is4k || value === "mp4";
  return true;
}
