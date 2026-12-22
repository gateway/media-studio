// Copyright (c) 2026 Gateway. Noncommercial use. See repository LICENSE and ADDITIONAL_TERMS.md.
import { constrainHappywanResolution, happywanChoiceAllowed } from "@/lib/happywan-resolution-constraints";
import type { GraphNodeDefinition } from "../types";

export function happywanGraphFields(definition: GraphNodeDefinition, current: Record<string, unknown>, next: Record<string, unknown>) {
  if (definition.source?.model_key !== "happywan-prime") return next;
  if (next.resolution === current.resolution) return next;
  return constrainHappywanResolution(next);
}

export function happywanGraphOptions(definition: GraphNodeDefinition, fields: Record<string, unknown>, name: string, options: unknown[]) {
  if (definition.source?.model_key !== "happywan-prime") return options;
  return options.filter((option) => happywanChoiceAllowed(name, graphOptionValue(option), fields.resolution));
}
function graphOptionValue(option: unknown) {
  return typeof option === "object" && option !== null && "value" in option ? option.value : option;
}
