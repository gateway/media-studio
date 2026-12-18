export type ControlApiRawRecord = Record<string, unknown>;
export type ControlApiRawList = ControlApiRawRecord[];

export function isControlApiRawRecord(value: unknown): value is ControlApiRawRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function toControlApiRawRecord(value: unknown): ControlApiRawRecord {
  return isControlApiRawRecord(value) ? value : {};
}

export function toControlApiRawList(value: unknown): ControlApiRawList {
  return Array.isArray(value) ? value.filter(isControlApiRawRecord) : [];
}
