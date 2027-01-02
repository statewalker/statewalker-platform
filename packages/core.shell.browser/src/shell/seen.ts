// Whether a view is on the screen: what draws with WebGL, of which a page has room for some at a time,
// lets go of it while nobody sees it.

import { type RefObject, useEffect, useState } from "react";

/** So long after nobody saw it any more it is let go, in ms: whoever comes back soon finds it. */
const KEPT = 30_000;

/** Whether `element` is on the screen, or was a moment ago: a tab behind another is not. */
export function useSeen(element: RefObject<Element | null>, kept = KEPT): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!element.current) return;
    let leaving: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver((entries) => {
      clearTimeout(leaving);
      if (entries.at(-1)?.isIntersecting) setSeen(true);
      else leaving = setTimeout(() => setSeen(false), kept);
    });
    observer.observe(element.current);
    return () => {
      clearTimeout(leaving);
      observer.disconnect();
    };
  }, [element, kept]);
  return seen;
}
