// The entry of `build/offline.js`: the devkit writes the list of the build's files before it.

import { type KeeperScope, type KeptBuild, keepPage } from "./offline.js";

const scope = self as unknown as KeeperScope & { statewalkerBuild: KeptBuild };
keepPage(scope, scope.statewalkerBuild);
