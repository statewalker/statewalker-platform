// SCRATCH (H11): the contract leaves type exactly as the separate tokens do.
import type { ArgsOf, ErrorsOf, ResultOf } from "@statewalker/core.kernel";
import type { files } from "./contract-api.js";
import type * as T from "./tokens-api.js";

type Equal<A, B> =
  (<X>() => X extends A ? 1 : 2) extends <X>() => X extends B ? 1 : 2 ? true : false;
const ok = <_ extends true>() => {};
ok<Equal<ArgsOf<typeof files.commands.save>, ArgsOf<typeof T.Save>>>();
ok<Equal<ResultOf<typeof files.commands.save>, ResultOf<typeof T.Save>>>();
ok<Equal<ErrorsOf<typeof files.commands.save>, ErrorsOf<typeof T.Save>>>();
ok<Equal<ArgsOf<typeof files.commands.read>, ArgsOf<typeof T.Read>>>();
ok<Equal<ResultOf<typeof files.commands.read>, ResultOf<typeof T.Read>>>();
ok<Equal<ErrorsOf<typeof files.commands.read>, ErrorsOf<typeof T.Read>>>();
ok<Equal<ArgsOf<typeof files.commands.write>, ArgsOf<typeof T.Write>>>();
ok<Equal<ResultOf<typeof files.commands.write>, ResultOf<typeof T.Write>>>();
ok<Equal<ErrorsOf<typeof files.commands.write>, ErrorsOf<typeof T.Write>>>();
ok<Equal<ArgsOf<typeof files.commands.stat>, ArgsOf<typeof T.Stat>>>();
ok<Equal<ResultOf<typeof files.commands.stat>, ResultOf<typeof T.Stat>>>();
ok<Equal<ErrorsOf<typeof files.commands.stat>, ErrorsOf<typeof T.Stat>>>();
ok<Equal<ArgsOf<typeof files.commands.list>, ArgsOf<typeof T.List>>>();
ok<Equal<ResultOf<typeof files.commands.list>, ResultOf<typeof T.List>>>();
ok<Equal<ErrorsOf<typeof files.commands.list>, ErrorsOf<typeof T.List>>>();
ok<Equal<ArgsOf<typeof files.commands.mimeType>, ArgsOf<typeof T.MimeType>>>();
ok<Equal<ResultOf<typeof files.commands.mimeType>, ResultOf<typeof T.MimeType>>>();
ok<Equal<ErrorsOf<typeof files.commands.mimeType>, ErrorsOf<typeof T.MimeType>>>();
ok<Equal<ArgsOf<typeof files.commands.open>, ArgsOf<typeof T.Open>>>();
ok<Equal<ResultOf<typeof files.commands.open>, ResultOf<typeof T.Open>>>();
ok<Equal<ErrorsOf<typeof files.commands.open>, ErrorsOf<typeof T.Open>>>();
ok<Equal<ArgsOf<typeof files.commands.openWith>, ArgsOf<typeof T.OpenWith>>>();
ok<Equal<ResultOf<typeof files.commands.openWith>, ResultOf<typeof T.OpenWith>>>();
ok<Equal<ErrorsOf<typeof files.commands.openWith>, ErrorsOf<typeof T.OpenWith>>>();
ok<Equal<ArgsOf<typeof files.commands.openFile>, ArgsOf<typeof T.OpenFile>>>();
ok<Equal<ResultOf<typeof files.commands.openFile>, ResultOf<typeof T.OpenFile>>>();
ok<Equal<ErrorsOf<typeof files.commands.openFile>, ErrorsOf<typeof T.OpenFile>>>();
ok<Equal<ArgsOf<typeof files.commands.editorsFor>, ArgsOf<typeof T.EditorsFor>>>();
ok<Equal<ResultOf<typeof files.commands.editorsFor>, ResultOf<typeof T.EditorsFor>>>();
ok<Equal<ErrorsOf<typeof files.commands.editorsFor>, ErrorsOf<typeof T.EditorsFor>>>();
ok<Equal<ArgsOf<typeof files.commands.viewsOf>, ArgsOf<typeof T.ViewsOf>>>();
ok<Equal<ResultOf<typeof files.commands.viewsOf>, ResultOf<typeof T.ViewsOf>>>();
ok<Equal<ErrorsOf<typeof files.commands.viewsOf>, ErrorsOf<typeof T.ViewsOf>>>();
ok<
  Equal<
    ArgsOf<typeof files.commands.configureDefaultEditor>,
    ArgsOf<typeof T.ConfigureDefaultEditor>
  >
