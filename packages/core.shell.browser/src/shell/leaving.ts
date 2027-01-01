// How the place in front is arranged, kept as another one comes (app-places.ts).

import { useEffect, useRef } from "react";
import { appPlaces, type LeftPlace } from "./app-places.js";
import type { DeviceMode } from "./layouts.js";

/** `arrangement`: that of the page now, none before it is restored. An application without places may
 * get some while the page is open, so this listens always. */
export function useLeaving(arrangement: () => LeftPlace | undefined, mode: DeviceMode): void {
  const now = useRef(arrangement);
  now.current = arrangement;
  useEffect(() => {
    const leaving = () => {
      const left = now.current();
      if (left) appPlaces.leave(mode, left);
    };
    appPlaces.leaving = leaving;
    return () => {
      if (appPlaces.leaving === leaving) appPlaces.leaving = undefined;
    };
  }, [mode]);
}
