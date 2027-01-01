/** How long to wait before each new try of a download that broke off. */
export const PAUSES = [1_000, 5_000, 15_000];

/** The bytes at `url`. A connection that fails or breaks off, or a server that fails, is tried
 * again after each of `pauses`; an address that is refused is not. */
export async function download(url: string, pauses: readonly number[] = PAUSES) {
  for (let tried = 0; ; tried++) {
    const pause = pauses[tried];
    try {
      const res = await fetch(url);
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
      if (res.status < 500 || pause === undefined)
        throw new Refused(`${url}: ${res.status} ${res.statusText}`);
    } catch (e) {
      if (e instanceof Refused || pause === undefined) throw e;
    }
    await new Promise((go) => setTimeout(go, pause));
  }
}

class Refused extends Error {}
