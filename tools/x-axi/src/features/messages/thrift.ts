/**
 * Reads the binary form (Apache Thrift, binary protocol) in which X's Chat sends its events: numbered
 * fields, no names. What the numbers mean stands in `events.ts`. It only reads; it has no keys.
 */
export type Value = boolean | number | bigint | Buffer | Value[] | Struct;
export interface Struct {
  [field: number]: Value;
}

class Reader {
  private at = 0;
  private readonly bytes: Buffer;
  constructor(bytes: Buffer) {
    this.bytes = bytes;
  }
  private take(count: number): Buffer {
    if (count < 0 || this.at + count > this.bytes.length) throw new Error("the event ends too early");
    this.at += count;
    return this.bytes.subarray(this.at - count, this.at);
  }
  struct(): Struct {
    const out: Struct = {};
    for (let type = this.take(1).readUInt8(); type !== 0; type = this.take(1).readUInt8()) out[this.take(2).readInt16BE()] = this.value(type);
    return out;
  }
  private value(type: number): Value {
    switch (type) {
      case 2: return this.take(1).readUInt8() !== 0;
      case 3: return this.take(1).readInt8();
      case 4: return this.take(8).readDoubleBE();
      case 6: return this.take(2).readInt16BE();
      case 8: return this.take(4).readInt32BE();
      case 10: return this.take(8).readBigInt64BE();
      case 11: return this.take(this.take(4).readInt32BE());
      case 12: return this.struct();
      case 13: {
        const [key, inner] = [this.take(1).readUInt8(), this.take(1).readUInt8()];
        const pairs: Value[] = [];
        for (let left = this.take(4).readInt32BE(); left > 0; left--) pairs.push([this.value(key), this.value(inner)]);
        return pairs;
      }
      case 14:
      case 15: {
        const inner = this.take(1).readUInt8();
        const items: Value[] = [];
        for (let left = this.take(4).readInt32BE(); left > 0; left--) items.push(this.value(inner));
        return items;
      }
      default: throw new Error(`unknown type ${type}`);
    }
  }
}

export const readStruct = (bytes: Buffer): Struct => new Reader(bytes).struct();
/** The struct in a field, or an empty one. */
export const structAt = (from: Struct, field: number): Struct => {
  const value = from[field];
  return value !== null && typeof value === "object" && !Array.isArray(value) && !Buffer.isBuffer(value) ? value : {};
};
export const textAt = (from: Struct, field: number): string => {
  const value = from[field];
  return Buffer.isBuffer(value) ? value.toString("utf8") : "";
};
