import { describe, expect, it } from "vitest";

import { stripIdentityBatchIds } from "./pnts";

function tile(ids: number[]): ArrayBuffer {
  const n = ids.length;
  const ft = { POINTS_LENGTH: n, BATCH_LENGTH: n, BATCH_ID: { byteOffset: 0, componentType: "UNSIGNED_SHORT" }, POSITION: { byteOffset: n * 2 } };
  let json = JSON.stringify(ft);
  json += " ".repeat((8 - ((28 + json.length) % 8)) % 8);
  const ftBin = new Uint8Array(n * 2 + n * 12);
  const dv = new DataView(ftBin.buffer);
  ids.forEach((id, i) => dv.setUint16(i * 2, id, true));
  const jsonBytes = new TextEncoder().encode(json);
  const out = new Uint8Array(28 + jsonBytes.length + ftBin.length);
  const h = new DataView(out.buffer);
  h.setUint32(0, 0x73746e70, true);
  h.setUint32(4, 1, true);
  h.setUint32(8, out.length, true);
  h.setUint32(12, jsonBytes.length, true);
  h.setUint32(16, ftBin.length, true);
  out.set(jsonBytes, 28);
  out.set(ftBin, 28 + jsonBytes.length);
  return out.buffer;
}

const featureTable = (buffer: ArrayBuffer) => {
  const len = new DataView(buffer).getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 28, len)));
};

describe("stripIdentityBatchIds", () => {
  it("drops BATCH_ID when it is just 0..n-1, keeping the file size and other offsets", () => {
    const input = tile([0, 1, 2, 3]);
    const output = stripIdentityBatchIds(input);
    expect(output.byteLength).toBe(input.byteLength);
    const ft = featureTable(output);
    expect(ft.BATCH_ID).toBeUndefined();
    expect(ft.BATCH_LENGTH).toBeUndefined();
    expect(ft.POSITION).toEqual({ byteOffset: 8 });
  });

  it("leaves real feature ids alone", () => {
    const input = tile([0, 0, 1, 1]);
    expect(stripIdentityBatchIds(input)).toBe(input);
  });

  it("ignores anything that is not a .pnts tile", () => {
    const other = new TextEncoder().encode("b3dm and more bytes for the header").buffer;
    expect(stripIdentityBatchIds(other)).toBe(other);
  });
});
