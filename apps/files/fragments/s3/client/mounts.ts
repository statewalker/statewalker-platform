// The S3 mount type's source (`org.statewalker.files/mount-types`, reference `s3Mounts`): one
// mount per connection, `s3-<connection id>`, ready with its files from the server half or
// unavailable with the reason (the vault locked, no key, no server half, the store not answering).
import type {
  MountDescriptor,
  MountSource,
  MountSourceFactory,
} from "../../files/client/mount-types.js";
import { t } from "./i18n.js";
import { s3State } from "./state.js";

/** The mount id of a connection. */
export const mountIdOf = (connection: string) => `s3-${connection}`;

/** The source the files fragment mounts. */
export const s3Mounts: MountSourceFactory = (): MountSource => {
  const state = s3State();
  return {
    mounts: (): readonly MountDescriptor[] =>
      state.current().map(({ connection, status, reason, files }) =>
        status === "ready" && files
          ? {
              id: mountIdOf(connection.id),
              title: connection.title,
              icon: "cloud",
              status: "ready",
              files,
              backend: "s3",
            }
          : {
              id: mountIdOf(connection.id),
              title: connection.title,
              icon: "cloud",
              status: "unavailable",
              reason: reason ?? t("mount.checking", {}, "Checking the storage…"),
              backend: "s3",
            },
      ),
    onChange: (listener) => state.observe(listener),
  };
};
