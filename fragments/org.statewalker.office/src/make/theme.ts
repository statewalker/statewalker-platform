// The look of the slides made: their colours and fonts, the page all of them share, and its two
// layouts, a title page and a title over its content.

const DRAWING = "http://schemas.openxmlformats.org/drawingml/2006/main";
export const NS = `xmlns:a="${DRAWING}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;

/** Lengths in points, as the drawings of Office count them. */
export const POINT = 12_700;
/** The page, 16:9, in points, and where its title and its content stand. */
export const PAGE = { width: 960, height: 540 };
export const TITLE = { x: 60, y: 30, width: 840, height: 72 };
export const CONTENT = { x: 60, y: 116, width: 840, height: 384 };
const COVER = { x: 60, y: 150, width: 840, height: 130 };
export const UNDER = { x: 60, y: 296, width: 840, height: 110 };

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
const inner = ({ x, y, width, height }: Box) =>
  `<a:off x="${Math.round(x * POINT)}" y="${Math.round(y * POINT)}"/><a:ext cx="${Math.round(width * POINT)}" cy="${Math.round(height * POINT)}"/>`;
export const placed = (box: Box, tag = "a:xfrm") => `<${tag}>${inner(box)}</${tag}>`;

const color = (name: string, value: string) => `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`;
const solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
const line = (width: number) => `<a:ln w="${width}">${solid}<a:prstDash val="solid"/></a:ln>`;
const effect = "<a:effectStyle><a:effectLst/></a:effectStyle>";
const font = '<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>';

export const THEME = `<a:theme xmlns:a="${DRAWING}" name="Plain"><a:themeElements><a:clrScheme name="Plain">${[
  color("dk1", "1F2328"),
  color("lt1", "FFFFFF"),
  color("dk2", "24425C"),
  color("lt2", "EEF1F4"),
  color("accent1", "2F6690"),
  color("accent2", "C8553D"),
  color("accent3", "588157"),
  color("accent4", "8F6BA8"),
  color("accent5", "D49B2A"),
  color("accent6", "5C6770"),
  color("hlink", "0B5CAD"),
  color("folHlink", "6B4C9A"),
].join(
  "",
)}</a:clrScheme><a:fontScheme name="Plain"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="Plain"><a:fillStyleLst>${solid.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line(6350)}${line(12700)}${line(19050)}</a:lnStyleLst><a:effectStyleLst>${effect.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${solid.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;

export const GROUP =
  '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

/** A place of a page for a text: `kind` is its placeholder. */
const holder = (id: number, name: string, kind: string, box: Box, body: string, style = "") =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${kind}/></p:nvPr></p:nvSpPr><p:spPr>${placed(box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody>${body}<a:lstStyle>${style}</a:lstStyle><a:p><a:r><a:rPr lang="en-US"/><a:t>${name}</a:t></a:r></a:p></p:txBody></p:sp>`;
const COLORS =
  'bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"';

const run = (size: number, colour: string, more = "") =>
  `<a:defRPr sz="${size * 100}"${more} kern="1200"><a:solidFill><a:schemeClr val="${colour}"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr>`;
const levels = Array.from(
  { length: 9 },
  (_, i) =>
    `<a:lvl${i + 1}pPr marL="${i * 24 * POINT}" indent="0" algn="l"><a:spcBef><a:spcPts val="600"/></a:spcBef><a:buNone/>${run(18, "tx1")}</a:lvl${i + 1}pPr>`,
).join("");

/** `layouts`: their pointers, in order. */
export const master = (layouts: readonly string[]) =>
  `<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${GROUP}${holder(2, "Title", 'type="title"', TITLE, '<a:bodyPr lIns="0" rIns="0" anchor="b"><a:normAutofit/></a:bodyPr>')}${holder(3, "Content", 'type="body" idx="1"', CONTENT, '<a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0"><a:normAutofit/></a:bodyPr>')}</p:spTree></p:cSld><p:clrMap ${COLORS}/><p:sldLayoutIdLst>${layouts.map((id, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="${id}"/>`).join("")}</p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:buNone/>${run(30, "tx2", ' b="1"')}</a:lvl1pPr></p:titleStyle><p:bodyStyle>${levels}</p:bodyStyle><p:otherStyle>${levels}</p:otherStyle></p:txStyles></p:sldMaster>`;

const layout = (type: string, name: string, shapes: string) =>
  `<p:sldLayout ${NS} type="${type}" preserve="1"><p:cSld name="${name}"><p:spTree>${GROUP}${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
export const LAYOUTS = [
  layout(
    "title",
    "Title page",
    holder(
      2,
      "Title",
      'type="ctrTitle"',
      COVER,
      '<a:bodyPr anchor="b"><a:normAutofit/></a:bodyPr>',
      '<a:lvl1pPr><a:defRPr sz="4400"/></a:lvl1pPr>',
    ) +
      holder(
        3,
        "Subtitle",
        'type="subTitle" idx="1"',
        UNDER,
        "<a:bodyPr><a:normAutofit/></a:bodyPr>",
        '<a:lvl1pPr><a:defRPr sz="2000"><a:solidFill><a:schemeClr val="accent6"/></a:solidFill></a:defRPr></a:lvl1pPr>',
      ),
  ),
  layout(
    "obj",
    "Title and content",
    holder(2, "Title", 'type="title"', TITLE, "<a:bodyPr/>") +
      holder(3, "Content", 'idx="1"', CONTENT, "<a:bodyPr/>"),
  ),
];
