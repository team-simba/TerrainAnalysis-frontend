import { useSyncExternalStore } from "react";

/** Phone-sized screens (portrait phones): the layout switches to a bottom bar + bottom sheet. */
export const COMPACT_QUERY = "(max-width: 767px)";

function subscribe(cb: () => void) {
  const mq = window.matchMedia(COMPACT_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

export const isCompact = () => typeof window !== "undefined" && window.matchMedia(COMPACT_QUERY).matches;

export function useCompact(): boolean {
  return useSyncExternalStore(subscribe, isCompact, () => false);
}

/** Bottom navigation bar height on compact screens (incl. its outer margin). */
export const BOTTOM_BAR_H = 72;
