// A small fix-up for point-cloud tiles made by the original FCX tiler.
//
// Those .pnts tiles give every point its own BATCH_ID (0, 1, 2, ...). The IDs add nothing,
// but they make CesiumJS treat each point as a separate "feature", which has two costs:
//   1. per-point properties (reflectivity, time) are styled on the CPU, which is slow, and
//   2. GPU custom shaders cannot read those properties at all.
// Without BATCH_ID, the 3D Tiles spec says batch-table properties are per point, so the
// tile means exactly the same thing. We drop the IDs as each tile downloads.

import { Resource } from "cesium";

const HEADER_BYTES = 28;

/** Returns the tile without its redundant BATCH_ID, or the original buffer if it is not redundant. */
export function stripIdentityBatchIds(buffer: ArrayBuffer): ArrayBuffer {
  const view = new DataView(buffer);
  if (buffer.byteLength < HEADER_BYTES || view.getUint32(0, true) !== 0x73746e70 /* "pnts" */) return buffer;
  const ftJsonLength = view.getUint32(12, true);
  const bytes = new Uint8Array(buffer);
  const featureTable = JSON.parse(new TextDecoder().decode(bytes.subarray(HEADER_BYTES, HEADER_BYTES + ftJsonLength)));

  const { BATCH_ID: batchId, BATCH_LENGTH: batchLength, POINTS_LENGTH: points } = featureTable;
  if (!batchId || batchLength !== points) return buffer;

  const binaryStart = HEADER_BYTES + ftJsonLength;
  const type = batchId.componentType ?? "UNSIGNED_SHORT";
  const read = { UNSIGNED_BYTE: 1, UNSIGNED_SHORT: 2, UNSIGNED_INT: 4 }[type as string];
  if (!read) return buffer;
  for (let i = 0; i < points; i++) {
    const offset = binaryStart + batchId.byteOffset + i * read;
    const id = read === 1 ? view.getUint8(offset) : read === 2 ? view.getUint16(offset, true) : view.getUint32(offset, true);
    if (id !== i) return buffer; // real features: leave the tile alone
  }

  delete featureTable.BATCH_ID;
  delete featureTable.BATCH_LENGTH;
  // Same byte length, padded with spaces, so every other offset in the file stays valid.
  const json = new TextEncoder().encode(JSON.stringify(featureTable));
  const out = new Uint8Array(buffer.slice(0));
  out.fill(0x20, HEADER_BYTES, binaryStart);
  out.set(json, HEADER_BYTES);
  return out.buffer;
}

/** A Cesium Resource whose .pnts downloads pass through `stripIdentityBatchIds`. */
export class PointCloudResource extends Resource {
  clone(result?: Resource): Resource {
    return super.clone(result ?? new PointCloudResource({ url: this.url }));
  }

  fetchArrayBuffer(): Promise<ArrayBuffer> | undefined {
    const promise = super.fetchArrayBuffer();
    if (!promise || !/\.pnts($|\?)/.test(this.url)) return promise;
    return promise.then(stripIdentityBatchIds);
  }
}
