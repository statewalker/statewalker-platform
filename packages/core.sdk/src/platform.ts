// The platform's version, for the range of platform versions a fragment's manifest gives. The core
// packages are released under one version (ADR fragment-archives-in-git-repositories, point 8).

import pkg from "../package.json" with { type: "json" };

export const PLATFORM_VERSION: string = pkg.version;
