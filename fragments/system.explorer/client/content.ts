// The bytes of a resource, read as the page's member once the page shows its runtime.

type Reader = (uri: string) => Promise<Uint8Array | undefined>;

let read: Reader | undefined;

export const readsContent = (reader: Reader) => {
  read = reader;
};

export const readContent = async (uri: string) => read?.(uri);
