// A link as a QR code, for the camera of another device.

import { qrSvg } from "@statewalker/httpeers-qr";
import { useMemo } from "react";

/** `text` as a code, named `label`; nothing when it is too long for one: show the text too. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const svg = useMemo(() => {
    try {
      return qrSvg(text);
    } catch {
      return undefined;
    }
  }, [text]);
  return svg ? (
    // drawn here from the text, never taken from outside, so it is safe to insert
    <div
      role="img"
      aria-label={label}
      className="mx-auto size-64 rounded-md bg-white p-2 [&>svg]:size-full"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  ) : null;
}
