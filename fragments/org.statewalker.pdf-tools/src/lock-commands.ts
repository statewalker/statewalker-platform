// The commands on a PDF's password. Only a dialog asks for one: it is no argument of a command, so it
// is in no list of calls, and no agent is given it.

import { command } from "@statewalker/core.sdk";
import { ProtectPdf, UnprotectPdf } from "./api.js";
import { folderFor, type Pdf, pdfsAt, Refusing } from "./files.js";
import { answering, asking, cancelled, makeOne, selected, stemOf } from "./making.js";
import { plain } from "./passwords.js";

/** The most bytes of one that a PDF looks at. */
const LONGEST = 127;

const protect = command(
  ProtectPdf,
  answering(ProtectPdf, async (ctx, { file, name, folder }) => {
    const [pdf] = (await pdfsAt(ctx, [file ?? ((await selected(ctx))[0] as string)])) as [Pdf];
    const into = await folderFor(ctx, pdf, folder);
    const own = await ctx.t("protected", "{name}, protected", { name: pdf.short });
    const made = await asking(
      ctx,
      ProtectPdf,
      {
        title: await ctx.t("protect.title", "Protect a PDF"),
        message: pdf.name,
        ok: await ctx.t("protect.ok", "Protect"),
        inputs: [
          {
            name: "password",
            label: await ctx.t("protect.password", "Password to open it"),
            type: "password",
            required: true,
            help: await ctx.t(
              "protect.help",
              "It is kept nowhere: without it nobody opens the new file, you neither.",
            ),
          },
          {
            name: "again",
            label: await ctx.t("protect.again", "The same password again"),
            type: "password",
            required: true,
          },
          {
            name: "print",
            label: await ctx.t("protect.print", "It may be printed"),
            type: "checkbox",
            value: true,
          },
          {
            name: "copy",
            label: await ctx.t("protect.copy", "Its text may be copied"),
            type: "checkbox",
            value: true,
          },
          {
            name: "owner",
            label: await ctx.t("protect.owner", "Password that lifts these limits"),
            type: "password",
            help: await ctx.t(
              "protect.owner.help",
              "Needed only for a file that may not be printed or copied. Not every program keeps to it.",
            ),
          },
          { name: "name", label: await ctx.t("name", "Name"), value: stemOf(name) || own },
        ],
      },
      (values) => {
        const { password = "", again, owner = "" } = values;
        const [print, copy] = [values.print === "true", values.copy === "true"];
        if (!password) throw new Refusing("no-password");
        if (password !== again) throw new Refusing("passwords-differ");
        if (!(print && copy) && (!owner || owner === password))
          throw new Refusing("second-password");
        for (const each of [password, owner])
          if (new TextEncoder().encode(plain(each)).length > LONGEST)
            throw new Refusing("long-password");
        const task = { do: "lock" as const, password, owner, print, copy };
        return makeOne(ctx, [pdf], task, into, stemOf(values.name) || own);
      },
    );
    return made ?? cancelled;
  }),
);

const unprotect = command(
  UnprotectPdf,
  answering(UnprotectPdf, async (ctx, { file, name, folder }) => {
    const [pdf] = (await pdfsAt(ctx, [file ?? ((await selected(ctx))[0] as string)])) as [Pdf];
    const into = await folderFor(ctx, pdf, folder);
    const own = await ctx.t("unprotected", "{name}, without password", { name: pdf.short });
    const made = await asking(
      ctx,
      UnprotectPdf,
      {
        title: await ctx.t("unprotect.title", "Copy without Password"),
        message: pdf.name,
        ok: await ctx.t("unprotect.ok", "Make a Copy"),
        inputs: [
          {
            name: "password",
            label: await ctx.t("unprotect.password", "Password"),
            type: "password",
            help: await ctx.t(
              "unprotect.help",
              "Everybody can open the copy. The file itself stays protected.",
            ),
          },
          { name: "name", label: await ctx.t("name", "Name"), value: stemOf(name) || own },
        ],
      },
      ({ password = "", name }) =>
        makeOne(ctx, [pdf], { do: "unlock", password }, into, stemOf(name) || own),
    );
    return made ?? cancelled;
  }),
);

export const lockCommands = () => [protect, unprotect];
