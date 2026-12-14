// shadcn/ui's `cn`: Tailwind classes merged (tailwind-merge) over conditional ones (clsx).
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