>();
ok<
  Equal<
    ResultOf<typeof files.commands.configureDefaultEditor>,
    ResultOf<typeof T.ConfigureDefaultEditor>
  >
>();
ok<
  Equal<
    ErrorsOf<typeof files.commands.configureDefaultEditor>,
    ErrorsOf<typeof T.ConfigureDefaultEditor>
  >
>();
ok<Equal<ArgsOf<typeof files.commands.upload>, ArgsOf<typeof T.Upload>>>();
ok<Equal<ResultOf<typeof files.commands.upload>, ResultOf<typeof T.Upload>>>();
ok<Equal<ErrorsOf<typeof files.commands.upload>, ErrorsOf<typeof T.Upload>>>();
ok<Equal<ArgsOf<typeof files.commands.download>, ArgsOf<typeof T.Download>>>();
ok<Equal<ResultOf<typeof files.commands.download>, ResultOf<typeof T.Download>>>();
ok<Equal<ErrorsOf<typeof files.commands.download>, ErrorsOf<typeof T.Download>>>();
ok<Equal<ArgsOf<typeof files.commands.newFile>, ArgsOf<typeof T.NewFile>>>();
ok<Equal<ResultOf<typeof files.commands.newFile>, ResultOf<typeof T.NewFile>>>();
ok<Equal<ErrorsOf<typeof files.commands.newFile>, ErrorsOf<typeof T.NewFile>>>();
ok<Equal<ArgsOf<typeof files.commands.newFolder>, ArgsOf<typeof T.NewFolder>>>();
ok<Equal<ResultOf<typeof files.commands.newFolder>, ResultOf<typeof T.NewFolder>>>();
ok<Equal<ErrorsOf<typeof files.commands.newFolder>, ErrorsOf<typeof T.NewFolder>>>();
ok<Equal<ArgsOf<typeof files.commands.rename>, ArgsOf<typeof T.Rename>>>();
ok<Equal<ResultOf<typeof files.commands.rename>, ResultOf<typeof T.Rename>>>();
ok<Equal<ErrorsOf<typeof files.commands.rename>, ErrorsOf<typeof T.Rename>>>();
ok<Equal<ArgsOf<typeof files.commands.move>, ArgsOf<typeof T.Move>>>();
ok<Equal<ResultOf<typeof files.commands.move>, ResultOf<typeof T.Move>>>();
ok<Equal<ErrorsOf<typeof files.commands.move>, ErrorsOf<typeof T.Move>>>();
ok<Equal<ArgsOf<typeof files.commands.delete>, ArgsOf<typeof T.Delete>>>();
ok<Equal<ResultOf<typeof files.commands.delete>, ResultOf<typeof T.Delete>>>();
ok<Equal<ErrorsOf<typeof files.commands.delete>, ErrorsOf<typeof T.Delete>>>();
ok<Equal<ArgsOf<typeof files.commands.duplicate>, ArgsOf<typeof T.Duplicate>>>();
ok<Equal<ResultOf<typeof files.commands.duplicate>, ResultOf<typeof T.Duplicate>>>();
ok<Equal<ErrorsOf<typeof files.commands.duplicate>, ErrorsOf<typeof T.Duplicate>>>();
ok<Equal<ArgsOf<typeof files.commands.copy>, ArgsOf<typeof T.Copy>>>();
ok<Equal<ResultOf<typeof files.commands.copy>, ResultOf<typeof T.Copy>>>();
ok<Equal<ErrorsOf<typeof files.commands.copy>, ErrorsOf<typeof T.Copy>>>();
ok<Equal<ArgsOf<typeof files.commands.cut>, ArgsOf<typeof T.Cut>>>();
ok<Equal<ResultOf<typeof files.commands.cut>, ResultOf<typeof T.Cut>>>();
ok<Equal<ErrorsOf<typeof files.commands.cut>, ErrorsOf<typeof T.Cut>>>();
ok<Equal<ArgsOf<typeof files.commands.paste>, ArgsOf<typeof T.Paste>>>();
ok<Equal<ResultOf<typeof files.commands.paste>, ResultOf<typeof T.Paste>>>();
ok<Equal<ErrorsOf<typeof files.commands.paste>, ErrorsOf<typeof T.Paste>>>();
ok<Equal<ArgsOf<typeof files.commands.copyTo>, ArgsOf<typeof T.CopyTo>>>();
ok<Equal<ResultOf<typeof files.commands.copyTo>, ResultOf<typeof T.CopyTo>>>();
ok<Equal<ErrorsOf<typeof files.commands.copyTo>, ErrorsOf<typeof T.CopyTo>>>();
ok<Equal<ArgsOf<typeof files.commands.moveTo>, ArgsOf<typeof T.MoveTo>>>();
ok<Equal<ResultOf<typeof files.commands.moveTo>, ResultOf<typeof T.MoveTo>>>();
ok<Equal<ErrorsOf<typeof files.commands.moveTo>, ErrorsOf<typeof T.MoveTo>>>();
ok<Equal<ArgsOf<typeof files.commands.copyPath>, ArgsOf<typeof T.CopyPath>>>();
ok<Equal<ResultOf<typeof files.commands.copyPath>, ResultOf<typeof T.CopyPath>>>();
ok<Equal<ErrorsOf<typeof files.commands.copyPath>, ErrorsOf<typeof T.CopyPath>>>();
ok<Equal<ArgsOf<typeof files.commands.mount>, ArgsOf<typeof T.Mount>>>();
ok<Equal<ResultOf<typeof files.commands.mount>, ResultOf<typeof T.Mount>>>();
ok<Equal<ErrorsOf<typeof files.commands.mount>, ErrorsOf<typeof T.Mount>>>();
ok<Equal<ArgsOf<typeof files.commands.editMount>, ArgsOf<typeof T.EditMount>>>();
ok<Equal<ResultOf<typeof files.commands.editMount>, ResultOf<typeof T.EditMount>>>();
ok<Equal<ErrorsOf<typeof files.commands.editMount>, ErrorsOf<typeof T.EditMount>>>();
ok<Equal<ArgsOf<typeof files.commands.unmount>, ArgsOf<typeof T.Unmount>>>();
ok<Equal<ResultOf<typeof files.commands.unmount>, ResultOf<typeof T.Unmount>>>();
ok<Equal<ErrorsOf<typeof files.commands.unmount>, ErrorsOf<typeof T.Unmount>>>();
ok<Equal<ArgsOf<typeof files.commands.changes>, ArgsOf<typeof T.Changes>>>();
ok<Equal<ResultOf<typeof files.commands.changes>, ResultOf<typeof T.Changes>>>();
ok<Equal<ErrorsOf<typeof files.commands.changes>, ErrorsOf<typeof T.Changes>>>();
ok<Equal<ArgsOf<typeof files.commands.watch>, ArgsOf<typeof T.Watch>>>();
ok<Equal<ResultOf<typeof files.commands.watch>, ResultOf<typeof T.Watch>>>();
ok<Equal<ErrorsOf<typeof files.commands.watch>, ErrorsOf<typeof T.Watch>>>();
ok<Equal<ArgsOf<typeof files.commands.projects>, ArgsOf<typeof T.Projects>>>();
ok<Equal<ResultOf<typeof files.commands.projects>, ResultOf<typeof T.Projects>>>();
ok<Equal<ErrorsOf<typeof files.commands.projects>, ErrorsOf<typeof T.Projects>>>();
ok<Equal<ArgsOf<typeof files.commands.projectOf>, ArgsOf<typeof T.ProjectOf>>>();
ok<Equal<ResultOf<typeof files.commands.projectOf>, ResultOf<typeof T.ProjectOf>>>();
ok<Equal<ErrorsOf<typeof files.commands.projectOf>, ErrorsOf<typeof T.ProjectOf>>>();
ok<Equal<ArgsOf<typeof files.commands.openAsProject>, ArgsOf<typeof T.OpenAsProject>>>();
ok<Equal<ResultOf<typeof files.commands.openAsProject>, ResultOf<typeof T.OpenAsProject>>>();
ok<Equal<ErrorsOf<typeof files.commands.openAsProject>, ErrorsOf<typeof T.OpenAsProject>>>();
ok<Equal<ArgsOf<typeof files.commands.natures>, ArgsOf<typeof T.Natures>>>();
ok<Equal<ResultOf<typeof files.commands.natures>, ResultOf<typeof T.Natures>>>();
ok<Equal<ErrorsOf<typeof files.commands.natures>, ErrorsOf<typeof T.Natures>>>();
ok<Equal<typeof files.adapters.projectFiles, typeof T.ProjectFiles>>();
ok<Equal<typeof files.views.text, typeof T.Text>>();
