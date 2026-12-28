import { Duplex, type Readable, type Writable } from "node:stream";

/** One duplex over separate read and write streams. Node accepts the pair;
 * its type definitions no longer list it. */
export function duplexPair(pair: { readable: Readable; writable: Writable }): Duplex {
  return Duplex.from(pair as unknown as NodeJS.ReadableStream);
}
