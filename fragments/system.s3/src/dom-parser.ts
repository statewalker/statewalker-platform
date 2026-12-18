// COPIED from statewalker-platform apps/files/fragments/system.s3/server/dom-parser.ts (docs/platform-notes.md §14).
// A minimal `DOMParser` for the server half when it runs where there is none: a browser's Worker
// (the `browser` launch's fragment shards). The server half is bundled for a browser realm, so the
// AWS SDK takes its browser XML parser (@aws-sdk/xml-builder's `xml-parser.browser.js`), which
// reads S3's answers through `new DOMParser().parseFromString(…, "application/xml")` and walks
// the nodes (`nodeType`, `nodeName`, `attributes`, `childNodes`, `textContent`). A Worker has no
// DOMParser, so this one builds those nodes from the XML S3 answers with: elements, attributes,
// text (character references decoded), CDATA, comments and declarations skipped. It is installed
// only where `DOMParser` is missing; Workers runtimes (wrangler, CellB on Node) resolve the SDK's
// own parser and never use it.

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

interface Attribute {
  readonly name: string;
  readonly value: string;
}

class XmlText {
  readonly nodeType = TEXT_NODE;
  readonly nodeName = "#text";
  readonly childNodes: readonly XmlNodeLike[] = [];
  readonly textContent: string;
  constructor(textContent: string) {
    this.textContent = textContent;
  }
}

class XmlElement {
  readonly nodeType = ELEMENT_NODE;
  readonly attributes: Attribute[] = [];
  readonly childNodes: XmlNodeLike[] = [];
  readonly nodeName: string;
  constructor(nodeName: string) {
    this.nodeName = nodeName;
  }
  get textContent(): string {
    return this.childNodes.map((child) => child.textContent).join("");
  }
  getElementsByTagName(name: string): XmlElement[] {
    const found: XmlElement[] = [];
    const visit = (node: XmlNodeLike) => {
      if (!(node instanceof XmlElement)) return;
      if (node.nodeName === name) found.push(node);
      for (const child of node.childNodes) visit(child);
    };
    for (const child of this.childNodes) visit(child);
    return found;
  }
}

type XmlNodeLike = XmlText | XmlElement;

const NAMED: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

/** Text with its entity and character references decoded. */
function decode(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (whole, ref: string) => {
    if (ref.startsWith("#x")) return String.fromCodePoint(Number.parseInt(ref.slice(2), 16));
    if (ref.startsWith("#")) return String.fromCodePoint(Number.parseInt(ref.slice(1), 10));
    return NAMED[ref] ?? whole;
  });
}

class XmlDocument {
  readonly documentElement: XmlElement;
  constructor(documentElement: XmlElement) {
    this.documentElement = documentElement;
  }
  getElementsByTagName(name: string): XmlElement[] {
    const root = new XmlElement("#document");
    root.childNodes.push(this.documentElement);
    return root.getElementsByTagName(name);
  }
}

/** An element holding one `parsererror`, as a browser's DOMParser reports bad XML. */
function parserError(message: string): XmlDocument {
  const root = new XmlElement("parsererror");
  root.childNodes.push(new XmlText(message));
  return new XmlDocument(root);
}

/** Parses `xml` into a document of the nodes above, or one reporting a `parsererror`. */
export function parseXmlDocument(xml: string): XmlDocument {
  const root = new XmlElement("#document");
  const stack: XmlElement[] = [root];
  const top = () => stack[stack.length - 1] as XmlElement;
  let at = 0;
  while (at < xml.length) {
    const open = xml.indexOf("<", at);
    const end = open < 0 ? xml.length : open;
    if (end > at) {
      // Text outside the root element (whitespace between declaration and root) is dropped.
      if (stack.length > 1) top().childNodes.push(new XmlText(decode(xml.slice(at, end))));
      else if (xml.slice(at, end).trim() !== "") return parserError("text outside the root");
    }
    if (open < 0) break;
    if (xml.startsWith("<?", open)) {
      const close = xml.indexOf("?>", open);
      if (close < 0) return parserError("unclosed declaration");
      at = close + 2;
    } else if (xml.startsWith("<!--", open)) {
      const close = xml.indexOf("-->", open);
      if (close < 0) return parserError("unclosed comment");
      at = close + 3;
    } else if (xml.startsWith("<![CDATA[", open)) {
      const close = xml.indexOf("]]>", open);
      if (close < 0) return parserError("unclosed CDATA");
      top().childNodes.push(new XmlText(xml.slice(open + 9, close)));
      at = close + 3;
    } else if (xml.startsWith("<!", open)) {
      const close = xml.indexOf(">", open);
      if (close < 0) return parserError("unclosed doctype");
      at = close + 1;
    } else if (xml.startsWith("</", open)) {
      const close = xml.indexOf(">", open);
      if (close < 0) return parserError("unclosed end tag");
      const name = xml.slice(open + 2, close).trim();
      if (stack.length < 2 || top().nodeName !== name) return parserError(`unexpected </${name}>`);
      stack.pop();
      at = close + 1;
    } else {
      const tag = /^<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/.exec(
        xml.slice(open),
      );
      if (!tag) return parserError("bad start tag");
      const [whole, name = "", attributes = "", selfClosing] = tag;
      if (stack.length === 1 && root.childNodes.length > 0)
        return parserError("a second root element");
      const element = new XmlElement(name);
      for (const attribute of attributes.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
        element.attributes.push({
          name: attribute[1] as string,
          value: decode(attribute[2] ?? attribute[3] ?? ""),
        });
      top().childNodes.push(element);
      if (!selfClosing) stack.push(element);
      at = open + whole.length;
    }
  }
  const [documentElement] = root.childNodes;
  if (stack.length !== 1) return parserError("unclosed element");
  if (!(documentElement instanceof XmlElement)) return parserError("no root element");
  return new XmlDocument(documentElement);
}

/** The DOMParser the SDK's browser parser asks for: XML only. */
export class MinimalDOMParser {
  parseFromString(text: string, _type: string): XmlDocument {
    return parseXmlDocument(text);
  }
}

/** `Node`'s node types; a class, so that `x instanceof Node` still works (and is false). */
// biome-ignore lint/complexity/noStaticOnlyClass: copied as is; `instanceof Node` needs a class
class MinimalNode {
  static readonly ELEMENT_NODE = ELEMENT_NODE;
  static readonly TEXT_NODE = TEXT_NODE;
}

/** Installs `DOMParser` and `Node` on `scope` where they are missing. */
export function installDomParser(scope: Record<string, unknown> = globalThis): void {
  if (typeof scope.DOMParser === "undefined") scope.DOMParser = MinimalDOMParser;
  if (typeof scope.Node === "undefined") scope.Node = MinimalNode;
}
