// The page's modal dialog: a title, a description, a body and a footer of buttons, over
// `@statewalker/core.ui.view-shadcn`'s Dialog (Radix). Escape and the close button call `onEscape`;
// a click outside does nothing (the dialog waits for an answer). The first input or text area, else the
// button marked `data-primary`, takes the focus.

import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dialog as UiDialog,
} from "@statewalker/core.ui.view-shadcn";
import { type ReactNode, useRef } from "react";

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
  return (
    <UiDialog open onOpenChange={(open) => !open && onEscape()}>
      <DialogContent
        ref={box}
        {...(description ? {} : { "aria-describedby": undefined })}
        onPointerDownOutside={(e) => e.preventDefault()}
        onOpenAutoFocus={(e) => {
          const first = box.current?.querySelector<HTMLElement>(
            "input, textarea, button[data-primary]",
          );
          if (first) {
            e.preventDefault();
            first.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? (
            <DialogDescription className="whitespace-pre-wrap">{description}</DialogDescription>
          ) : null}
        </DialogHeader>
        {children}
        <DialogFooter>{footer}</DialogFooter>
      </DialogContent>
    </UiDialog>
  );
}
