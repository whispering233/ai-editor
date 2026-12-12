import { useSyncExternalStore } from "react";
import { getActiveReads, subscribeActiveReads } from "../lib/inflight";

export function useInflightReads(): number {
  return useSyncExternalStore(subscribeActiveReads, getActiveReads, getActiveReads);
}