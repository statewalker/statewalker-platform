// The ID of an application (applications.ts), which a page's address names: `#app=<id>`.

const LETTERS = "abcdefghijklmnopqrstuvwxyz0123456789";
const LENGTH = 12;
/** What an application's ID looks like. */
export const isApplicationId = (id: unknown): id is string =>
  typeof id === "string" && /^[a-z0-9]{12}$/.test(id);

/** A new ID at random: 12 of 36 letters and digits, 62 bits. */
export function newApplicationId(): string {
  let id = "";
  while (id.length < LENGTH)
    // 252 = 7 × 36: each letter is as likely as any other
    for (const byte of crypto.getRandomValues(new Uint8Array(LENGTH)))
      if (byte < 252 && id.length < LENGTH) id += LETTERS[byte % 36];
  return id;
}
