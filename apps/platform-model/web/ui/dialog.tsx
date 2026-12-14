// PROTOTYPE: shadcn/ui's Dialog look, without Radix: a modal over an overlay, its title,
// description, body and footer; Escape closes. Classes after shadcn/ui new-york's dialog.tsx (MIT).

import { type ReactNode, useEffect, useRef } from "react";
import { createPortal } from "react-dom";

export function Dialog({
  title,
  description,
  children,
  footer,
  onEscape,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
  footer: ReactNode;
  onEscape(): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const first = box.current?.querySelector<HTMLElement>("input, button[data-primary]");
    (first ?? box.current)?.focus();
  }, []);
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-in fade-in-0">
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="grid w-full max-w-lg gap-4 rounded-lg border bg-background p-6 shadow-lg outline-none animate-in zoom-in-95"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onEscape();
          }
        }}
      >
        <div className="flex flex-col gap-2 text-left">
          <h2 className="text-lg leading-none font-semibold">{title}</h2>
          {description ? (
            <p className="text-sm whitespace-pre-wrap text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {children}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{footer}</div>
      </div>
    </div>,
    document.body,
  );
}
