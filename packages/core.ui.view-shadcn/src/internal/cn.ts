import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// the corners theme.css names beside Tailwind's own sizes
const twMerge = extendTailwindMerge({
  extend: { theme: { radius: ["control", "row", "message"] } },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
