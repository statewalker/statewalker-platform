#!/usr/bin/env node
// `app-shell`: an application's build and launch configurations, run in the app's folder (its
// package.json, application.json, platform.json, src/ and fragments/), or the folder
// STATEWALKER_APP_ROOT names (src/app-root.mjs).
//
//   app-shell build                       dist/: the shell, the shared modules, the fragments'
//                                         archives, the ServiceWorker and shard worker (build.mjs)
//   app-shell launch [browser|node|wrangler|celld] [--port 4173] [--data <dir>] [--peer-id <id>]
//                                         the built app in a launch configuration (launch.mjs)
//   app-shell serve                       dist/ as static files, without server halves
//
// PORT picks the port when --port is not given.
const [command, ...rest] = process.argv.slice(2);

/** `--<name> <value>` from the arguments. */
const flag = (name) => {
  const i = rest.indexOf(`--${name}`);
  return i < 0 ? undefined : rest[i + 1];
};
const port = () => Number(flag("port") ?? process.env.PORT ?? 4173);

try {
  if (command === "build") {
    await import("./build.mjs");
  } else if (command === "launch") {
    const { APP_NAME } = await import("./app-root.mjs");
    const { launch } = await import("./launch.mjs");
    const mode = rest[0] && !rest[0].startsWith("--") ? rest[0] : "browser";
    const app = await launch(/** @type {import("./launch.mjs").Runtime} */ (mode), {
      port: port(),
      data: flag("data"),
      peerId: flag("peer-id"),
    });
    console.log(`${APP_NAME} (${app.mode}) on ${app.pageUrl}`);
    const stop = () => void app.close().then(() => process.exit(0));
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  } else if (command === "serve") {
    const { join } = await import("node:path");
    const { APP_NAME, APP_ROOT } = await import("./app-root.mjs");
    const { serveStatic } = await import("./static-server.mjs");
    const server = await serveStatic(join(APP_ROOT, "dist"), port());
    console.log(`${APP_NAME} on ${server.url}`);
  } else {
    console.error(
      "usage: app-shell build | launch [browser|node|wrangler|celld] [--port <n>] [--data <dir>] [--peer-id <id>] | serve",
    );
    process.exit(2);
  }
} catch (error) {
  // A launch that cannot start says why (an app not built, a runtime missing); a build shows where.
  console.error(command === "launch" && error instanceof Error ? error.message : error);
  process.exit(1);
}
