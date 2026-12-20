// PROTOTYPE (statewalker/statewalker-root#961): the declaration API of the ADR
// fragment-declaration-api, as one module a fragment imports instead of core.kernel's
// declaration functions. See ./contract.ts and ./declare.ts; ./wire.ts is what the runtime's
// OpenAPI and MCP generators would add.

export {
  type ChangeToken,
  type Command,
  type CommandError,
  CommandFailure,
  changed,
  changeToken,
  commandToken,
  fail,
  type JsonSchema,
  jsonSchemaOf,
  type Problem,
  type Schema,
  validate,
} from "./contract.ts";
export {
  type AdapterLink,
  adapter,
  type Ctx,
  command,
  defineFragment,
  defineServer,
  type MenuOptions,
  surfaces,
  viewType,
  workflow,
} from "./declare.ts";
