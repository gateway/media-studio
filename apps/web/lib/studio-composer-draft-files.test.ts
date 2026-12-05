// Node 22 clones File as Blob; use the documented fake-indexeddb polyfill so
// these tests retain the browser File metadata as well as its bytes.
import "core-js/actual/structured-clone";
import { IDBFactory, IDBKeyRange, IDBObjectStore } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  readDraftFiles,
  updateDraftFiles,
} from "./studio-composer-draft-files";

const savedAt = Date.UTC(2026, 10, 24);
const sevenDays = 7 * 24 * 60 * 60 * 1000;

function reference(name = "reference.png") {
  return new File([new Uint8Array([0, 128, 255])], name, {
    type: "image/png",
    lastModified: 1234,
  });
}

beforeEach(() => {
  // A fresh in-memory factory owns all storage; no browser/app data is opened.
  vi.stubGlobal("window", { indexedDB: new IDBFactory() });
  vi.stubGlobal("IDBKeyRange", IDBKeyRange);
  vi.spyOn(Date, "now").mockReturnValue(savedAt);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("temporary composer reference storage", () => {
  it("reopens stored files with their bytes and metadata and removes only requested files", async () => {
    const original = reference();
    await updateDraftFiles(
      new Map([
        ["reference", original],
        ["other", reference("other.png")],
      ]),
      [],
    );

    // Each owner call opens and closes its own database connection.
    const recovered = await readDraftFiles(["reference", "other", "missing"]);
    expect([...recovered.keys()]).toEqual(["reference", "other"]);
    const file = recovered.get("reference")!;
    expect(file).toBeInstanceOf(File);
    expect(file).not.toBe(original);
    expect([file.name, file.type, file.size, file.lastModified]).toEqual([
      "reference.png",
      "image/png",
      3,
      1234,
    ]);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(
      new Uint8Array([0, 128, 255]),
    );

    await updateDraftFiles(new Map(), ["reference"]);
    expect([...(await readDraftFiles(["reference", "other"])).keys()]).toEqual([
      "other",
    ]);
  });

  it.each([-1, 0, 1])(
    "applies the seven-day cutoff at expiry %+d ms",
    async (offset) => {
      await updateDraftFiles(new Map([["reference", reference()]]), []);
      vi.mocked(Date.now).mockReturnValue(savedAt + sevenDays + offset);
      expect((await readDraftFiles(["reference"])).has("reference")).toBe(
        offset < 0,
      );
    },
  );

  it("prunes expired files on the next update while retaining unexpired files", async () => {
    await updateDraftFiles(new Map([["expired", reference()]]), []);
    vi.mocked(Date.now).mockReturnValue(savedAt + sevenDays);
    await updateDraftFiles(new Map([["fresh", reference("fresh.png")]]), []);

    // A retained expired record would become readable again at this earlier time.
    vi.mocked(Date.now).mockReturnValue(savedAt + sevenDays - 1);
    expect([...(await readDraftFiles(["expired", "fresh"])).keys()]).toEqual([
      "fresh",
    ]);
  });

  it("renews retention for a file saved again", async () => {
    await updateDraftFiles(new Map([["reference", reference()]]), []);
    const resavedAt = savedAt + sevenDays - 1;
    vi.mocked(Date.now).mockReturnValue(resavedAt);
    await updateDraftFiles(
      new Map([["reference", reference("updated.png")]]),
      [],
    );
    vi.mocked(Date.now).mockReturnValue(savedAt + sevenDays);
    expect((await readDraftFiles(["reference"])).get("reference")?.name).toBe(
      "updated.png",
    );
    vi.mocked(Date.now).mockReturnValue(resavedAt + sevenDays);
    expect((await readDraftFiles(["reference"])).size).toBe(0);
  });

  it("rejects an aborted transaction, rolls back its writes and deletions, and allows retry", async () => {
    await updateDraftFiles(new Map([["retained", reference()]]), []);
    const put = IDBObjectStore.prototype.put;
    const failure = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementationOnce(function (this: IDBObjectStore, value, key) {
        const request = put.call(this, value, key);
        request.addEventListener("success", () => this.transaction.abort(), {
          once: true,
        });
        return request;
      });

    // Explicit IndexedDB aborts have a null transaction.error.
    await expect(
      updateDraftFiles(new Map([["new", reference("new.png")]]), ["retained"]),
    ).rejects.toBeNull();
    failure.mockRestore();
    expect([...(await readDraftFiles(["new", "retained"])).keys()]).toEqual([
      "retained",
    ]);
    await updateDraftFiles(new Map([["new", reference("new.png")]]), [
      "retained",
    ]);
    expect([...(await readDraftFiles(["new", "retained"])).keys()]).toEqual([
      "new",
    ]);
  });
});
