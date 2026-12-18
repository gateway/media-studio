import { describe, expect, it } from "vitest";
import { isControlApiRawRecord, toControlApiRawList, toControlApiRawRecord } from "@/lib/control-api-raw";

describe("raw control API guards", () => {
  it.each([null, undefined, false, true, 0, 1, "text", [], [1], () => ({})])("rejects non-record %s", (value) => {
    expect(isControlApiRawRecord(value)).toBe(false);
    expect(toControlApiRawRecord(value)).toEqual({});
    expect(toControlApiRawList(value)).toEqual([]);
  });
  it("retains accepted object identity, unusual objects, list order and duplicates", () => {
    const objects = [{ value: 1 }, Object.create(null) as Record<string, unknown>, new Date(0), new Map()];
    for (const value of objects) {
      expect(isControlApiRawRecord(value)).toBe(true);
      expect(toControlApiRawRecord(value)).toBe(value);
    }
    const result = toControlApiRawList([null, objects[0], [], objects[1], 1, objects[0], objects[2], objects[3]]);
    expect(result).toEqual([objects[0], objects[1], objects[0], objects[2], objects[3]]);
    expect(result[0]).toBe(objects[0]);
  });
});
