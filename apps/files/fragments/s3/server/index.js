// The server half of the S3 fragment (statewalker/statewalker-root#611): one fragment DO,
// `FRAGMENT`, at `idFromName("org.statewalker.fragment-s3")`, serving each S3 connection the host gave it
// as a secret binding (`S3_CONNECTION_<ID>`) as a FilesApi over HTTP (server/handler.ts). It keeps
// no data: its connections are its env, which the host loads again when the secrets change.
//
// As a fragment instance (statewalker/statewalker-root#736, #813): one object per app runtime,
// `<user>/<name>/org.statewalker.fragment-s3`, reached only by the host through `S3Entrypoint`
// (`serveFragment`), which forwards the app runtime's
// `/runtimes/<user>/<name>/fragments/org.statewalker.fragment-s3/<path>` to it at `/<path>`.
//
// The fragment hosts route `/fragments/org.statewalker.fragment-s3/<path>` to the object at
// `idFromName("org.statewalker.fragment-s3")` themselves; the Worker's own fetch does the same, so that
// `wrangler dev` serves the same paths.
import { DurableObject } from "cloudflare:workers";
import { serveFragment } from "@statewalker/kernel-legacy.core/worker";
import { createS3Handler } from "./handler.ts";

const ID = "org.statewalker.fragment-s3";
const PREFIX = `/fragments/${ID}`;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

export class S3Fragment extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.handle = createS3Handler(env);
  }

  fetch(request) {
    return this.handle(request);
  }
}

/** The fragment's entrypoint: the host forwards an app runtime's requests to its instance. */
export const S3Entrypoint = serveFragment(S3Fragment, { id: ID });

/** Under `wrangler dev` behind the app's launch server, only requests it forwarded are taken. */
function fromLaunch(request, env) {
  const secret = env.LAUNCH_SECRET;
  return !secret || request.headers.get("x-launch-secret") === secret;
}

export default {
  /** `/fragments/org.statewalker.fragment-s3/<path>` → the fragment DO at `/<path>` (wrangler dev). */
  async fetch(request, env) {
    if (!fromLaunch(request, env))
      return json({ error: "this Worker answers only its launch server" }, 403);
    const url = new URL(request.url);
    if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`))
      return json({ error: "not found" }, 404);
    const forwarded = new URL(url.pathname.slice(PREFIX.length) || "/", url);
    forwarded.search = url.search;
    const inner = new Request(forwarded, request);
    inner.headers.delete("x-launch-secret");
    return env.FRAGMENT.getByName(ID).fetch(inner);
  },
};
