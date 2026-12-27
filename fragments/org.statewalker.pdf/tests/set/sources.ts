// Where the PDFs of the set come from (prepare.ts): the test files of four open-source PDF projects,
// each at one version. They are downloaded and checked, never kept in git: the documents have their
// own authors and licenses.

export interface Source {
  name: string;
  url: string;
  /** How many PDFs its archive holds. */
  count: number;
  /** Of the PDFs' paths and contents, as `digestOf` makes it: an archive packed anew stays the same. */
  digest: string;
}

export const SOURCES: Source[] = [
  {
    name: "pdfjs",
    url: "https://codeload.github.com/mozilla/pdf.js/tar.gz/901028623eabe97a7bd611627200d4a3659de4aa",
    count: 1136,
    digest: "331d783cad27fadf7631e8334565793ab27017ad2468aed58e3663305e769ba8",
  },
  {
    name: "pypdf",
    url: "https://files.pythonhosted.org/packages/34/eb/29d0fc2724ebf0d78be78e6d3f48b2eb3bb44440136b666a0becc2ce99b9/pypdf-7.4.2.tar.gz",
    count: 73,
    digest: "42c8c7193b44ed2a4c1fc6d274a074a11975d3f21ee1418cc6e060d9bcef53f8",
  },
  {
    name: "pikepdf",
    url: "https://files.pythonhosted.org/packages/75/e6/6b0b11e55ac6f3bbbc9a05590c9c5e9deb28381907a3399cd838098cc070/pikepdf-10.19.0.tar.gz",
    count: 62,
    digest: "2aaf4f3c15b5f61fb71476f0e6a3f9733fe3687ba8ccf5bde620c70420926bb6",
  },
  {
    name: "tabula",
    url: "https://files.pythonhosted.org/packages/a8/5e/35b1f1aa6e1aa1ad02967b453533c8fc29420c24bae39aced759b387df20/tabula_py-2.11.0.tar.gz",
    count: 6,
    digest: "900a7138780d5d51038d46635f1658f79ee66852421e539675ae7524a1768d25",
  },
];

/** The smaller part of the set, for CI: without pdf.js's files (135 MB to download). */
export const SMALL = ["pypdf", "pikepdf", "tabula"];
