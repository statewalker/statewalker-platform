// What the editors of Word documents ask the same way, whatever engine draws the document: the address
// of a link, and a picture.

import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from "@statewalker/core.ui.view-shadcn";
import { type RefObject, useState } from "react";
import { notify, type Translate } from "./frame.js";

/** The address of a link: `address` is the one there is, "" for none. `onSet(undefined)`: no link. */
export function AddressDialog(p: {
  t: Translate;
  address: string;
  onSet(link: string | undefined): void;
  onClose(): void;
}) {
  const { t } = p;
  const [address, setAddress] = useState(p.address);
  const set = (link: string | undefined) => {
    p.onSet(link);
    p.onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && p.onClose()}>
      <DialogContent aria-describedby={undefined}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const typed = address.trim();
            if (typed) set(/^[a-z][a-z0-9+.-]*:|^#/i.test(typed) ? typed : `https://${typed}`);
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("edit.link").replace("…", "")}</DialogTitle>
          </DialogHeader>
          <Input
            aria-label={t("edit.linkAddress")}
            placeholder="https://"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
          <DialogFooter>
            {p.address ? (
              <Button type="button" variant="ghost" onClick={() => set(undefined)}>
                {t("edit.linkRemove")}
              </Button>
            ) : null}
            <Button type="button" variant="outline" onClick={p.onClose}>
              {t("edit.cancel")}
            </Button>
            <Button type="submit">{t("edit.apply")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A picture chosen on the person's computer. */
export function PictureChoice(p: {
  field: RefObject<HTMLInputElement | null>;
  onPicture(file: File): Promise<unknown>;
}) {
  return (
    <input
      ref={p.field}
      type="file"
      hidden
      accept="image/png,image/jpeg,image/gif"
      onChange={(e) => {
        const [picture] = e.target.files ?? [];
        e.target.value = "";
        if (picture) void p.onPicture(picture).catch(notify);
      }}
    />
  );
}
