// PROTOTYPE: bytes as base64, for what carries bytes in JSON (commands' arguments and answers, a
// data URL in a view object). Clients that can take bytes use the content route instead.

export const toBase64 = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

export const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
