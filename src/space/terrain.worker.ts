import type { BodyId } from "./bodies";
import { type ChunkRequest, type HeightMap, buildChunk, heightMaps } from "./terrain";

/** Builds terrain chunks away from the game's own thread. */
type Message = { maps: Partial<Record<BodyId, HeightMap>> } | { chunk: ChunkRequest };

const scope = self as unknown as { onmessage: ((e: MessageEvent<Message>) => void) | null; postMessage(m: unknown, transfer: Transferable[]): void };
scope.onmessage = (e) => {
  if ("maps" in e.data) {
    Object.assign(heightMaps, e.data.maps);
    return;
  }
  const c = buildChunk(e.data.chunk);
  scope.postMessage(c, [c.position.buffer, c.normal.buffer, c.paint.buffer]);
};
