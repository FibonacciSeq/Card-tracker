import { describe, expect, it } from "vitest";

import {
  addToList,
  confirmChanges,
  emptyList,
  listFor,
  mergeRemote,
  parseList,
  removeFromList,
} from "./accountList";

const keyOf = (item: string) => item;
const parseItems = (entries: unknown[]) =>
  entries.filter((entry): entry is string => typeof entry === "string");
const parse = (value: string | null) => parseList(value, parseItems, keyOf);
const saved = { owner: "ana", items: ["a", "b"], pending: ["b"], removed: ["c"] };

describe("parseList", () => {
  it("round-trips a saved list", () => {
    expect(parse(JSON.stringify(saved))).toEqual(saved);
  });

  it("reads the older bare array as an unsynced guest list", () => {
    expect(parse('["a"]')).toEqual({ owner: null, items: ["a"], pending: ["a"], removed: [] });
  });

  it("falls back to an empty guest list", () => {
    for (const value of [null, "{", "null", "1", "{}"]) expect(parse(value)).toEqual(emptyList());
  });
});

describe("listFor", () => {
  it("keeps the list for its own account", () => {
    expect(listFor(saved, "ana", keyOf)).toBe(saved);
  });

  it("gives a guest list to the account that signs in", () => {
    const guest = { ...emptyList<string>(), items: ["a"] };
    expect(listFor(guest, "ana", keyOf)).toEqual({
      owner: "ana",
      items: ["a"],
      pending: ["a"],
      removed: [],
    });
  });

  it("never passes one account's list to a guest or another account", () => {
    expect(listFor(saved, null, keyOf)).toEqual(emptyList());
    expect(listFor(saved, "boris", keyOf)).toEqual(emptyList("boris"));
  });
});

describe("changes", () => {
  it("adds once and cancels an unconfirmed removal", () => {
    const next = addToList(saved, "c", keyOf);
    expect(next).toEqual({ ...saved, items: ["c", "a", "b"], pending: ["b", "c"], removed: [] });
    expect(addToList(next, "c", keyOf)).toBe(next);
  });

  it("remembers a removal for the account only", () => {
    expect(removeFromList(saved, "b", keyOf)).toEqual({
      ...saved,
      items: ["a"],
      pending: [],
      removed: ["c", "b"],
    });
    expect(removeFromList(saved, "missing", keyOf)).toBe(saved);
    const guest = addToList(emptyList<string>(), "a", keyOf);
    expect(removeFromList(guest, "a", keyOf)).toEqual(emptyList());
  });

  it("drops confirmed changes", () => {
    expect(confirmChanges(saved, { added: ["b"] }).pending).toEqual([]);
    expect(confirmChanges(saved, { removed: ["c"] }).removed).toEqual([]);
  });
});

describe("mergeRemote", () => {
  it("follows the account but keeps unconfirmed changes", () => {
    // "a" was removed on another device, "b" is not uploaded, "c" is not deleted yet.
    expect(mergeRemote(saved, ["c", "d"], keyOf).items).toEqual(["b", "d"]);
    expect(mergeRemote(saved, ["b"], keyOf).items).toEqual(["b"]);
  });
});
