// The notes master of a presentation, which PPTX Editor's engine needs before it takes speaker
// notes: presentations that never had notes, and most that programs make, come without one.

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const TYPE = "application/vnd.openxmlformats-officedocument";
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const shape = (id: number, name: string, ph: string, [x, y, cx, cy]: number[], text = "") =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"${text ? "" : ' noRot="1" noChangeAspect="1"'}/></p:cNvSpPr><p:nvPr><p:ph ${ph}/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${text ? "" : '<a:noFill/><a:ln w="12700"><a:solidFill><a:prstClr val="black"/></a:solidFill></a:ln>'}</p:spPr>${text}</p:sp>`;
/** An upright page with the slide above and the notes below it, as PowerPoint's own. */
const MASTER = `${XML}<p:notesMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${OFFICE}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${shape(2, "Slide Image Placeholder 1", 'type="sldImg" idx="2"', [685800, 1143000, 5486400, 3086100])}${shape(3, "Notes Placeholder 2", 'type="body" sz="quarter" idx="3"', [685800, 4400550, 5486400, 3600450], '<p:txBody><a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0"/><a:lstStyle/><a:p><a:pPr lvl="0"/><a:endParaRPr lang="en-US"/></a:p></p:txBody>')}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:notesStyle><a:lvl1pPr marL="0" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="1200" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl1pPr></p:notesStyle></p:notesMaster>`;

const relsOf = (part: string) => part.replace(/([^/]+)$/, "_rels/$1.rels");
/** Compressed already, as pictures are, or worth it. */
const level = (name: string) => (/\.(xml|rels|vml|emf|wmf|bmp|bin)$/i.test(name) ? 6 : 0);

/** The presentation with a notes master; the same bytes when it has one, or can't be given one. */
export function withNotesMaster(bytes: Uint8Array): Uint8Array {
  const main = "ppt/presentation.xml";
  try {
    // a large presentation is unpacked only when something is missing in it
    const look = unzipSync(bytes, { filter: ({ name }) => name === main });
    const presentation = look[main] && strFromU8(look[main]);
    // one written another way, which the next change could break
    if (
      !presentation?.includes("</p:sldMasterIdLst>") ||
      /<p:notesMasterIdLst\b/.test(presentation)
    )
      return bytes;
    const parts = unzipSync(bytes);
    const text = (name: string) => strFromU8(parts[name] as Uint8Array);
    const free = (name: (n: number) => string) => {
      let n = 1;
      while (parts[name(n)]) n++;
      return name(n);
    };
    const theme = Object.keys(parts).find((name) => /^ppt\/theme\/theme\d+\.xml$/.test(name));
    if (!theme) return bytes;
    const rels = relsOf(main);
    const types = "[Content_Types].xml";
    const [relations, known] = [text(rels), text(types)];
    if (!relations.includes("</Relationships>") || !known.includes("</Types>")) return bytes;
    // a master has a theme of its own
    const ownTheme = free((n) => `ppt/theme/theme${n}.xml`);
    const master = free((n) => `ppt/notesMasters/notesMaster${n}.xml`);
    let id = 1;
    while (relations.includes(`"rIdNotes${id}"`)) id++;
    const override = (part: string, type: string) =>
      `<Override PartName="/${part}" ContentType="${TYPE}.${type}+xml"/>`;
    const themeRels = parts[relsOf(theme)];
    const added: Record<string, Uint8Array> = {
      ...(themeRels ? { [relsOf(ownTheme)]: themeRels } : {}),
      [ownTheme]: parts[theme] as Uint8Array,
      [master]: strToU8(MASTER),
      [relsOf(master)]: strToU8(
        `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${OFFICE}/theme" Target="../theme/${ownTheme.split("/").at(-1)}"/></Relationships>`,
      ),
      [rels]: strToU8(
        relations.replace(
          "</Relationships>",
          `<Relationship Id="rIdNotes${id}" Type="${OFFICE}/notesMaster" Target="${master.slice("ppt/".length)}"/></Relationships>`,
        ),
      ),
      [types]: strToU8(
        known.replace(
          "</Types>",
          `${override(ownTheme, "theme")}${override(master, "presentationml.notesMaster")}</Types>`,
        ),
      ),
      [main]: strToU8(
        presentation.replace(
          "</p:sldMasterIdLst>",
          `</p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId xmlns:r="${OFFICE}" r:id="rIdNotes${id}"/></p:notesMasterIdLst>`,
        ),
      ),
    };
    return zipSync(
      Object.fromEntries(
        Object.entries({ ...parts, ...added }).map(([name, part]) => [
          name,
          [part, { level: level(name) }],
        ]),
      ),
    );
  } catch {
    // no presentation: the engine says what is wrong with it
    return bytes;
  }
}
