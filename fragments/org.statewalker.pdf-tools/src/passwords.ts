/** A password in the one way to write its letters, as PDFs have it. */
export const plain = (password: string) => password.normalize("NFKC");
