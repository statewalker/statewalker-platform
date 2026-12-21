import { DurableObject, WorkerEntrypoint, WorkflowEntrypoint } from "cloudflare:workers";
// ../core.kernel/dist/catalog.js
/** The texts that may be translated but never reworded (statewalker-root ADR
* rtl-and-white-labelling, decision 6): the vault's, consent, access, grants and permissions,
* wherever they are: a key with one of these words in a segment, in any case
* (`page.vault.unlockTitle`, `page.menu.lockVault`, `explorer.grant`, `settings.consent.title`).
* Neither an application's messages, a default-language sidecar nor a language pack changes them
* (system.l10n's translator). The rule errs on the side of protecting: a text it protects by
* mistake is still translated. */
function isProtectedKey(key) {
	return key.split(".").some((segment) => PROTECTED.test(segment));
}
const PROTECTED = /vault|consent|access|permission|grant/i;
/** An application's messages as bundles, ranked above every sidecar (3); throws for a namespace
* that is not the chrome's (`system.*`) or a protected key. */
function applicationBundles(app) {
	return Object.entries(app.messages ?? {}).flatMap(([locale, namespaces]) => Object.entries(namespaces).map(([namespace, messages]) => {
		if (!namespace.startsWith("system.")) throw new Error(`Application "${app.id}": its messages reword only the chrome's texts (system.*), not "${namespace}"`);
		const locked = Object.keys(messages).find(isProtectedKey);
		if (locked) throw new Error(`Application "${app.id}": "${locked}" of "${namespace}" is protected: it may be translated, never reworded`);
		return {
			locale,
			namespace,
			source: app.id,
			owner: true,
			rank: 3,
			application: true,
			messages
		};
	}));
}
/** Compares two dotted versions ("1.10.0" > "1.9.2"); a pre-release tag is ignored. */
function compareVersions(a, b) {
	const parts = (v) => (v.split("-")[0] ?? "").split(".").map(Number);
	const [x, y] = [parts(a), parts(b)];
	for (let i = 0; i < Math.max(x.length, y.length); i++) {
		const d = (x[i] ?? 0) - (y[i] ?? 0);
		if (d) return Math.sign(d);
	}
	return 0;
}
const newCatalog = (applications, fragments, features = []) => {
	const newest = /* @__PURE__ */ new Map();
	for (const a of applications) {
		applicationBundles(a);
		const current = newest.get(a.id);
		if (!current || compareVersions(a.version, current.version) > 0) newest.set(a.id, a);
	}
	return {
		applications: newest,
		releases: new Map(applications.map((a) => [`${a.id}@${a.version}`, a])),
		features: new Map(features.map((f) => [f.id, f])),
		fragments: new Map(fragments.map((f) => [f.id, f]))
	};
};
// ../core.kernel/dist/json-schema.js
const isStandard = (s) => typeof s["~standard"]?.jsonSchema?.input === "function";
/**
* `schema` as plain JSON Schema 2020-12: converted from a Standard JSON Schema object (its
* `input` side for a command's arguments, its `output` side for results and errors' data), or
* returned as it is. A refinement JSON Schema cannot say (a `.refine()`, a transform) makes the
* library throw: what agents see is what is checked (ADR point 8).
*/
function jsonSchemaOf(schema, io = "input") {
	if (!isStandard(schema)) return schema;
	const convert = schema["~standard"].jsonSchema;
	if (io === "input") convert.output({ target: "draft-2020-12" });
	const { $schema: _, ...plain } = convert[io]({ target: "draft-2020-12" });
	return plain;
}
// ../core.kernel/dist/keys.js
const PART = "[a-z][a-z0-9-]*";
const ID$2 = new RegExp(`^${PART}(?:\\.${PART})*$`);
const LOCAL = /^[a-z0-9][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)*$/;
/** Whether `id` is a well-formed fragment or application id. */
const isId = (id) => ID$2.test(id);
/** The owner and the local part of a key, or undefined when it is not `<id>/<local key>`. */
function splitKey(key) {
	const at = key.indexOf("/");
	if (at < 0) return void 0;
	const owner = key.slice(0, at);
	const local = key.slice(at + 1);
	return isId(owner) && LOCAL.test(local) ? {
		owner,
		local
	} : void 0;
}
// ../core.kernel/dist/tokens.js
const adapterToken = (id) => ({
	kind: "adapter",
	id
});
function commandToken(id, o = {}) {
	const { input, output, errors, ...meta } = o;
	return {
		kind: "command",
		id,
		...meta,
		...input ? { input: contractOf(input) } : {},
		...output ? { output: contractOf(output, "output") } : {},
		...errors ? { errors: Object.fromEntries(Object.entries(errors).map(([code, s]) => [code, contractOf(s, "output")])) } : {}
	};
}
/** `schema`'s plain JSON Schema, carrying the schema's own `~standard` (not enumerable, so the
* token stays plain JSON to `JSON.stringify` and to a clone): the runtime checks values with its
* `~standard.validate` (amendment of 2026-12-21 "Standard Schema is the validation API",
* statewalker/statewalker-root#1031). Plain JSON Schema stays as it is, checked as `s.json`. */
function contractOf(schema, io = "input") {
	const json = jsonSchemaOf(schema, io);
	const standard = schema["~standard"];
	if (json === schema || typeof standard?.validate !== "function") return json;
	Object.defineProperty(json, "~standard", { value: standard });
	return json;
}
const viewToken = (id) => ({
	kind: "view",
	id
});
const changeToken = (id) => ({
	kind: "change",
	id
});
/** The token constructors of fragment `id` (`declare(ID)`). */
function declare$1(id) {
	if (!isId(id)) throw new Error(`declare: "${id}" is not a well-formed fragment id`);
	const key = (local) => {
		const full = `${id}/${local}`;
		if (splitKey(full)?.owner !== id) throw new Error(`declare(${id}): "${local}" is not a local key ([a-z0-9-] parts)`);
		return full;
	};
	return {
		id,
		key,
		command: (local, declaration) => commandToken(key(local), declaration),
		adapter: (local) => adapterToken(key(local)),
		change: (local) => changeToken(key(local)),
		view: (local) => viewToken(`${id}.${local}`),
		viewObject: (local) => ({
			id: local,
			type: key(local)
		})
	};
}
// ../core.kernel/dist/errors.js
/** The error a command fails with: a declared one (`fail`), or one the runtime adds. */
var CommandFailure = class extends Error {
	/** The command that failed. */
	command;
	code;
	data;
	constructor(command, error) {
		super(error.message);
		this.name = "CommandFailure";
		this.command = command;
		this.code = error.code;
		if (error.data !== void 0) this.data = error.data;
	}
	/** The failure as the wire carries it. */
	toJSON() {
		return {
			code: this.code,
			message: this.message,
			...this.data !== void 0 ? { data: this.data } : {}
		};
	}
};
/** `text` with each `{name}` replaced by `params[name]` (a string as it is, else its JSON). */
function fillParams(text, params) {
	const values = params && typeof params === "object" ? params : {};
	return text.replace(/\{(\w+)\}/g, (m, k) => k in values ? typeof values[k] === "string" ? values[k] : JSON.stringify(values[k]) : m);
}
/** Ends a command with one of its token's declared errors (ADR point 10): only a code the token
* declares, with the data its schema says. Throws a `CommandFailure`. */
function fail(token, code, data) {
	const description = token.errors?.[code]?.description;
	throw new CommandFailure(token.id, {
		code,
		message: typeof description === "string" ? fillParams(description, data) : code,
		data
	});
}
const FAILED = "~failed";
/** A declared error as data (`return failed("not-found", { job })` in a server method). */
const failed = (code, data) => ({ [FAILED]: {
	code,
	data
} });
/** Whether `value` is a declared error answered as data (`failed(…)`). */
const isFailed = (value) => typeof value === "object" && value !== null && typeof value[FAILED]?.code === "string";
// ../core.kernel/dist/instances.js
/** Whether `key` names a keyed instance: a non-empty string of at most `MAX_INSTANCE_KEY`
* characters, without "/". */
const isInstanceKey = (key) => typeof key === "string" && key.length > 0 && key.length <= 128 && !key.includes("/");
/** Throws unless `key` names a keyed instance. */
function checkInstanceKey(key) {
	if (!isInstanceKey(key)) throw new Error(`${JSON.stringify(key)} is not an instance key (1 to 128 characters, no "/")`);
}
/** The name of fragment `fragmentId`'s instance in app runtime `appRuntime`: its main one, or the
* one keyed `key`. */
function instanceName(appRuntime, fragmentId, key) {
	if (key === void 0) return `${appRuntime}/${fragmentId}`;
	checkInstanceKey(key);
	return `${appRuntime}/${fragmentId}:${key}`;
}
/** What an instance's name says: its app runtime, its fragment and its key (none for the main
* instance); undefined for a name that is no instance's. */
function instanceOf(name) {
	const slash = name.lastIndexOf("/");
	if (slash <= 0) return void 0;
	const appRuntime = name.slice(0, slash);
	const last = name.slice(slash + 1);
	const colon = last.indexOf(":");
	const fragmentId = colon < 0 ? last : last.slice(0, colon);
	if (!fragmentId || appRuntime.endsWith("/")) return void 0;
	if (colon < 0) return {
		appRuntime,
		fragmentId
	};
	const key = last.slice(colon + 1);
	return isInstanceKey(key) ? {
		appRuntime,
		fragmentId,
		key
	} : void 0;
}
// ../core.kernel/dist/objects.js
const NAME$2 = /^[A-Za-z][A-Za-z0-9_]*$/;
const EXPORT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const upper = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, "_");
/** The binding of fragment `id`'s Durable Object class `name` in the Worker's env. */
const objectBindingOf = (id, name) => `OBJECT__${upper(id)}__${upper(name)}`;
/** The export name of fragment `id`'s Durable Object class `name` in the Worker's module. */
const objectClassOf = (id, name) => `FragmentObject__${id.replace(/[^a-zA-Z0-9]/g, "_")}__${name.replace(/[^a-zA-Z0-9]/g, "_")}`;
/** The Durable Object classes the catalog's fragments declare. Throws on a name or an export a
* Worker does not take, or on two declarations that would share a binding or a class name. */
function objectsOf(catalog) {
	const out = [];
	const taken = /* @__PURE__ */ new Map();
	for (const f of catalog.fragments.values()) for (const o of f.bindings?.objects ?? []) {
		if (!NAME$2.test(o.name)) throw new Error(`${f.id}: "${o.name}" is not a Durable Object name`);
		if (!EXPORT.test(o.export)) throw new Error(`${f.id}: "${o.export}" is not an export name`);
		if (!o.module) throw new Error(`${f.id}/${o.name}: no module`);
		const entry = {
			fragment: f.id,
			name: o.name,
			binding: objectBindingOf(f.id, o.name),
			className: objectClassOf(f.id, o.name),
			module: o.module,
			export: o.export
		};
		for (const key of [`b:${entry.binding}`, `c:${entry.className}`]) {
			const other = taken.get(key);
			if (other) throw new Error(`${other} and ${f.id}/${o.name} would share ${key.slice(2)} on a host`);
			taken.set(key, `${f.id}/${o.name}`);
		}
		out.push(entry);
	}
	return out;
}
/** The catalog's Durable Object namespaces a Worker's `env` holds, by binding: what its fragment
* cells give the fragments that declare them (`bindingsOf`). */
function objectBindings(catalog, env) {
	const bound = env;
	const out = {};
	for (const o of objectsOf(catalog)) {
		const binding = bound[o.binding];
		if (binding) out[o.binding] = binding;
	}
	return out;
}
// ../core.kernel/dist/standard.js
/** A Standard Schema issue's path as a JSON Pointer ("/" for the value itself). */
const pointerOf = (path) => path?.length ? path.map((p) => String(typeof p === "object" && p !== null ? p.key : p)).map((k) => `/${k.replaceAll("~", "~0").replaceAll("/", "~1")}`).join("") : "/";
const problemsOf = (result) => (result.issues ?? []).map((i) => ({
	at: pointerOf(i.path),
	message: i.message
}));
const isPromise = (x) => typeof x?.then === "function";
/** What `schema`'s own `validate` finds wrong with `value`. Synchronous: a schema that answers a
* Promise throws (the answer is dropped). */
function checkStandard(schema, value) {
	const answer = schema["~standard"].validate(value);
	if (isPromise(answer)) {
		answer.catch(() => {});
		throw new TypeError(`an async schema (${schema["~standard"].vendor}) answered a Promise where a value is checked synchronously`);
	}
	return problemsOf(answer);
}
/** Whether `schema` is async: its vendor says so (Valibot's `async: true`), or its `validate`
* answers `probe` (its default, when it has one) with a Promise. */
function isAsyncSchema(schema, probe) {
	if (schema.async === true) return true;
	let answer;
	try {
		answer = schema["~standard"].validate(probe);
	} catch {
		return false;
	}
	if (isPromise(answer)) answer.catch(() => {});
	return isPromise(answer);
}
// ../core.kernel/dist/state.js
/** A declared key's name: not empty, no `/` (a family's separator), not starting with `_` (the
* instance's own keys). */
const NAME$1 = /^[^_/][^/]*$/;
const isMap = (schema) => Boolean(schema["~map"]);
/** The value a key never written reads: its schema's `default` (a library's may be a function,
* as Valibot's), else undefined. */
const defaultOf = (schema) => {
	const value = schema.default;
	return typeof value === "function" ? value() : structuredClone(value);
};
/** Checks a state declaration (`defineServer`): every name storable, every value a Standard
* Schema, and a synchronous one, since `put` is (probed with its default, or by its vendor's
* flag: Valibot's `async`). */
function checkStateDeclaration(declaration) {
	for (const [name, schema] of Object.entries(declaration)) {
		if (!NAME$1.test(name)) throw new Error(`State key "${name}": a declared key has no "/" and does not start with "_" (the instance's own)`);
		if (typeof schema?.["~standard"]?.validate !== "function") throw new Error(`State key "${name}": not a schema (declare it with s.* or a Standard Schema library)`);
		for (const s of isMap(schema) ? [schema, schema["~map"]] : [schema]) if (isAsyncSchema(s, defaultOf(s))) throw new Error(`State key "${name}": an async schema (${s["~standard"].vendor}); state.put is synchronous, declare a synchronous one`);
	}
}
/**
* The typed state over `kv`, as `declaration` describes it. Each `put` is checked by its schema's
* own `~standard.validate` (amendment of 2026-12-21 "Standard Schema is the validation API"): no
* host or cell carries a validator of its own. A schema that answers a Promise throws, and nothing
* is stored. A key not declared throws, read or written.
*/
function openState(kv, declaration) {
	const decl = declaration ?? {};
	const read = (schema, stored) => stored !== void 0 ? stored : defaultOf(schema);
	/** The value as stored (JSON: an undefined property left out), checked by `schema`. */
	const check = (what, schema, value) => {
		const json = value === void 0 ? void 0 : JSON.parse(JSON.stringify(value));
		let problems;
		try {
			problems = checkStandard(schema, json);
		} catch (e) {
			throw new TypeError(`State ${what}: ${e.message}`);
		}
		if (problems.length) throw new TypeError(`State ${what}: ${problems.map((p) => `${p.at} ${p.message}`.trim()).join("; ")}`);
	};
	const schemaOf = (key, family) => {
		const schema = Object.hasOwn(decl, key) ? decl[key] : void 0;
		if (!schema) throw new Error(`State key "${key}" is not declared (defineServer's state)`);
		if (isMap(schema) !== family) throw new Error(family ? `State key "${key}" is not a family: use state.get/put/delete` : `State key "${key}" is a family (s.map): use state.map("${key}")`);
		return schema;
	};
	const maps = /* @__PURE__ */ new Map();
	return {
		get: (key) => read(schemaOf(key, false), kv.get(key)),
		put: (key, value) => {
			check(`"${key}"`, schemaOf(key, false), value);
			kv.put(key, value);
		},
		delete: (key) => {
			schemaOf(key, false);
			kv.delete(key);
		},
		map: (name) => {
			const item = schemaOf(name, true)["~map"];
			let map = maps.get(name);
			if (!map) {
				const at = (sub) => {
					if (typeof sub !== "string") throw new TypeError(`State "${name}": a key is a string`);
					return `${name}/${sub}`;
				};
				map = {
					get: (sub) => read(item, kv.get(at(sub))),
					put: (sub, value) => {
						check(`"${name}/${sub}"`, item, value);
						kv.put(at(sub), value);
					},
					delete: (sub) => kv.delete(at(sub)),
					list: (prefix = "") => kv.list(`${name}/${prefix}`).map(([k, v]) => [k.slice(name.length + 1), v])
				};
				maps.set(name, map);
			}
			return map;
		}
	};
}
// ../core.kernel/dist/workflows.js
/** The name `declarations` give Workflow `workflow`, found by identity. Throws for a value they do
* not hold: a Workflow is reached by the value its server part declares, never by its name. */
function workflowNameIn(fragment, workflow) {
	const declared = fragment.bindings?.workflows?.find((w) => w.class === workflow);
	if (!declared) throw new Error(`"${fragment.id ?? "?"}" has not declared the Workflow ${typeof workflow === "function" && workflow.name ? `${workflow.name} ` : ""}(declare it in defineServer(methods, { workflows }))`);
	return declared.name;
}
/** A Workflow's id or name: what workerd and Cloudflare take. */
const ID$1 = /^[a-zA-Z0-9_][a-zA-Z0-9-_]*$/;
const NAME = /^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,63}$/;
/** FNV-1a, 32 bits, as 8 hex digits: a short tag that keeps truncated names apart. */
function tag(s) {
	let h = 0x811c9dc5;
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i);
		h = Math.imul(h, 16777619) >>> 0;
	}
	return h.toString(16).padStart(8, "0");
}
/** The host's name of fragment `id`'s Workflow `name` (at most 64 characters). */
function workflowNameOf(id, name) {
	const full = `${id.replace(/[^a-zA-Z0-9]/g, "-")}--${name}`;
	return NAME.test(full) ? full : `${full.slice(0, 55)}-${tag(full)}`;
}
/** The binding of fragment `id`'s Workflow `name` in the host's Worker env. */
const workflowBindingOf = (id, name) => `WORKFLOW__${id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}__${name.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
/** The class a host's Worker exports for fragment `id`'s Workflow `name`. */
const workflowClassOf = (id, name) => `FragmentWorkflow__${id.replace(/[^a-zA-Z0-9]/g, "_")}__${name.replace(/[^a-zA-Z0-9]/g, "_")}`;
/** The Workflows the catalog's fragments declare, as hosts configure them. Throws on a name a
* host does not take, or on two that would share a host name or binding. */
function workflowsOf(catalog) {
	const out = [];
	const taken = /* @__PURE__ */ new Map();
	for (const f of catalog.fragments.values()) for (const w of f.bindings?.workflows ?? []) {
		if (!ID$1.test(w.name)) throw new Error(`${f.id}: "${w.name}" is not a Workflow name`);
		const entry = {
			fragment: f.id,
			name: w.name,
			workflow: workflowNameOf(f.id, w.name),
			binding: workflowBindingOf(f.id, w.name),
			className: workflowClassOf(f.id, w.name)
		};
		for (const key of [
			`w:${entry.workflow}`,
			`b:${entry.binding}`,
			`c:${entry.className}`
		]) {
			const other = taken.get(key);
			if (other) throw new Error(`${other} and ${f.id}/${w.name} would share ${key.slice(2)} on a host`);
			taken.set(key, `${f.id}/${w.name}`);
		}
		out.push(entry);
	}
	return out;
}
const scopes = /* @__PURE__ */ new Map();
/** The scope of an app runtime's instance ids: "r", the first 128 bits of the SHA-256 of its name
* in hex, and "-": the same length for every runtime (34 characters), so the ids a fragment gives
* keep 66 of the host's 100, and two runtimes never share one but by a collision of SHA-256. */
function workflowScopeOf(appRuntime) {
	let scope = scopes.get(appRuntime);
	if (!scope) {
		scope = crypto.subtle.digest("SHA-256", new TextEncoder().encode(appRuntime)).then((hash) => {
			return `r${[...new Uint8Array(hash).slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("")}-`;
		});
		scopes.set(appRuntime, scope);
	}
	return scope;
}
/** The key of the envelope around an instance's params. */
const ENVELOPE = "statewalker.workflow";
/** A Workflow's event as its fragment's class sees it: the params out of their envelope, the id
* without its scope; with whose instance it is, the app runtime the envelope names checked against
* the id's scope. Undefined for an event no `workflowOf(ctx, …)` made. */
async function openWorkflowEvent(event) {
	const sealed = event.payload;
	const who = sealed?.[ENVELOPE];
	if (!who || typeof who.appRuntime !== "string") return void 0;
	const scope = await workflowScopeOf(who.appRuntime);
	if (!event.instanceId.startsWith(scope)) return void 0;
	return {
		...who,
		event: {
			...event,
			payload: sealed.payload,
			instanceId: event.instanceId.slice(scope.length)
		}
	};
}
/** Workflow `binding` as fragment `fragment` of app runtime `appRuntime` reaches its Workflow
* `workflow`: ids scoped to the runtime, params sealed with whose they are; with `job`, the
* instances it creates are the platform's jobs (`ctx.jobs`: their run gets `env.job`), run for
* `caller` when given. */
function scopedWorkflow(binding, appRuntime, fragment, workflow, options = {}) {
	const scope = workflowScopeOf(appRuntime);
	const checked = async (id) => {
		if (!ID$1.test(id) || id.length > 66) throw new Error(`(instance.invalid_id) Instance ID "${id}" is invalid: letters, digits, "-" and "_", at most 66`);
		return `${await scope}${id}`;
	};
	const seal = async (o = {}) => ({
		id: await checked(o.id ?? crypto.randomUUID()),
		params: {
			[ENVELOPE]: {
				fragment,
				workflow,
				appRuntime,
				...options.job ? { job: true } : {},
				...options.caller ? { caller: options.caller } : {}
			},
			payload: o.params
		}
	});
	/** The host's instance, its id as the fragment knows it. */
	const own = (instance, id) => ({
		id,
		status: () => instance.status(),
		pause: () => instance.pause(),
		resume: () => instance.resume(),
		terminate: () => instance.terminate(),
		restart: () => instance.restart(),
		sendEvent: (event) => instance.sendEvent(event)
	});
	const idOf = async (o) => (o.id ?? "").slice((await scope).length);
	return {
		async create(options) {
			const sealed = await seal(options);
			return own(await binding.create(sealed), await idOf(sealed));
		},
		async createBatch(batch) {
			const sealed = await Promise.all(batch.map(seal));
			const made = await binding.createBatch(sealed);
			return Promise.all(made.map(async (instance, i) => own(instance, await idOf(sealed[i] ?? {}))));
		},
		async get(id) {
			return own(await binding.get(await checked(id)), id);
		}
	};
}
// ../core.kernel/dist/fragment.js
/** The host's bindings that `fragment` declares, by name: what its server methods' context holds
* of them when app runtime `appRuntime` calls. A host's cell spreads this into each call's
* `ServerContext`. */
function bindingsOf(fragment, host, appRuntime) {
	const out = {};
	if (fragment?.bindings?.loader && host?.loader) out.loader = host.loader;
	const id = fragment?.id;
	const bound = (name) => id ? host?.workflows?.[workflowBindingOf(id, name)] : void 0;
	if (id && appRuntime !== void 0 && fragment?.bindings?.workflows?.some((w) => bound(w.name))) out.workflows = { of(workflow) {
		const name = workflowNameIn(fragment, workflow);
		const binding = bound(name);
		if (!binding) throw new Error(`"${id}": this host runs no Workflow "${name}"`);
		return scopedWorkflow(binding, appRuntime, id, name);
	} };
	const objects = {};
	if (fragment?.id) for (const o of fragment.bindings?.objects ?? []) {
		const binding = host?.objects?.[objectBindingOf(fragment.id, o.name)];
		if (binding) objects[o.name] = binding;
	}
	if (Object.keys(objects).length) out.objects = objects;
	return out;
}
/** The server method a fragment instance's alarm calls (`ServerContext.alarm`). */
const ALARM = "alarm";
/** A property no remote answers: `then` (so awaiting a remote calls nothing) and symbols. */
const isNoMethod = (method) => typeof method === "symbol" || method === "then";
/** Where `defineServer` keeps the server part's Workflows (read by `defineFragment`). */
const WORKFLOWS = Symbol.for("statewalker.core.kernel.workflows");
/** Where `defineServer` keeps the server part's stored state (`stateDeclarationOf`). */
const STATE = Symbol.for("statewalker.core.kernel.state");
/** The stored state a server part declares (`defineServer(methods, { state })`): what the host
* opens as its methods' `ctx.state`, and what tooling reads (never `api.ts` nor the manifest:
* stored state is the server part's own). Undefined when it declares none. */
const stateDeclarationOf = (server) => server?.[STATE];
/**
* The server part: its methods, run in the fragment's instance (its Durable Object), their
* context typed; returned unchanged. `workflows`: its Workflows by name (ADR
* fragment-declaration-api, point 4: Workflows only in the server part), each a Workflow class or
* the shorter `workflow(fn)`; the fragment's `bindings.workflows` are derived from them.
* `state`: its stored state, each key's schema (`s.*`) or a family of keys (`s.map`), which the
* methods reach as `ctx.state` (state.ts); type the methods with the same declaration
* (`ServerOf<Api, typeof state>`).
*
* @example
*   const state = { count: s.integer({ default: 0 }) };
*   const methods = {
*     count: ({ state }) => state.get("count"),
*     add: ({ state }, n: number) => state.put("count", state.get("count") + n),
*   } satisfies ServerOf<TallyApi, typeof state>;
*   export const server = defineServer(methods, { state });
*/
function defineServer(server, o = {}) {
	if (o.workflows) Object.defineProperty(server, WORKFLOWS, {
		value: o.workflows,
		configurable: true
	});
	if (o.state) {
		checkStateDeclaration(o.state);
		Object.defineProperty(server, STATE, {
			value: Object.freeze({ ...o.state }),
			configurable: true
		});
	}
	return server;
}
function command$1(token, handler, o) {
	const forwarding = typeof handler === "function" ? void 0 : handler;
	const { args: mapArgs, ...options } = typeof o === "object" ? o : {};
	const run = forwarding ? viaRun(token, forwarding, mapArgs) : handler;
	const title = typeof o === "string" ? o : options.title ?? token.title;
	const items = options.menu ? [].concat(options.menu) : [];
	return {
		kind: "command",
		id: token.id,
		title,
		access: token.access,
		expose: token.expose,
		input: token.input,
		...token.output ? { output: token.output } : {},
		...token.errors ? { errors: token.errors } : {},
		...token.http ? { http: token.http } : {},
		...forwarding ? { via: {
			adapter: forwarding.adapter.id,
			method: forwarding.method
		} } : {},
		...items.length ? { menus: items.map((m) => ({
			kind: "menu",
			command: token.id,
			...m,
			title: m.title ?? title ?? token.id
		})) } : {},
		run
	};
}
/**
* A command's handler that only forwards to `adapter`'s `method` (prototype P5): `command(Count,
* via(Greeter, "greetings"))`. The method gets the command's input as its one argument (none when
* the input declares no property), or what
* the options' `args(input, ctx)` give (`command(Job, via(Greeter, "greetingJob"), { args: ({ job
* }) => [job] })`). It runs in the runtime half, through the adapter as the caller: commands still
* reach the server part only through adapters (ADR fragment-declaration-api, point 2).
*/
function via(adapter, method) {
	if (isNoMethod(method)) throw new Error(`via: "${method}" cannot be forwarded`);
	return Object.freeze({
		kind: "via",
		adapter,
		method
	});
}
/** The handler `via` stands for, failing with `token`'s declared error on a `failed` answer. */
function viaRun(token, { adapter, method }, args) {
	return async (ctx, input) => {
		const gateway = ctx.get(adapter);
		const fn = gateway[method];
		if (typeof fn !== "function") throw new Error(`No method "${method}" on adapter "${adapter.id}"`);
		const declared = Object.keys(token.input?.properties ?? {}).length > 0;
		const answer = await fn.apply(gateway, [...args ? args(input, ctx) : declared ? [input] : []]);
		if (isFailed(answer)) {
			const { code, data } = answer["~failed"];
			return fail(token, code, data);
		}
		return answer;
	};
}
function adapter$1(token, factory) {
	return {
		kind: "adapter",
		id: token.id,
		level: "workspace",
		create: () => void 0,
		factory
	};
}
/**
* A gateway that forwards each of `names` to the server part's method of that name, as the
* caller the adapter was created for (prototype P1, H3): `adapter(Greeter, forward("greet", …))`.
* The adapter is a frozen object with those methods only: no `then` (awaiting it calls nothing),
* no other name (a name outside the interface is no method, refused before any call). Acting as
* the runtime stays an adapter written by hand (`f.asRuntime()`).
*/
function forward(...names) {
	for (const name of names) if (isNoMethod(name)) throw new Error(`forward: "${name}" cannot be forwarded`);
	const factory = (f) => {
		const server = f.server;
		const gateway = {};
		for (const name of names) gateway[name] = (...args) => server[name](...args);
		return Object.freeze(gateway);
	};
	return Object.assign(factory, { forwards: Object.freeze([...names]) });
}
/** Where `defineFragment` keeps contributions given as data (`contributes: [...]`). */
const DECLARED = Symbol.for("statewalker.core.kernel.contributions");
/** A fragment. Its `bindings.workflows` are derived from its server part's Workflows
* (`defineServer(methods, { workflows })`), after those it names itself (deprecated). A runtime
* half built apart from its server part has none: `withServer` pairs them. */
function defineFragment(declaration) {
	const { contributes } = declaration;
	let fragment = declaration;
	if (Array.isArray(contributes)) {
		const list = [...contributes];
		const read = Object.assign(() => [...list], { [DECLARED]: Object.freeze([...list]) });
		fragment = {
			...declaration,
			contributes: read
		};
	}
	return withWorkflows(fragment);
}
/**
* A runtime half paired with its server part, each built and loaded alone (prototype P1, H5;
* loading ADR point 5): the server module's `server` (`defineServer`) as the fragment's, its
* Workflows derived; `version` its package's (`package.json`). Returns a new fragment.
*/
function withServer(fragment, server, o = {}) {
	return withWorkflows({
		...fragment,
		...server ? { server } : {},
		...o.version !== void 0 ? { version: o.version } : {}
	});
}
function withWorkflows(fragment) {
	const declared = fragment.server?.[WORKFLOWS];
	if (!declared) return fragment;
	const named = fragment.bindings?.workflows ?? [];
	const derived = Object.entries(declared).filter(([name]) => !named.some((w) => w.name === name)).map(([name, c]) => ({
		name,
		class: c
	}));
	return {
		...fragment,
		bindings: {
			...fragment.bindings,
			workflows: [...named, ...derived]
		}
	};
}
// ../core.kernel/dist/jobs.js
/** The kinds of a person's wait. */
const JOB_WAITS = [
	"request",
	"ask-user",
	"approval"
];
/** `value` as a person's wait, or undefined for anything else. */
const jobWaitsOn = (value) => JOB_WAITS.includes(value) ? value : void 0;
/** What a cancelled job's run throws where its next step would start. */
var JobCancelled = class extends Error {
	constructor(id = "") {
		super(id ? `Job ${id} was cancelled` : "The job was cancelled");
		this.name = "JobCancelled";
	}
};
// ../../node_modules/.pnpm/@cfworker+json-schema@4.1.9/node_modules/@cfworker/json-schema/dist/esm/deep-compare-strict.js
function deepCompareStrict(a, b) {
	const typeofa = typeof a;
	if (typeofa !== typeof b) return false;
	const aIsArray = Array.isArray(a);
	if (aIsArray !== Array.isArray(b)) return false;
	if (aIsArray) {
		const length = a.length;
		if (length !== b.length) return false;
		for (let i = 0; i < length; i++) if (!deepCompareStrict(a[i], b[i])) return false;
		return true;
	}
	if (typeofa === "object") {
		if (!a || !b) return a === b;
		const aKeys = Object.keys(a);
		const bKeys = Object.keys(b);
		if (aKeys.length !== bKeys.length) return false;
		for (const k of aKeys) {
			if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
			if (!deepCompareStrict(a[k], b[k])) return false;
		}
		return true;
	}
	return a === b;
}
// ../../node_modules/.pnpm/@cfworker+json-schema@4.1.9/node_modules/@cfworker/json-schema/dist/esm/pointer.js
function encodePointer(p) {
	return encodeURI(escapePointer(p)).replace(/#/g, "%23");
}
function escapePointer(p) {
	return p.replace(/~/g, "~0").replace(/\//g, "~1");
}
// ../../node_modules/.pnpm/@cfworker+json-schema@4.1.9/node_modules/@cfworker/json-schema/dist/esm/dereference.js
const uriFragmentCharacter = /^[A-Za-z0-9._~!$&'()*+,;=:@/?-]$/;
const uriPercentEncoding = /^%[0-9A-Fa-f]{2}$/;
const uriUnreservedCharacter = /^[A-Za-z0-9._~-]$/;
function normalizeURIFragment(fragment) {
	let normalized = "";
	for (let index = 0; index < fragment.length;) {
		const character = fragment[index];
		const encoded = fragment.slice(index, index + 3);
		if (character === "%" && uriPercentEncoding.test(encoded)) {
			const decoded = String.fromCharCode(parseInt(encoded.slice(1), 16));
			normalized += uriUnreservedCharacter.test(decoded) ? decoded : encoded.toUpperCase();
			index += 3;
			continue;
		}
		const codePoint = String.fromCodePoint(fragment.codePointAt(index));
		normalized += uriFragmentCharacter.test(codePoint) ? codePoint : encodeURIComponent(codePoint);
		index += codePoint.length;
	}
	return normalized;
}
function resolveURI(reference, baseURI) {
	const url = new URL(reference, baseURI.href);
	url.hash = url.hash ? normalizeURIFragment(url.hash.slice(1)) : "";
	return url;
}
const schemaArrayKeyword = {
	prefixItems: true,
	items: true,
	allOf: true,
	anyOf: true,
	oneOf: true
};
const schemaMapKeyword = {
	$defs: true,
	definitions: true,
	properties: true,
	patternProperties: true,
	dependentSchemas: true
};
const ignoredKeyword = {
	id: true,
	$id: true,
	$ref: true,
	$schema: true,
	$anchor: true,
	$vocabulary: true,
	$comment: true,
	default: true,
	enum: true,
	const: true,
	required: true,
	dependentRequired: true,
	type: true,
	maximum: true,
	minimum: true,
	exclusiveMaximum: true,
	exclusiveMinimum: true,
	multipleOf: true,
	maxLength: true,
	minLength: true,
	pattern: true,
	format: true,
	maxItems: true,
	minItems: true,
	uniqueItems: true,
	maxProperties: true,
	minProperties: true
};
let initialBaseURI = typeof self !== "undefined" && self.location && self.location.origin !== "null" ? new URL(self.location.origin + self.location.pathname + location.search) : new URL("https://github.com/cfworker");
function dereference(schema, lookup = Object.create(null), baseURI = initialBaseURI, basePointer = "", registerIdentifiers = true) {
	if (schema && typeof schema === "object" && !Array.isArray(schema)) {
		const id = schema.$id || schema["id"];
		if (id && registerIdentifiers) {
			const url = resolveURI(id, baseURI);
			if (url.hash.length > 1) lookup[url.href] = schema;
			else {
				url.hash = "";
				if (basePointer === "") baseURI = url;
				else {
					dereference(schema, lookup, baseURI);
					registerIdentifiers = false;
				}
			}
		}
	} else if (schema !== true && schema !== false) return lookup;
	const schemaURI = baseURI.href + (basePointer ? "#" + basePointer : "");
	if (lookup[schemaURI] !== void 0 && lookup[schemaURI] !== schema) throw new Error(`Duplicate schema URI "${schemaURI}".`);
	lookup[schemaURI] = schema;
	if (schema === true || schema === false) return lookup;
	if (schema.__absolute_uri__ === void 0) Object.defineProperty(schema, "__absolute_uri__", {
		enumerable: false,
		value: schemaURI
	});
	if (schema.$ref && schema.__absolute_ref__ === void 0) {
		const url = resolveURI(schema.$ref, baseURI);
		Object.defineProperty(schema, "__absolute_ref__", {
			enumerable: false,
			value: url.href
		});
	}
	if (schema.$recursiveRef && schema.__absolute_recursive_ref__ === void 0) {
		const url = resolveURI(schema.$recursiveRef, baseURI);
		Object.defineProperty(schema, "__absolute_recursive_ref__", {
			enumerable: false,
			value: url.href
		});
	}
	if (schema.$anchor && registerIdentifiers) {
		const url = resolveURI("#" + schema.$anchor, baseURI);
		lookup[url.href] = schema;
	}
	for (let key in schema) {
		if (ignoredKeyword[key]) continue;
		const keyBase = `${basePointer}/${encodePointer(key)}`;
		const subSchema = schema[key];
		if (Array.isArray(subSchema)) {
			if (schemaArrayKeyword[key]) {
				const length = subSchema.length;
				for (let i = 0; i < length; i++) dereference(subSchema[i], lookup, baseURI, `${keyBase}/${i}`, registerIdentifiers);
			}
		} else if (schemaMapKeyword[key]) for (let subKey in subSchema) dereference(subSchema[subKey], lookup, baseURI, `${keyBase}/${encodePointer(subKey)}`, registerIdentifiers);
		else dereference(subSchema, lookup, baseURI, keyBase, registerIdentifiers);
	}
	return lookup;
}
// ../../node_modules/.pnpm/@cfworker+json-schema@4.1.9/node_modules/@cfworker/json-schema/dist/esm/format.js
const DATE = /^(\d\d\d\d)-(\d\d)-(\d\d)$/;
const DAYS = [
	0,
	31,
	28,
	31,
	30,
	31,
	30,
	31,
	31,
	30,
	31,
	30,
	31
];
const TIME = /^(\d\d):(\d\d):(\d\d)(\.\d+)?(z|([+-])(\d\d):(\d\d))?$/i;
const HOSTNAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[-0-9a-z]{0,61}[0-9a-z])?)*$/i;
const URIREF = /^(?:[a-z][a-z0-9+\-.]*:)?(?:\/\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)?(?:\?(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?$/i;
const URITEMPLATE = /^(?:(?:[^\x00-\x20\x7f"<>%\\^`{|}]|%[0-9a-f]{2})|\{[+#./;?&=,!@|]?(?:[a-z0-9_]|%[0-9a-f]{2})+(?:\.(?:[a-z0-9_]|%[0-9a-f]{2})+)*(?::[1-9][0-9]{0,3}|\*)?(?:,(?:[a-z0-9_]|%[0-9a-f]{2})+(?:\.(?:[a-z0-9_]|%[0-9a-f]{2})+)*(?::[1-9][0-9]{0,3}|\*)?)*\})*$/i;
const URL_ = /^(?:(?:https?|ftp):\/\/)(?:\S+(?::\S*)?@)?(?:(?!10(?:\.\d{1,3}){3})(?!127(?:\.\d{1,3}){3})(?!169\.254(?:\.\d{1,3}){2})(?!192\.168(?:\.\d{1,3}){2})(?!172\.(?:1[6-9]|2\d|3[0-1])(?:\.\d{1,3}){2})(?:[1-9]\d?|1\d\d|2[01]\d|22[0-3])(?:\.(?:1?\d{1,2}|2[0-4]\d|25[0-5])){2}(?:\.(?:[1-9]\d?|1\d\d|2[0-4]\d|25[0-4]))|(?:(?:[a-z\u{00a1}-\u{ffff}0-9]+-?)*[a-z\u{00a1}-\u{ffff}0-9]+)(?:\.(?:[a-z\u{00a1}-\u{ffff}0-9]+-?)*[a-z\u{00a1}-\u{ffff}0-9]+)*(?:\.(?:[a-z\u{00a1}-\u{ffff}]{2,})))(?::\d{2,5})?(?:\/[^\s]*)?$/iu;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const JSON_POINTER = /^(?:\/(?:[^~/]|~0|~1)*)*$/;
const JSON_POINTER_URI_FRAGMENT = /^#(?:\/(?:[a-z0-9_\-.!$&'()*+,;:=@]|%[0-9a-f]{2}|~0|~1)*)*$/i;
const RELATIVE_JSON_POINTER = /^(?:0|[1-9][0-9]*)(?:#|(?:\/(?:[^~/]|~0|~1)*)*)$/;
const EMAIL_ADDRESS = /^("(?:[\x20-\x21\x23-\x5b\x5d-\x7e]|\\[\x20-\x7e])*"|[a-z0-9.!#$%&'*+/=?^_`{|}~-]+)@(.+)$/i;
const EMAIL = (input) => {
	const matches = input.match(EMAIL_ADDRESS);
	if (!matches) return false;
	const name = matches[1];
	const host = matches[2];
	if (!name || !host || name.length > 64 || host.length > 253) return false;
	if (name[0] !== "\"" && (name[0] === "." || name.endsWith(".") || name.includes(".."))) return false;
	if (host.startsWith("[") && host.endsWith("]")) {
		const address = host.slice(1, -1);
		if (/^ipv6:/i.test(address)) return IPV6.test(address.slice(5));
		return IPV4.test(address);
	}
	return HOSTNAME.test(host);
};
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)$/;
const IPV6 = /^((([0-9a-f]{1,4}:){7}([0-9a-f]{1,4}|:))|(([0-9a-f]{1,4}:){6}(:[0-9a-f]{1,4}|((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3})|:))|(([0-9a-f]{1,4}:){5}(((:[0-9a-f]{1,4}){1,2})|:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3})|:))|(([0-9a-f]{1,4}:){4}(((:[0-9a-f]{1,4}){1,3})|((:[0-9a-f]{1,4})?:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){3}(((:[0-9a-f]{1,4}){1,4})|((:[0-9a-f]{1,4}){0,2}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){2}(((:[0-9a-f]{1,4}){1,5})|((:[0-9a-f]{1,4}){0,3}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){1}(((:[0-9a-f]{1,4}){1,6})|((:[0-9a-f]{1,4}){0,4}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(:(((:[0-9a-f]{1,4}){1,7})|((:[0-9a-f]{1,4}){0,5}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:)))$/i;
const DURATION = (input) => /^P(?:\d+W|(?:(?:\d+Y(?:\d+M(?:\d+D)?)?|\d+M(?:\d+D)?|\d+D)(?:T(?:\d+H(?:\d+M(?:\d+S)?)?|\d+M(?:\d+S)?|\d+S))?|T(?:\d+H(?:\d+M(?:\d+S)?)?|\d+M(?:\d+S)?|\d+S)))$/.test(input);
function bind(r) {
	return r.test.bind(r);
}
const format = {
	date,
	time: time.bind(void 0, true),
	"date-time": date_time,
	duration: DURATION,
	uri,
	"uri-reference": bind(URIREF),
	"uri-template": bind(URITEMPLATE),
	url: bind(URL_),
	email: EMAIL,
	hostname: bind(HOSTNAME),
	ipv4: bind(IPV4),
	ipv6: bind(IPV6),
	regex,
	uuid: bind(UUID),
	"json-pointer": bind(JSON_POINTER),
	"json-pointer-uri-fragment": bind(JSON_POINTER_URI_FRAGMENT),
	"relative-json-pointer": bind(RELATIVE_JSON_POINTER)
};
function isLeapYear(year) {
	return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}
function date(str) {
	const matches = str.match(DATE);
	if (!matches) return false;
	const yearPart = matches[1];
	const monthPart = matches[2];
	const dayPart = matches[3];
	if (!yearPart || !monthPart || !dayPart) return false;
	const year = +yearPart;
	const month = +monthPart;
	const day = +dayPart;
	const maxDay = month == 2 && isLeapYear(year) ? 29 : DAYS[month];
	return month >= 1 && month <= 12 && day >= 1 && maxDay !== void 0 && day <= maxDay;
}
function time(full, str) {
	const matches = str.match(TIME);
	if (!matches) return false;
	const hourPart = matches[1];
	const minutePart = matches[2];
	const secondPart = matches[3];
	if (!hourPart || !minutePart || !secondPart) return false;
	const hour = +hourPart;
	const minute = +minutePart;
	const second = +secondPart;
	const timeZone = matches[5];
	const offsetSign = matches[6];
	const offsetHour = +(matches[7] ?? 0);
	const offsetMinute = +(matches[8] ?? 0);
	if (hour > 23 || minute > 59 || second > 60 || offsetHour > 23 || offsetMinute > 59 || full && timeZone === void 0) return false;
	if (second < 60) return true;
	const offsetDirection = offsetSign === "+" ? 1 : offsetSign === "-" ? -1 : 0;
	return (hour * 60 + minute - offsetDirection * (offsetHour * 60 + offsetMinute) + 1440) % 1440 === 1439;
}
const DATE_TIME_SEPARATOR = /t|\s/i;
function date_time(str) {
	const [datePart, timePart, extra] = str.split(DATE_TIME_SEPARATOR);
	return datePart !== void 0 && timePart !== void 0 && extra === void 0 && date(datePart) && time(true, timePart);
}
const NOT_URI_FRAGMENT = /\/|:/;
const URI_PATTERN = /^(?:[a-z][a-z0-9+\-.]*:)(?:\/\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)(?:\?(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?$/i;
function uri(str) {
	return NOT_URI_FRAGMENT.test(str) && URI_PATTERN.test(str);
}
const Z_ANCHOR = /[^\\]\\Z/;
function regex(str) {
	if (Z_ANCHOR.test(str)) return false;
	try {
		new RegExp(str, "u");
		return true;
	} catch (e) {
		return false;
	}
}
// ../../node_modules/.pnpm/@cfworker+json-schema@4.1.9/node_modules/@cfworker/json-schema/dist/esm/ucs2-length.js
function ucs2length(s) {
	let result = 0;
	let length = s.length;
	let index = 0;
	let charCode;
	while (index < length) {
		result++;
		charCode = s.charCodeAt(index++);
		if (charCode >= 55296 && charCode <= 56319 && index < length) {
			charCode = s.charCodeAt(index);
			if ((charCode & 64512) == 56320) index++;
		}
	}
	return result;
}
// ../../node_modules/.pnpm/@cfworker+json-schema@4.1.9/node_modules/@cfworker/json-schema/dist/esm/validate.js
function hasOwnProperty(instance, key) {
	return Object.prototype.hasOwnProperty.call(instance, key);
}
function decimalInteger(value) {
	const coefficientAndExponent = Math.abs(value).toString().split("e");
	const coefficient = coefficientAndExponent[0];
	const exponent = coefficientAndExponent[1] ?? "0";
	const point = coefficient.indexOf(".");
	const fractionLength = point === -1 ? 0 : coefficient.length - point - 1;
	return [BigInt(coefficient.replace(".", "")), Number(exponent) - fractionLength];
}
function isMultipleOf(instance, divisor) {
	if (!Number.isFinite(instance) || !Number.isFinite(divisor) || divisor <= 0) return false;
	const [instanceCoefficient, instanceExponent] = decimalInteger(instance);
	const [divisorCoefficient, divisorExponent] = decimalInteger(divisor);
	const exponentDifference = instanceExponent - divisorExponent;
	if (exponentDifference >= 0) return instanceCoefficient * 10n ** BigInt(exponentDifference) % divisorCoefficient === 0n;
	return instanceCoefficient % (divisorCoefficient * 10n ** BigInt(-exponentDifference)) === 0n;
}
function validate(instance, schema, draft = "2019-09", lookup = dereference(schema), shortCircuit = true, recursiveAnchor = null, instanceLocation = "#", schemaLocation = "#", evaluated = Object.create(null)) {
	if (schema === true) return {
		valid: true,
		errors: []
	};
	if (schema === false) return {
		valid: false,
		errors: [{
			instanceLocation,
			keyword: "false",
			keywordLocation: instanceLocation,
			error: "False boolean schema."
		}]
	};
	const rawInstanceType = typeof instance;
	let instanceType;
	switch (rawInstanceType) {
		case "boolean":
		case "number":
		case "string":
			instanceType = rawInstanceType;
			break;
		case "object":
			if (instance === null) instanceType = "null";
			else if (Array.isArray(instance)) instanceType = "array";
			else instanceType = "object";
			break;
		default: throw new Error(`Instances of "${rawInstanceType}" type are not supported.`);
	}
	const { $ref, $recursiveRef, $recursiveAnchor, type: $type, const: $const, enum: $enum, required: $required, not: $not, anyOf: $anyOf, allOf: $allOf, oneOf: $oneOf, if: $if, then: $then, else: $else, format: $format, properties: $properties, patternProperties: $patternProperties, additionalProperties: $additionalProperties, unevaluatedProperties: $unevaluatedProperties, minProperties: $minProperties, maxProperties: $maxProperties, propertyNames: $propertyNames, dependentRequired: $dependentRequired, dependentSchemas: $dependentSchemas, dependencies: $dependencies, prefixItems: $prefixItems, items: $items, additionalItems: $additionalItems, unevaluatedItems: $unevaluatedItems, contains: $contains, minContains: $minContains, maxContains: $maxContains, minItems: $minItems, maxItems: $maxItems, uniqueItems: $uniqueItems, minimum: $minimum, maximum: $maximum, exclusiveMinimum: $exclusiveMinimum, exclusiveMaximum: $exclusiveMaximum, multipleOf: $multipleOf, minLength: $minLength, maxLength: $maxLength, pattern: $pattern, __absolute_ref__, __absolute_recursive_ref__ } = schema;
	const errors = [];
	if ($recursiveAnchor === true && recursiveAnchor === null) recursiveAnchor = schema;
	if ($recursiveRef === "#") {
		const refSchema = recursiveAnchor === null ? lookup[__absolute_recursive_ref__] : recursiveAnchor;
		const keywordLocation = `${schemaLocation}/$recursiveRef`;
		const result = validate(instance, recursiveAnchor === null ? schema : recursiveAnchor, draft, lookup, shortCircuit, refSchema, instanceLocation, keywordLocation, evaluated);
		if (!result.valid) errors.push({
			instanceLocation,
			keyword: "$recursiveRef",
			keywordLocation,
			error: "A subschema had errors."
		}, ...result.errors);
	}
	if ($ref !== void 0) {
		const refSchema = lookup[__absolute_ref__ || $ref];
		if (refSchema === void 0) {
			let message = `Unresolved $ref "${$ref}".`;
			if (__absolute_ref__ && __absolute_ref__ !== $ref) message += `  Absolute URI "${__absolute_ref__}".`;
			message += `\nKnown schemas:\n- ${Object.keys(lookup).join("\n- ")}`;
			throw new Error(message);
		}
		const keywordLocation = `${schemaLocation}/$ref`;
		const result = validate(instance, refSchema, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, keywordLocation, evaluated);
		if (!result.valid) errors.push({
			instanceLocation,
			keyword: "$ref",
			keywordLocation,
			error: "A subschema had errors."
		}, ...result.errors);
		if (draft === "4" || draft === "7") return {
			valid: errors.length === 0,
			errors
		};
	}
	if (Array.isArray($type)) {
		let length = $type.length;
		let valid = false;
		for (let i = 0; i < length; i++) if (instanceType === $type[i] || $type[i] === "integer" && instanceType === "number" && instance % 1 === 0 && instance === instance) {
			valid = true;
			break;
		}
		if (!valid) errors.push({
			instanceLocation,
			keyword: "type",
			keywordLocation: `${schemaLocation}/type`,
			error: `Instance type "${instanceType}" is invalid. Expected "${$type.join("\", \"")}".`
		});
	} else if ($type === "integer") {
		if (instanceType !== "number" || instance % 1 || instance !== instance) errors.push({
			instanceLocation,
			keyword: "type",
			keywordLocation: `${schemaLocation}/type`,
			error: `Instance type "${instanceType}" is invalid. Expected "${$type}".`
		});
	} else if ($type !== void 0 && instanceType !== $type) errors.push({
		instanceLocation,
		keyword: "type",
		keywordLocation: `${schemaLocation}/type`,
		error: `Instance type "${instanceType}" is invalid. Expected "${$type}".`
	});
	if ($const !== void 0) {
		if (instanceType === "object" || instanceType === "array") {
			if (!deepCompareStrict(instance, $const)) errors.push({
				instanceLocation,
				keyword: "const",
				keywordLocation: `${schemaLocation}/const`,
				error: `Instance does not match ${JSON.stringify($const)}.`
			});
		} else if (instance !== $const) errors.push({
			instanceLocation,
			keyword: "const",
			keywordLocation: `${schemaLocation}/const`,
			error: `Instance does not match ${JSON.stringify($const)}.`
		});
	}
	if ($enum !== void 0) {
		if (instanceType === "object" || instanceType === "array") {
			if (!$enum.some((value) => deepCompareStrict(instance, value))) errors.push({
				instanceLocation,
				keyword: "enum",
				keywordLocation: `${schemaLocation}/enum`,
				error: `Instance does not match any of ${JSON.stringify($enum)}.`
			});
		} else if (!$enum.some((value) => instance === value)) errors.push({
			instanceLocation,
			keyword: "enum",
			keywordLocation: `${schemaLocation}/enum`,
			error: `Instance does not match any of ${JSON.stringify($enum)}.`
		});
	}
	if ($not !== void 0) {
		const keywordLocation = `${schemaLocation}/not`;
		if (validate(instance, $not, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, keywordLocation).valid) errors.push({
			instanceLocation,
			keyword: "not",
			keywordLocation,
			error: "Instance matched \"not\" schema."
		});
	}
	let subEvaluateds = [];
	if ($anyOf !== void 0) {
		const keywordLocation = `${schemaLocation}/anyOf`;
		const errorsLength = errors.length;
		let anyValid = false;
		for (const [i, subSchema] of $anyOf.entries()) {
			const subEvaluated = Object.create(null);
			const result = validate(instance, subSchema, draft, lookup, shortCircuit, $recursiveAnchor === true ? recursiveAnchor : null, instanceLocation, `${keywordLocation}/${i}`, subEvaluated);
			errors.push(...result.errors);
			anyValid = anyValid || result.valid;
			if (result.valid) subEvaluateds.push(subEvaluated);
		}
		if (anyValid) errors.length = errorsLength;
		else errors.splice(errorsLength, 0, {
			instanceLocation,
			keyword: "anyOf",
			keywordLocation,
			error: "Instance does not match any subschemas."
		});
	}
	if ($allOf !== void 0) {
		const keywordLocation = `${schemaLocation}/allOf`;
		const errorsLength = errors.length;
		let allValid = true;
		for (const [i, subSchema] of $allOf.entries()) {
			const subEvaluated = Object.create(null);
			const result = validate(instance, subSchema, draft, lookup, shortCircuit, $recursiveAnchor === true ? recursiveAnchor : null, instanceLocation, `${keywordLocation}/${i}`, subEvaluated);
			errors.push(...result.errors);
			allValid = allValid && result.valid;
			if (result.valid) subEvaluateds.push(subEvaluated);
		}
		if (allValid) errors.length = errorsLength;
		else errors.splice(errorsLength, 0, {
			instanceLocation,
			keyword: "allOf",
			keywordLocation,
			error: `Instance does not match every subschema.`
		});
	}
	if ($oneOf !== void 0) {
		const keywordLocation = `${schemaLocation}/oneOf`;
		const errorsLength = errors.length;
		const matches = $oneOf.filter((subSchema, i) => {
			const subEvaluated = Object.create(null);
			const result = validate(instance, subSchema, draft, lookup, shortCircuit, $recursiveAnchor === true ? recursiveAnchor : null, instanceLocation, `${keywordLocation}/${i}`, subEvaluated);
			errors.push(...result.errors);
			if (result.valid) subEvaluateds.push(subEvaluated);
			return result.valid;
		}).length;
		if (matches === 1) errors.length = errorsLength;
		else errors.splice(errorsLength, 0, {
			instanceLocation,
			keyword: "oneOf",
			keywordLocation,
			error: `Instance does not match exactly one subschema (${matches} matches).`
		});
	}
	if (instanceType === "object" || instanceType === "array") Object.assign(evaluated, ...subEvaluateds);
	if ($if !== void 0) {
		const keywordLocation = `${schemaLocation}/if`;
		const ifEvaluated = Object.create(null);
		if (validate(instance, $if, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, keywordLocation, ifEvaluated).valid) {
			Object.assign(evaluated, ifEvaluated);
			if ($then !== void 0) {
				const thenEvaluated = Object.create(null);
				const thenResult = validate(instance, $then, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, `${schemaLocation}/then`, thenEvaluated);
				if (thenResult.valid) Object.assign(evaluated, thenEvaluated);
				else errors.push({
					instanceLocation,
					keyword: "if",
					keywordLocation,
					error: `Instance does not match "then" schema.`
				}, ...thenResult.errors);
			}
		} else if ($else !== void 0) {
			const elseEvaluated = Object.create(null);
			const elseResult = validate(instance, $else, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, `${schemaLocation}/else`, elseEvaluated);
			if (elseResult.valid) Object.assign(evaluated, elseEvaluated);
			else errors.push({
				instanceLocation,
				keyword: "if",
				keywordLocation,
				error: `Instance does not match "else" schema.`
			}, ...elseResult.errors);
		}
	}
	if (instanceType === "object") {
		if ($required !== void 0) {
			for (const key of $required) if (!hasOwnProperty(instance, key)) errors.push({
				instanceLocation,
				keyword: "required",
				keywordLocation: `${schemaLocation}/required`,
				error: `Instance does not have required property "${key}".`
			});
		}
		const keys = Object.keys(instance);
		if ($minProperties !== void 0 && keys.length < $minProperties) errors.push({
			instanceLocation,
			keyword: "minProperties",
			keywordLocation: `${schemaLocation}/minProperties`,
			error: `Instance does not have at least ${$minProperties} properties.`
		});
		if ($maxProperties !== void 0 && keys.length > $maxProperties) errors.push({
			instanceLocation,
			keyword: "maxProperties",
			keywordLocation: `${schemaLocation}/maxProperties`,
			error: `Instance does not have at least ${$maxProperties} properties.`
		});
		if ($propertyNames !== void 0) {
			const keywordLocation = `${schemaLocation}/propertyNames`;
			for (const key in instance) {
				const subInstancePointer = `${instanceLocation}/${encodePointer(key)}`;
				const result = validate(key, $propertyNames, draft, lookup, shortCircuit, recursiveAnchor, subInstancePointer, keywordLocation);
				if (!result.valid) errors.push({
					instanceLocation,
					keyword: "propertyNames",
					keywordLocation,
					error: `Property name "${key}" does not match schema.`
				}, ...result.errors);
			}
		}
		if ($dependentRequired !== void 0) {
			const keywordLocation = `${schemaLocation}/dependantRequired`;
			for (const key in $dependentRequired) if (hasOwnProperty(instance, key)) {
				const required = $dependentRequired[key];
				for (const dependantKey of required) if (!hasOwnProperty(instance, dependantKey)) errors.push({
					instanceLocation,
					keyword: "dependentRequired",
					keywordLocation,
					error: `Instance has "${key}" but does not have "${dependantKey}".`
				});
			}
		}
		if ($dependentSchemas !== void 0) for (const [key, dependentSchema] of Object.entries($dependentSchemas)) {
			const keywordLocation = `${schemaLocation}/dependentSchemas`;
			if (hasOwnProperty(instance, key)) {
				const dependentEvaluated = Object.create(null);
				const result = validate(instance, dependentSchema, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, `${keywordLocation}/${encodePointer(key)}`, dependentEvaluated);
				if (result.valid) Object.assign(evaluated, dependentEvaluated);
				else errors.push({
					instanceLocation,
					keyword: "dependentSchemas",
					keywordLocation,
					error: `Instance has "${key}" but does not match dependant schema.`
				}, ...result.errors);
			}
		}
		if ($dependencies !== void 0) {
			const keywordLocation = `${schemaLocation}/dependencies`;
			for (const key in $dependencies) if (hasOwnProperty(instance, key)) {
				const propsOrSchema = $dependencies[key];
				if (Array.isArray(propsOrSchema)) {
					for (const dependantKey of propsOrSchema) if (!hasOwnProperty(instance, dependantKey)) errors.push({
						instanceLocation,
						keyword: "dependencies",
						keywordLocation,
						error: `Instance has "${key}" but does not have "${dependantKey}".`
					});
				} else {
					const result = validate(instance, propsOrSchema, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, `${keywordLocation}/${encodePointer(key)}`);
					if (!result.valid) errors.push({
						instanceLocation,
						keyword: "dependencies",
						keywordLocation,
						error: `Instance has "${key}" but does not match dependant schema.`
					}, ...result.errors);
				}
			}
		}
		const thisEvaluated = Object.create(null);
		let stop = false;
		if ($properties !== void 0) {
			const keywordLocation = `${schemaLocation}/properties`;
			for (const [key, propertySchema] of Object.entries($properties)) {
				if (!hasOwnProperty(instance, key)) continue;
				const subInstancePointer = `${instanceLocation}/${encodePointer(key)}`;
				const result = validate(instance[key], propertySchema, draft, lookup, shortCircuit, recursiveAnchor, subInstancePointer, `${keywordLocation}/${encodePointer(key)}`);
				thisEvaluated[key] = true;
				if (result.valid) evaluated[key] = true;
				else {
					stop = shortCircuit;
					errors.push({
						instanceLocation,
						keyword: "properties",
						keywordLocation,
						error: `Property "${key}" does not match schema.`
					}, ...result.errors);
					if (stop) break;
				}
			}
		}
		if (!stop && $patternProperties !== void 0) {
			const keywordLocation = `${schemaLocation}/patternProperties`;
			for (const [pattern, subSchema] of Object.entries($patternProperties)) {
				const regex = new RegExp(pattern, "u");
				for (const key in instance) {
					if (!regex.test(key)) continue;
					const subInstancePointer = `${instanceLocation}/${encodePointer(key)}`;
					const result = validate(instance[key], subSchema, draft, lookup, shortCircuit, recursiveAnchor, subInstancePointer, `${keywordLocation}/${encodePointer(pattern)}`);
					thisEvaluated[key] = true;
					if (result.valid) evaluated[key] = true;
					else {
						stop = shortCircuit;
						errors.push({
							instanceLocation,
							keyword: "patternProperties",
							keywordLocation,
							error: `Property "${key}" matches pattern "${pattern}" but does not match associated schema.`
						}, ...result.errors);
					}
				}
			}
		}
		if (!stop && $additionalProperties !== void 0) {
			const keywordLocation = `${schemaLocation}/additionalProperties`;
			for (const key in instance) {
				if (thisEvaluated[key]) continue;
				const subInstancePointer = `${instanceLocation}/${encodePointer(key)}`;
				const result = validate(instance[key], $additionalProperties, draft, lookup, shortCircuit, recursiveAnchor, subInstancePointer, keywordLocation);
				if (result.valid) evaluated[key] = true;
				else {
					stop = shortCircuit;
					errors.push({
						instanceLocation,
						keyword: "additionalProperties",
						keywordLocation,
						error: `Property "${key}" does not match additional properties schema.`
					}, ...result.errors);
				}
			}
		} else if (!stop && $unevaluatedProperties !== void 0) {
			const keywordLocation = `${schemaLocation}/unevaluatedProperties`;
			for (const key in instance) if (!evaluated[key]) {
				const subInstancePointer = `${instanceLocation}/${encodePointer(key)}`;
				const result = validate(instance[key], $unevaluatedProperties, draft, lookup, shortCircuit, recursiveAnchor, subInstancePointer, keywordLocation);
				if (result.valid) evaluated[key] = true;
				else errors.push({
					instanceLocation,
					keyword: "unevaluatedProperties",
					keywordLocation,
					error: `Property "${key}" does not match unevaluated properties schema.`
				}, ...result.errors);
			}
		}
	} else if (instanceType === "array") {
		if ($maxItems !== void 0 && instance.length > $maxItems) errors.push({
			instanceLocation,
			keyword: "maxItems",
			keywordLocation: `${schemaLocation}/maxItems`,
			error: `Array has too many items (${instance.length} > ${$maxItems}).`
		});
		if ($minItems !== void 0 && instance.length < $minItems) errors.push({
			instanceLocation,
			keyword: "minItems",
			keywordLocation: `${schemaLocation}/minItems`,
			error: `Array has too few items (${instance.length} < ${$minItems}).`
		});
		const length = instance.length;
		let i = 0;
		let stop = false;
		if ($prefixItems !== void 0) {
			const keywordLocation = `${schemaLocation}/prefixItems`;
			const length2 = Math.min($prefixItems.length, length);
			for (; i < length2; i++) {
				const result = validate(instance[i], $prefixItems[i], draft, lookup, shortCircuit, recursiveAnchor, `${instanceLocation}/${i}`, `${keywordLocation}/${i}`);
				evaluated[i] = true;
				if (!result.valid) {
					stop = shortCircuit;
					errors.push({
						instanceLocation,
						keyword: "prefixItems",
						keywordLocation,
						error: `Items did not match schema.`
					}, ...result.errors);
					if (stop) break;
				}
			}
		}
		if ($items !== void 0) {
			const keywordLocation = `${schemaLocation}/items`;
			if (Array.isArray($items)) {
				const length2 = Math.min($items.length, length);
				for (; i < length2; i++) {
					const result = validate(instance[i], $items[i], draft, lookup, shortCircuit, recursiveAnchor, `${instanceLocation}/${i}`, `${keywordLocation}/${i}`);
					evaluated[i] = true;
					if (!result.valid) {
						stop = shortCircuit;
						errors.push({
							instanceLocation,
							keyword: "items",
							keywordLocation,
							error: `Items did not match schema.`
						}, ...result.errors);
						if (stop) break;
					}
				}
			} else for (; i < length; i++) {
				const result = validate(instance[i], $items, draft, lookup, shortCircuit, recursiveAnchor, `${instanceLocation}/${i}`, keywordLocation);
				evaluated[i] = true;
				if (!result.valid) {
					stop = shortCircuit;
					errors.push({
						instanceLocation,
						keyword: "items",
						keywordLocation,
						error: `Items did not match schema.`
					}, ...result.errors);
					if (stop) break;
				}
			}
			if (!stop && $additionalItems !== void 0) {
				const keywordLocation = `${schemaLocation}/additionalItems`;
				for (; i < length; i++) {
					const result = validate(instance[i], $additionalItems, draft, lookup, shortCircuit, recursiveAnchor, `${instanceLocation}/${i}`, keywordLocation);
					evaluated[i] = true;
					if (!result.valid) {
						stop = shortCircuit;
						errors.push({
							instanceLocation,
							keyword: "additionalItems",
							keywordLocation,
							error: `Items did not match additional items schema.`
						}, ...result.errors);
					}
				}
			}
		}
		if ($contains !== void 0) {
			if (length === 0 && $minContains === void 0) errors.push({
				instanceLocation,
				keyword: "contains",
				keywordLocation: `${schemaLocation}/contains`,
				error: `Array is empty. It must contain at least one item matching the schema.`
			});
			else if ($minContains !== void 0 && length < $minContains) errors.push({
				instanceLocation,
				keyword: "minContains",
				keywordLocation: `${schemaLocation}/minContains`,
				error: `Array has less items (${length}) than minContains (${$minContains}).`
			});
			else {
				const keywordLocation = `${schemaLocation}/contains`;
				const errorsLength = errors.length;
				let contained = 0;
				for (let j = 0; j < length; j++) {
					const result = validate(instance[j], $contains, draft, lookup, shortCircuit, recursiveAnchor, `${instanceLocation}/${j}`, keywordLocation);
					if (result.valid) {
						evaluated[j] = true;
						contained++;
					} else errors.push(...result.errors);
				}
				if (contained >= ($minContains || 0)) errors.length = errorsLength;
				if ($minContains === void 0 && contained === 0) errors.splice(errorsLength, 0, {
					instanceLocation,
					keyword: "contains",
					keywordLocation,
					error: `Array does not contain item matching schema.`
				});
				else if ($minContains !== void 0 && contained < $minContains) errors.push({
					instanceLocation,
					keyword: "minContains",
					keywordLocation: `${schemaLocation}/minContains`,
					error: `Array must contain at least ${$minContains} items matching schema. Only ${contained} items were found.`
				});
				else if ($maxContains !== void 0 && contained > $maxContains) errors.push({
					instanceLocation,
					keyword: "maxContains",
					keywordLocation: `${schemaLocation}/maxContains`,
					error: `Array may contain at most ${$maxContains} items matching schema. ${contained} items were found.`
				});
			}
		}
		if (!stop && $unevaluatedItems !== void 0) {
			const keywordLocation = `${schemaLocation}/unevaluatedItems`;
			for (; i < length; i++) {
				if (evaluated[i]) continue;
				const result = validate(instance[i], $unevaluatedItems, draft, lookup, shortCircuit, recursiveAnchor, `${instanceLocation}/${i}`, keywordLocation);
				evaluated[i] = true;
				if (!result.valid) errors.push({
					instanceLocation,
					keyword: "unevaluatedItems",
					keywordLocation,
					error: `Items did not match unevaluated items schema.`
				}, ...result.errors);
			}
		}
		if ($uniqueItems) for (let j = 0; j < length; j++) {
			const a = instance[j];
			const ao = typeof a === "object" && a !== null;
			for (let k = 0; k < length; k++) {
				if (j === k) continue;
				const b = instance[k];
				if (a === b || ao && typeof b === "object" && b !== null && deepCompareStrict(a, b)) {
					errors.push({
						instanceLocation,
						keyword: "uniqueItems",
						keywordLocation: `${schemaLocation}/uniqueItems`,
						error: `Duplicate items at indexes ${j} and ${k}.`
					});
					j = Number.MAX_SAFE_INTEGER;
					k = Number.MAX_SAFE_INTEGER;
				}
			}
		}
	} else if (instanceType === "number") {
		if (draft === "4") {
			if ($minimum !== void 0 && ($exclusiveMinimum === true && instance <= $minimum || instance < $minimum)) errors.push({
				instanceLocation,
				keyword: "minimum",
				keywordLocation: `${schemaLocation}/minimum`,
				error: `${instance} is less than ${$exclusiveMinimum ? "or equal to " : ""} ${$minimum}.`
			});
			if ($maximum !== void 0 && ($exclusiveMaximum === true && instance >= $maximum || instance > $maximum)) errors.push({
				instanceLocation,
				keyword: "maximum",
				keywordLocation: `${schemaLocation}/maximum`,
				error: `${instance} is greater than ${$exclusiveMaximum ? "or equal to " : ""} ${$maximum}.`
			});
		} else {
			if ($minimum !== void 0 && instance < $minimum) errors.push({
				instanceLocation,
				keyword: "minimum",
				keywordLocation: `${schemaLocation}/minimum`,
				error: `${instance} is less than ${$minimum}.`
			});
			if ($maximum !== void 0 && instance > $maximum) errors.push({
				instanceLocation,
				keyword: "maximum",
				keywordLocation: `${schemaLocation}/maximum`,
				error: `${instance} is greater than ${$maximum}.`
			});
			if ($exclusiveMinimum !== void 0 && instance <= $exclusiveMinimum) errors.push({
				instanceLocation,
				keyword: "exclusiveMinimum",
				keywordLocation: `${schemaLocation}/exclusiveMinimum`,
				error: `${instance} is less than ${$exclusiveMinimum}.`
			});
			if ($exclusiveMaximum !== void 0 && instance >= $exclusiveMaximum) errors.push({
				instanceLocation,
				keyword: "exclusiveMaximum",
				keywordLocation: `${schemaLocation}/exclusiveMaximum`,
				error: `${instance} is greater than or equal to ${$exclusiveMaximum}.`
			});
		}
		if ($multipleOf !== void 0) {
			if (!isMultipleOf(instance, $multipleOf)) errors.push({
				instanceLocation,
				keyword: "multipleOf",
				keywordLocation: `${schemaLocation}/multipleOf`,
				error: `${instance} is not a multiple of ${$multipleOf}.`
			});
		}
	} else if (instanceType === "string") {
		const length = $minLength === void 0 && $maxLength === void 0 ? 0 : ucs2length(instance);
		if ($minLength !== void 0 && length < $minLength) errors.push({
			instanceLocation,
			keyword: "minLength",
			keywordLocation: `${schemaLocation}/minLength`,
			error: `String is too short (${length} < ${$minLength}).`
		});
		if ($maxLength !== void 0 && length > $maxLength) errors.push({
			instanceLocation,
			keyword: "maxLength",
			keywordLocation: `${schemaLocation}/maxLength`,
			error: `String is too long (${length} > ${$maxLength}).`
		});
		if ($pattern !== void 0 && !new RegExp($pattern, "u").test(instance)) errors.push({
			instanceLocation,
			keyword: "pattern",
			keywordLocation: `${schemaLocation}/pattern`,
			error: `String does not match pattern.`
		});
		if ($format !== void 0 && format[$format] && !format[$format](instance)) errors.push({
			instanceLocation,
			keyword: "format",
			keywordLocation: `${schemaLocation}/format`,
			error: `String does not match format "${$format}".`
		});
	}
	return {
		valid: errors.length === 0,
		errors
	};
}
// ../../node_modules/.pnpm/@cfworker+json-schema@4.1.9/node_modules/@cfworker/json-schema/dist/esm/validator.js
var Validator = class {
	schema;
	draft;
	shortCircuit;
	lookup;
	constructor(schema, draft = "2019-09", shortCircuit = true) {
		this.schema = schema;
		this.draft = draft;
		this.shortCircuit = shortCircuit;
		this.lookup = dereference(schema);
	}
	validate(instance) {
		return validate(instance, this.schema, this.draft, this.lookup, this.shortCircuit);
	}
	addSchema(schema, id) {
		if (id) schema = {
			...schema,
			$id: id
		};
		dereference(schema, this.lookup);
	}
};
// ../core.kernel/dist/json-check.js
/** The keywords that only report that something below them failed. */
const ENCLOSING = /* @__PURE__ */ new Set([
	"properties",
	"items",
	"prefixItems",
	"additionalProperties",
	"allOf",
	"anyOf",
	"oneOf",
	"$ref"
]);
const validators = /* @__PURE__ */ new WeakMap();
/** `value` as JSON reads it: an `undefined` property is absent, an `undefined` item is null. The
* validator refuses `undefined` outright, and an in-process caller or handler may leave optional
* keys undefined. Copies only what holds an `undefined`. */
function asJson(value) {
	if (Array.isArray(value)) {
		let copy;
		value.forEach((item, i) => {
			const json = item === void 0 ? null : asJson(item);
			if (json === item) return;
			copy ??= value.slice();
			copy[i] = json;
		});
		return copy ?? value;
	}
	if (value === null || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return value;
	let copy;
	for (const [key, item] of Object.entries(value)) {
		const json = item === void 0 ? void 0 : asJson(item);
		if (json !== item || item === void 0) {
			copy ??= { ...value };
			if (json === void 0) delete copy[key];
			else copy[key] = json;
		}
	}
	return copy ?? value;
}
/** What is wrong with `value` against plain JSON Schema `schema` (2020-12): none when it fits. One
* checker per schema object, kept while the schema lives. */
function checkJson(schema, value) {
	let validator = validators.get(schema);
	if (!validator) {
		validator = new Validator(schema, "2020-12", false);
		validators.set(schema, validator);
	}
	const { valid, errors } = validator.validate(asJson(value));
	if (valid) return [];
	const leaves = errors.filter((e) => !ENCLOSING.has(e.keyword));
	const seen = /* @__PURE__ */ new Set();
	return (leaves.length ? leaves : errors).flatMap((e) => {
		const at = decodeURIComponent(e.instanceLocation.replace(/^#/, "")) || "/";
		const message = e.keyword === "false" ? "Not expected." : e.error;
		const key = `${at}\n${message}`;
		if (seen.has(key)) return [];
		seen.add(key);
		return [{
			at,
			message
		}];
	});
}
// ../core.kernel/dist/schema.js
const plain = (s) => JSON.parse(JSON.stringify(s));
const at = (pointer) => pointer === "/" ? [] : pointer.slice(1).split("/").map((p) => p.replaceAll("~1", "/").replaceAll("~0", "~")).map((p) => /^\d+$/.test(p) ? Number(p) : p);
/** `json` as a kernel schema of type `T`: its keys in the order given, annotations last. */
function make(json, annotations = {}, optional = false, outputJson, marks = {}) {
	const schema = { ...json };
	for (const [k, v] of Object.entries(annotations)) if (v !== void 0) schema[k] = v;
	let copy;
	const plainCopy = () => {
		copy ??= plain(schema);
		return copy;
	};
	Object.defineProperty(schema, "~standard", { value: Object.freeze({
		version: 1,
		vendor: "statewalker",
		validate(value) {
			const problems = checkJson(plainCopy(), value);
			return problems.length ? { issues: problems.map((p) => ({
				message: p.message,
				path: at(p.at)
			})) } : { value };
		},
		jsonSchema: {
			input: () => plain(schema),
			output: () => outputJson ? plain(outputJson) : plain(schema)
		}
	}) });
	if (optional) Object.defineProperty(schema, "~optional", { value: true });
	for (const [k, value] of Object.entries(marks)) Object.defineProperty(schema, k, { value });
	return Object.freeze(schema);
}
function split(o) {
	const { description, title, examples, default: dflt, ...rest } = o ?? {};
	return [rest, {
		description,
		title,
		examples,
		default: dflt
	}];
}
const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== void 0));
const isKernel = (x) => x?.["~standard"]?.vendor === "statewalker";
const hasJsonSchema = (x) => typeof x?.["~standard"]?.jsonSchema?.input === "function";
/**
* A library's schema as a kernel schema: its JSON Schema 2020-12 taken once (input side as the
* schema, output side kept for results), its types the library's. From then on it is plain JSON,
* checked by the kernel's validator; the library is not asked again. A schema JSON Schema can't
* say (a transform, a refinement) makes the library's converter throw (ADR point 8).
*/
function from(schema, toJsonSchema) {
	if (isKernel(schema)) return schema;
	const std = hasJsonSchema(schema) ? schema : toJsonSchema?.(schema);
	if (!std || !hasJsonSchema(std)) throw noJsonSchema(schema);
	const input = jsonSchemaOf(std, "input");
	const output = jsonSchemaOf(std, "output");
	const same = JSON.stringify(input) === JSON.stringify(output);
	return make(input, {}, optionalIn(schema), same ? void 0 : output);
}
/** A library's schema as a command's contract: itself when it carries `~standard.jsonSchema`,
* else what its converter makes of it (Valibot's `toStandardJsonSchema`, which keeps Valibot's
* `validate`). */
function libraryContract(schema, toJsonSchema) {
	const std = hasJsonSchema(schema) ? schema : toJsonSchema?.(schema);
	if (!std || !hasJsonSchema(std)) throw noJsonSchema(schema);
	return std;
}
const noJsonSchema = (schema) => /* @__PURE__ */ new TypeError(`A ${schema["~standard"].vendor} schema without ~standard.jsonSchema: pass its converter (declare(ID, { toJsonSchema }) or s.from(schema, toJsonSchema))`);
/** Any schema-like as a kernel schema; plain JSON Schema as `s.json`. */
function kernelOf(x, toJsonSchema) {
	if (isKernel(x)) return x;
	if (x["~standard"]) return from(x, toJsonSchema);
	return make(plain(x));
}
/** A library schema is optional in an object when it accepts `undefined` (its own validate,
* asked once at declaration; an async answer counts as required). */
function optionalIn(x) {
	if (isKernel(x)) return Boolean(x["~optional"]);
	const r = (0, x["~standard"].validate)?.(void 0);
	return !!r && typeof r.then !== "function" && !r.issues;
}
function string$1(o) {
	const [rest, a] = split(o);
	const json = Object.entries(rest).map(([k, v]) => {
		if (!(v instanceof RegExp)) return [k, v];
		if (v.flags && v.flags !== "u") throw new Error(`s.string: ${k} /${v.source}/${v.flags} has flags JSON Schema cannot carry`);
		return [k, v.source];
	});
	return make({
		type: "string",
		...defined(Object.fromEntries(json))
	}, a);
}
const numeric = (type) => (o) => {
	const [rest, a] = split(o);
	return make({
		type,
		...defined(rest)
	}, a);
};
function object$1(properties, o, toJsonSchema) {
	const [{ strict }, a] = split(o);
	const required = Object.keys(properties).filter((k) => !optionalIn(properties[k]));
	return make({
		type: "object",
		properties: Object.fromEntries(Object.entries(properties).map(([k, x]) => [k, kernelOf(x, toJsonSchema)])),
		required,
		...strict ? { additionalProperties: false } : {}
	}, a);
}
function json$1(schema, a) {
	return make(plain(schema), a);
}
const s = {
	string: string$1,
	number: numeric("number"),
	integer: numeric("integer"),
	boolean: (a) => make({ type: "boolean" }, a),
	null: (a) => make({ type: "null" }, a),
	/** Any value (`{}`). */
	unknown: (a) => make({}, a),
	literal: (value, a) => make({ const: value }, a),
	enum: (values, a) => {
		const types = new Set(values.map((x) => typeof x));
		const [only] = types;
		return make({
			enum: values,
			...types.size === 1 ? { type: only } : {}
		}, a);
	},
	array: (items, o) => {
		const [rest, a] = split(o);
		return make({
			type: "array",
			items: kernelOf(items),
			...defined(rest)
		}, a);
	},
	object: object$1,
	/** `object(properties, { strict: true })`: what a command's input usually is. */
	strict: (properties, a) => object$1(properties, {
		...a,
		strict: true
	}),
	/** A map of string keys to values of one schema. */
	record: (values, a) => make({
		type: "object",
		propertyNames: { type: "string" },
		additionalProperties: kernelOf(values)
	}, a),
	/** A family of stored keys (`state`, state.ts): `state.map(name).get(sub)` reads key
	* `<name>/<sub>`, each value checked by `of`. Its JSON Schema is a record's; its items' schema
	* is its `~map`. */
	map: (of) => {
		const item = kernelOf(of);
		return make({
			type: "object",
			propertyNames: { type: "string" },
			additionalProperties: item
		}, {}, false, void 0, { "~map": item });
	},
	union: (of, a) => make({ anyOf: of.map((x) => kernelOf(x)) }, a),
	nullable: (of, a) => make({ anyOf: [kernelOf(of), { type: "null" }] }, a),
	/** The property may be missing (in an object). */
	optional: (of) => make(plain(kernelOf(of)), {}, true),
	/** `schema` with its description (or other annotations) set. */
	describe: (schema, a) => {
		const ann = typeof a === "string" ? { description: a } : a;
		const json = plain(schema);
		const output = schema["~standard"]?.jsonSchema?.output?.();
		const outputJson = output && JSON.stringify(output) !== JSON.stringify(json) ? {
			...output,
			...defined(ann)
		} : void 0;
		return make(json, ann, Boolean(schema["~optional"]), outputJson);
	},
	/** Plain JSON Schema the builders do not write (`$ref`/`$defs`, `patternProperties`,
	* `oneOf`, …), typed `T` by its author: the escape hatch, checked by the same validator. */
	json: json$1,
	/** A library's schema (Valibot, zod 4, ArkType, …) as a kernel schema: plain JSON from now on,
	* typed by the library. `toJsonSchema` for a library whose schemas carry no
	* `~standard.jsonSchema` (Valibot's `toStandardJsonSchema`). */
	from
};
const isSchema = (x) => typeof x["~standard"] === "object";
/** A shape as a kernel schema: a library schema converted (`s.from`), a record
* `s.strict(record)`. */
const schemaOf = (shape, toJsonSchema) => isSchema(shape) ? kernelOf(shape, toJsonSchema) : object$1(shape, { strict: true }, toJsonSchema);
function declare(id, { toJsonSchema } = {}) {
	const keys = declare$1(id);
	const schemaOf_ = (x) => isSchema(x) && !isKernel(x) ? libraryContract(x, toJsonSchema) : schemaOf(x, toJsonSchema);
	return {
		...keys,
		command(local, { input, output, errors, ...meta }) {
			return keys.command(local, {
				...meta,
				...input ? { input: schemaOf_(input) } : {},
				...output ? { output: schemaOf_(output) } : {},
				...errors ? { errors: Object.fromEntries(Object.entries(errors).map(([code, x]) => [code, schemaOf_(x)])) } : {}
			});
		}
	};
}
// ../../node_modules/.pnpm/@valibot+to-json-schema@1.8.1_valibot@1.6.0_typescript@7.0.2_/node_modules/@valibot/to-json-schema/dist/index.mjs
/**
* Adds an error message to the errors array.
*
* @param errors The array of error messages.
* @param message The error message to add.
*
* @returns The new errors.
*/
function addError(errors, message) {
	if (errors) {
		errors.push(message);
		return errors;
	}
	return [message];
}
const ESCAPE_REGEX = /[.*+?^${}()|[\]\\]/g;
/**
* Escapes special regex characters in a string.
*
* @param string The string to escape.
*
* @returns The escaped string.
*/
function escapeRegExp(string) {
	return string.replace(ESCAPE_REGEX, "\\$&");
}
/**
* Throws an error or logs a warning based on the configuration.
*
* @param message The message to throw or log.
* @param config The conversion configuration.
*/
function handleError(message, config) {
	switch (config?.errorMode) {
		case "ignore": break;
		case "warn":
			console.warn(message);
			break;
		default: throw new Error(message);
	}
}
/**
* Whether a value is JSON compatible for a const keyword.
*
* @param value The value to check.
*
* @returns Whether the value is JSON compatible.
*/
function isJsonConstValue(value) {
	return typeof value === "boolean" || typeof value === "number" && Number.isFinite(value) || typeof value === "string";
}
/**
* Whether values are JSON compatible for an enum keyword.
*
* @param values The values to check.
*
* @returns Whether the values are JSON compatible.
*/
function isJsonEnumValues(values) {
	return values.every(isJsonConstValue);
}
/**
* Schema reference map with collision-free reference ID allocation.
*/
var ReferenceMap = class extends Map {
	/**
	* Creates an empty schema reference map.
	*/
	constructor() {
		super();
		this.count = 0;
		this.usedIds = /* @__PURE__ */ new Set();
	}
	/**
	* Adds a schema reference and reserves its ID.
	*
	* @param schema The Valibot schema.
	* @param referenceId The reference ID.
	*
	* @returns The reference map.
	*/
	set(schema, referenceId) {
		this.usedIds.add(referenceId);
		return super.set(schema, referenceId);
	}
	/**
	* Creates a reference ID that is not yet used.
	*
	* @param definitions The JSON Schema definitions.
	*
	* @returns The unused reference ID.
	*/
	createId(definitions) {
		while (this.usedIds.has(`${this.count}`) || `${this.count}` in definitions) this.count++;
		return `${this.count++}`;
	}
};
/**
* Returns the stricter lower bound.
*
* @param current The current lower bound.
* @param value The new lower bound.
*
* @returns The stricter lower bound.
*/
function getLowerBound(current, value) {
	if (typeof current !== "number" || !Number.isFinite(current) || value > current) return value;
	return current;
}
/**
* Returns the stricter upper bound.
*
* @param current The current upper bound.
* @param value The new upper bound.
*
* @returns The stricter upper bound.
*/
function getUpperBound(current, value) {
	if (typeof current !== "number" || !Number.isFinite(current) || value < current) return value;
	return current;
}
/**
* Returns the combined not restriction.
*
* @param current The current not restriction.
* @param value The new not restriction.
*
* @returns The combined not restriction.
*/
/* @__NO_SIDE_EFFECTS__ */
function getNotRestriction(current, value) {
	return current !== void 0 ? { anyOf: [current, value] } : value;
}
/**
* Intersects allowed values with an existing enum restriction.
*
* @param jsonSchema The JSON Schema object.
* @param values The allowed values.
*/
function intersectEnum(jsonSchema, values) {
	let enumValues = jsonSchema.enum ?? values;
	if (jsonSchema.enum) {
		const valueSet = new Set(values);
		enumValues = enumValues.filter((value) => valueSet.has(value));
	}
	if (enumValues.length) jsonSchema.enum = [...new Set(enumValues)];
	else {
		delete jsonSchema.enum;
		jsonSchema.not = /* @__PURE__ */ getNotRestriction(jsonSchema.not, {});
	}
}
/**
* Converts any supported Valibot action to the JSON Schema format.
*
* @param jsonSchema The JSON Schema object.
* @param valibotAction The Valibot action object.
* @param config The conversion configuration.
*
* @returns The converted JSON Schema.
*/
function convertAction(jsonSchema, valibotAction, config) {
	if (config?.ignoreActions?.includes(valibotAction.type)) return jsonSchema;
	let errors;
	switch (valibotAction.type) {
		case "base64":
			jsonSchema.contentEncoding = "base64";
			break;
		case "bic":
		case "cuid2":
		case "decimal":
		case "digits":
		case "domain":
		case "emoji":
		case "hash":
		case "hexadecimal":
		case "hex_color":
		case "isrc":
		case "iso_time_second":
		case "iso_week":
		case "ksuid":
		case "mac":
		case "mac48":
		case "mac64":
		case "nanoid":
		case "octal":
		case "slug":
		case "ulid":
			if (jsonSchema.pattern) errors = addError(errors, `The "${valibotAction.type}" action is not supported in combination with another regex action.`);
			else jsonSchema.pattern = valibotAction.requirement.source;
			break;
		case "description":
			jsonSchema.description = valibotAction.description;
			break;
		case "email":
		case "rfc_email":
			jsonSchema.format = "email";
			break;
		case "ends_with":
			if (jsonSchema.pattern) errors = addError(errors, `The "${valibotAction.type}" action is not supported in combination with another regex action.`);
			else jsonSchema.pattern = `${escapeRegExp(valibotAction.requirement)}$`;
			break;
		case "empty":
			if (jsonSchema.type === "array") jsonSchema.maxItems = 0;
			else {
				if (jsonSchema.type !== "string") errors = addError(errors, `The "${valibotAction.type}" action is not supported on type "${jsonSchema.type}".`);
				jsonSchema.maxLength = 0;
			}
			break;
		case "entries":
			if (!Number.isInteger(valibotAction.requirement) || valibotAction.requirement < 0) {
				errors = addError(errors, "The requirement of the \"entries\" action must be a non-negative integer.");
				break;
			}
			jsonSchema.minProperties = getLowerBound(jsonSchema.minProperties, valibotAction.requirement);
			jsonSchema.maxProperties = getUpperBound(jsonSchema.maxProperties, valibotAction.requirement);
			break;
		case "examples":
			if (Array.isArray(jsonSchema.examples)) jsonSchema.examples = [...jsonSchema.examples, ...valibotAction.examples];
			else jsonSchema.examples = valibotAction.examples;
			break;
		case "gt_value":
			if (jsonSchema.type !== "number" && jsonSchema.type !== "integer") {
				errors = addError(errors, `The "gt_value" action is not supported on type "${jsonSchema.type}".`);
				break;
			}
			if (!Number.isFinite(valibotAction.requirement)) {
				errors = addError(errors, "The requirement of the \"gt_value\" action is not JSON compatible.");
				break;
			}
			if (config?.target === "openapi-3.0") {
				errors = addError(errors, "The \"gt_value\" action is not supported for OpenAPI 3.0.");
				break;
			}
			jsonSchema.exclusiveMinimum = getLowerBound(jsonSchema.exclusiveMinimum, valibotAction.requirement);
			break;
		case "includes":
			if (jsonSchema.pattern) errors = addError(errors, `The "${valibotAction.type}" action is not supported in combination with another regex action.`);
			else jsonSchema.pattern = escapeRegExp(valibotAction.requirement);
			break;
		case "integer":
			jsonSchema.type = "integer";
			break;
		case "ipv4":
			jsonSchema.format = "ipv4";
			break;
		case "ipv6":
			jsonSchema.format = "ipv6";
			break;
		case "iso_date":
			jsonSchema.format = "date";
			break;
		case "iso_date_time":
		case "iso_timestamp":
			jsonSchema.format = "date-time";
			break;
		case "iso_time":
			jsonSchema.format = "time";
			break;
		case "jws_compact":
			if (jsonSchema.pattern) errors = addError(errors, `The "${valibotAction.type}" action is not supported in combination with another regex action.`);
			else jsonSchema.pattern = valibotAction.requirement.source;
			break;
		case "length":
			if (!Number.isInteger(valibotAction.requirement) || valibotAction.requirement < 0) {
				errors = addError(errors, "The requirement of the \"length\" action must be a non-negative integer.");
				break;
			}
			if (jsonSchema.type === "array") {
				jsonSchema.minItems = getLowerBound(jsonSchema.minItems, valibotAction.requirement);
				jsonSchema.maxItems = getUpperBound(jsonSchema.maxItems, valibotAction.requirement);
			} else {
				if (jsonSchema.type !== "string") errors = addError(errors, `The "${valibotAction.type}" action is not supported on type "${jsonSchema.type}".`);
				jsonSchema.minLength = getLowerBound(jsonSchema.minLength, valibotAction.requirement);
				jsonSchema.maxLength = getUpperBound(jsonSchema.maxLength, valibotAction.requirement);
			}
			break;
		case "lt_value":
			if (jsonSchema.type !== "number" && jsonSchema.type !== "integer") {
				errors = addError(errors, `The "lt_value" action is not supported on type "${jsonSchema.type}".`);
				break;
			}
			if (!Number.isFinite(valibotAction.requirement)) {
				errors = addError(errors, "The requirement of the \"lt_value\" action is not JSON compatible.");
				break;
			}
			if (config?.target === "openapi-3.0") {
				errors = addError(errors, "The \"lt_value\" action is not supported for OpenAPI 3.0.");
				break;
			}
			jsonSchema.exclusiveMaximum = getUpperBound(jsonSchema.exclusiveMaximum, valibotAction.requirement);
			break;
		case "max_entries":
			if (!Number.isInteger(valibotAction.requirement) || valibotAction.requirement < 0) {
				errors = addError(errors, "The requirement of the \"max_entries\" action must be a non-negative integer.");
				break;
			}
			jsonSchema.maxProperties = getUpperBound(jsonSchema.maxProperties, valibotAction.requirement);
			break;
		case "max_length":
			if (!Number.isInteger(valibotAction.requirement) || valibotAction.requirement < 0) {
				errors = addError(errors, "The requirement of the \"max_length\" action must be a non-negative integer.");
				break;
			}
			if (jsonSchema.type === "array") jsonSchema.maxItems = getUpperBound(jsonSchema.maxItems, valibotAction.requirement);
			else {
				if (jsonSchema.type !== "string") errors = addError(errors, `The "${valibotAction.type}" action is not supported on type "${jsonSchema.type}".`);
				jsonSchema.maxLength = getUpperBound(jsonSchema.maxLength, valibotAction.requirement);
			}
			break;
		case "max_value":
			if (jsonSchema.type !== "number" && jsonSchema.type !== "integer") {
				errors = addError(errors, `The "max_value" action is not supported on type "${jsonSchema.type}".`);
				break;
			}
			if (!Number.isFinite(valibotAction.requirement)) {
				errors = addError(errors, "The requirement of the \"max_value\" action is not JSON compatible.");
				break;
			}
			jsonSchema.maximum = getUpperBound(jsonSchema.maximum, valibotAction.requirement);
			break;
		case "metadata":
			if (typeof valibotAction.metadata.title === "string") jsonSchema.title = valibotAction.metadata.title;
			if (typeof valibotAction.metadata.description === "string") jsonSchema.description = valibotAction.metadata.description;
			if (Array.isArray(valibotAction.metadata.examples)) if (Array.isArray(jsonSchema.examples)) jsonSchema.examples = [...jsonSchema.examples, ...valibotAction.metadata.examples];
			else jsonSchema.examples = valibotAction.metadata.examples;
			for (const key of Object.keys(valibotAction.metadata)) if (key !== "title" && key !== "description" && key !== "examples" && key !== "__proto__") jsonSchema[key] = valibotAction.metadata[key];
			break;
		case "min_entries":
			if (!Number.isInteger(valibotAction.requirement) || valibotAction.requirement < 0) {
				errors = addError(errors, "The requirement of the \"min_entries\" action must be a non-negative integer.");
				break;
			}
			jsonSchema.minProperties = getLowerBound(jsonSchema.minProperties, valibotAction.requirement);
			break;
		case "min_length":
			if (!Number.isInteger(valibotAction.requirement) || valibotAction.requirement < 0) {
				errors = addError(errors, "The requirement of the \"min_length\" action must be a non-negative integer.");
				break;
			}
			if (jsonSchema.type === "array") jsonSchema.minItems = getLowerBound(jsonSchema.minItems, valibotAction.requirement);
			else {
				if (jsonSchema.type !== "string") errors = addError(errors, `The "${valibotAction.type}" action is not supported on type "${jsonSchema.type}".`);
				jsonSchema.minLength = getLowerBound(jsonSchema.minLength, valibotAction.requirement);
			}
			break;
		case "min_value":
			if (jsonSchema.type !== "number" && jsonSchema.type !== "integer") {
				errors = addError(errors, `The "min_value" action is not supported on type "${jsonSchema.type}".`);
				break;
			}
			if (!Number.isFinite(valibotAction.requirement)) {
				errors = addError(errors, "The requirement of the \"min_value\" action is not JSON compatible.");
				break;
			}
			jsonSchema.minimum = getLowerBound(jsonSchema.minimum, valibotAction.requirement);
			break;
		case "multiple_of":
			jsonSchema.multipleOf = valibotAction.requirement;
			break;
		case "non_empty":
			if (jsonSchema.type === "array") jsonSchema.minItems = getLowerBound(jsonSchema.minItems, 1);
			else {
				if (jsonSchema.type !== "string") errors = addError(errors, `The "${valibotAction.type}" action is not supported on type "${jsonSchema.type}".`);
				jsonSchema.minLength = getLowerBound(jsonSchema.minLength, 1);
			}
			break;
		case "not_value":
			if (!isJsonConstValue(valibotAction.requirement)) {
				errors = addError(errors, "The requirement of the \"not_value\" action is not JSON compatible.");
				break;
			}
			jsonSchema.not = /* @__PURE__ */ getNotRestriction(jsonSchema.not, config?.target === "openapi-3.0" ? { enum: [valibotAction.requirement] } : { const: valibotAction.requirement });
			break;
		case "not_values":
			if (!isJsonEnumValues(valibotAction.requirement)) {
				errors = addError(errors, "A requirement of the \"not_values\" action is not JSON compatible.");
				break;
			}
			if (valibotAction.requirement.length) jsonSchema.not = /* @__PURE__ */ getNotRestriction(jsonSchema.not, { enum: [...new Set(valibotAction.requirement)] });
			break;
		case "regex":
			if (valibotAction.requirement.flags) errors = addError(errors, "RegExp flags are not supported by JSON Schema.");
			if (jsonSchema.pattern) errors = addError(errors, `The "${valibotAction.type}" action is not supported in combination with another regex action.`);
			else jsonSchema.pattern = valibotAction.requirement.source;
			break;
		case "safe_integer":
			jsonSchema.type = "integer";
			jsonSchema.minimum = getLowerBound(jsonSchema.minimum, Number.MIN_SAFE_INTEGER);
			jsonSchema.maximum = getUpperBound(jsonSchema.maximum, Number.MAX_SAFE_INTEGER);
			break;
		case "starts_with":
			if (jsonSchema.pattern) errors = addError(errors, `The "${valibotAction.type}" action is not supported in combination with another regex action.`);
			else jsonSchema.pattern = `^${escapeRegExp(valibotAction.requirement)}`;
			break;
		case "title":
			jsonSchema.title = valibotAction.title;
			break;
		case "url":
			jsonSchema.format = "uri";
			break;
		case "uuid":
			jsonSchema.format = "uuid";
			break;
		case "value":
			if (!isJsonConstValue(valibotAction.requirement)) {
				errors = addError(errors, "The requirement of the \"value\" action is not JSON compatible.");
				break;
			}
			if (config?.target === "openapi-3.0") intersectEnum(jsonSchema, [valibotAction.requirement]);
			else if ("const" in jsonSchema && jsonSchema.const !== valibotAction.requirement) errors = addError(errors, `The "${valibotAction.type}" action is not supported in combination with a different "const" restriction.`);
			else jsonSchema.const = valibotAction.requirement;
			break;
		case "values":
			if (!isJsonEnumValues(valibotAction.requirement)) {
				errors = addError(errors, "A requirement of the \"values\" action is not JSON compatible.");
				break;
			}
			intersectEnum(jsonSchema, valibotAction.requirement);
			break;
		default: errors = addError(errors, `The "${valibotAction.type}" action cannot be converted to JSON Schema.`);
	}
	if (config?.overrideAction) {
		const actionOverride = config.overrideAction({
			valibotAction,
			jsonSchema,
			errors
		});
		if (actionOverride) return { ...actionOverride };
	}
	if (errors) for (const message of errors) handleError(message, config);
	return jsonSchema;
}
/**
* Flattens a Valibot pipe by recursively expanding nested pipes.
*
* @param pipe The pipeline to flatten.
*
* @returns A flat pipeline.
*/
function flattenPipe(pipe) {
	return pipe.flatMap((item) => "pipe" in item ? flattenPipe(item.pipe) : item);
}
/**
* Returns the JSON Pointer reference for a definition key.
*
* @param referenceId The unescaped definition key.
*
* @returns The encoded JSON Pointer fragment.
*/
function getDefinitionRef(referenceId) {
	return `#/$defs/${referenceId.replaceAll("~", "~0").replaceAll("/", "~1")}`;
}
/**
* Converts any supported Valibot schema to the JSON Schema format.
*
* @param jsonSchema The JSON Schema object.
* @param valibotSchema The Valibot schema object.
* @param config The conversion configuration.
* @param context The conversion context.
* @param skipRef Whether to skip using a reference.
*
* @returns The converted JSON Schema.
*/
function convertSchema(jsonSchema, valibotSchema, config, context, skipRef = false) {
	if (!skipRef) {
		const referenceId = context.referenceMap.get(valibotSchema);
		if (referenceId) {
			jsonSchema.$ref = getDefinitionRef(referenceId);
			if (config?.overrideRef) {
				const refOverride = config.overrideRef({
					...context,
					referenceId,
					valibotSchema,
					jsonSchema
				});
				if (refOverride) jsonSchema.$ref = refOverride;
			}
			return jsonSchema;
		}
	}
	if ("pipe" in valibotSchema) {
		const flatPipe = flattenPipe(valibotSchema.pipe);
		let startIndex = 0;
		let stopIndex = flatPipe.length - 1;
		if (config?.typeMode === "input") {
			const inputStopIndex = flatPipe.slice(1).findIndex((item) => item.kind === "schema" || item.kind === "transformation" && (item.type === "find_item" || item.type === "map_items" || item.type === "parse_boolean" || item.type === "parse_json" || item.type === "raw_transform" || item.type === "reduce_items" || item.type === "stringify_json" || item.type === "to_bigint" || item.type === "to_boolean" || item.type === "to_date" || item.type === "to_number" || item.type === "to_string" || item.type === "transform"));
			if (inputStopIndex !== -1) stopIndex = inputStopIndex;
		} else if (config?.typeMode === "output") {
			const outputStartIndex = flatPipe.findLastIndex((item) => item.kind === "schema");
			if (outputStartIndex !== -1) startIndex = outputStartIndex;
		}
		for (let index = startIndex; index <= stopIndex; index++) {
			const valibotPipeItem = flatPipe[index];
			if (valibotPipeItem.kind === "schema") {
				if (index > startIndex) handleError("Set the \"typeMode\" config to \"input\" or \"output\" to convert pipelines with multiple schemas.", config);
				jsonSchema = convertSchema(jsonSchema, valibotPipeItem, config, context, true);
			} else jsonSchema = convertAction(jsonSchema, valibotPipeItem, config);
		}
		return jsonSchema;
	}
	let errors;
	switch (valibotSchema.type) {
		case "boolean":
			jsonSchema.type = "boolean";
			break;
		case "null":
			if (config?.target === "openapi-3.0") jsonSchema.enum = [null];
			else jsonSchema.type = "null";
			break;
		case "number":
			jsonSchema.type = "number";
			break;
		case "string":
			jsonSchema.type = "string";
			break;
		case "array":
			jsonSchema.type = "array";
			jsonSchema.items = convertSchema({}, valibotSchema.item, config, context);
			break;
		case "tuple":
		case "tuple_with_rest":
		case "loose_tuple":
		case "strict_tuple":
			jsonSchema.type = "array";
			if (config?.target === "openapi-3.0") {
				jsonSchema.items = { anyOf: [] };
				jsonSchema.minItems = valibotSchema.items.length;
				for (const item of valibotSchema.items) jsonSchema.items.anyOf.push(convertSchema({}, item, config, context));
				if (valibotSchema.type === "tuple_with_rest") jsonSchema.items.anyOf.push(convertSchema({}, valibotSchema.rest, config, context));
				else if (valibotSchema.type === "strict_tuple" || valibotSchema.type === "tuple") jsonSchema.maxItems = valibotSchema.items.length;
			} else if (config?.target === "draft-2020-12") {
				jsonSchema.prefixItems = [];
				jsonSchema.minItems = valibotSchema.items.length;
				for (const item of valibotSchema.items) jsonSchema.prefixItems.push(convertSchema({}, item, config, context));
				if (valibotSchema.type === "tuple_with_rest") jsonSchema.items = convertSchema({}, valibotSchema.rest, config, context);
				else if (valibotSchema.type === "strict_tuple") jsonSchema.items = false;
			} else {
				jsonSchema.items = [];
				jsonSchema.minItems = valibotSchema.items.length;
				for (const item of valibotSchema.items) jsonSchema.items.push(convertSchema({}, item, config, context));
				if (valibotSchema.type === "tuple_with_rest") jsonSchema.additionalItems = convertSchema({}, valibotSchema.rest, config, context);
				else if (valibotSchema.type === "strict_tuple") jsonSchema.additionalItems = false;
			}
			break;
		case "object":
		case "object_with_rest":
		case "loose_object":
		case "strict_object":
			jsonSchema.type = "object";
			jsonSchema.properties = {};
			jsonSchema.required = [];
			for (const key in valibotSchema.entries) {
				const entry = valibotSchema.entries[key];
				jsonSchema.properties[key] = convertSchema({}, entry, config, context);
				if (entry.type !== "exact_optional" && entry.type !== "nullish" && entry.type !== "optional") jsonSchema.required.push(key);
			}
			if (valibotSchema.type === "object_with_rest") jsonSchema.additionalProperties = convertSchema({}, valibotSchema.rest, config, context);
			else if (valibotSchema.type === "strict_object") jsonSchema.additionalProperties = false;
			break;
		case "record":
			if (config?.target === "openapi-3.0" && "pipe" in valibotSchema.key) errors = addError(errors, "The \"record\" schema with a schema for the key that contains a \"pipe\" cannot be converted to JSON Schema.");
			if (valibotSchema.key.type !== "string") errors = addError(errors, `The "record" schema with the "${valibotSchema.key.type}" schema for the key cannot be converted to JSON Schema.`);
			jsonSchema.type = "object";
			if (config?.target !== "openapi-3.0") jsonSchema.propertyNames = convertSchema({}, valibotSchema.key, config, context);
			jsonSchema.additionalProperties = convertSchema({}, valibotSchema.value, config, context);
			break;
		case "any":
		case "unknown": break;
		case "never":
			jsonSchema.not = {};
			break;
		case "nullable":
		case "nullish":
			if (config?.target === "openapi-3.0") {
				const innerSchema = convertSchema({}, valibotSchema.wrapped, config, context);
				Object.assign(jsonSchema, innerSchema);
				jsonSchema.nullable = true;
			} else jsonSchema.anyOf = [convertSchema({}, valibotSchema.wrapped, config, context), { type: "null" }];
			if (valibotSchema.default !== void 0) jsonSchema.default = typeof valibotSchema.default === "function" ? valibotSchema.default() : valibotSchema.default;
			break;
		case "exact_optional":
		case "optional":
		case "undefinedable":
			jsonSchema = convertSchema(jsonSchema, valibotSchema.wrapped, config, context);
			if (valibotSchema.default !== void 0) jsonSchema.default = typeof valibotSchema.default === "function" ? valibotSchema.default() : valibotSchema.default;
			break;
		case "literal":
			if (!isJsonConstValue(valibotSchema.literal)) {
				errors = addError(errors, "The value of the \"literal\" schema is not JSON compatible.");
				break;
			}
			if (config?.target === "openapi-3.0") jsonSchema.enum = [valibotSchema.literal];
			else jsonSchema.const = valibotSchema.literal;
			break;
		case "enum":
		case "picklist": {
			const options = valibotSchema.options;
			if (!options.every((option) => typeof option === "string" || typeof option === "number" && Number.isFinite(option))) {
				errors = addError(errors, `An option of the "${valibotSchema.type}" schema is not JSON compatible.`);
				break;
			}
			jsonSchema.enum = options;
			if (options.every((option) => typeof option === "string")) jsonSchema.type = "string";
			else if (options.every((option) => typeof option === "number")) jsonSchema.type = "number";
			else if (config?.target !== "openapi-3.0") jsonSchema.type = ["string", "number"];
			break;
		}
		case "union":
			jsonSchema.anyOf = valibotSchema.options.map((option) => convertSchema({}, option, config, context));
			break;
		case "variant":
			jsonSchema.oneOf = valibotSchema.options.map((option) => convertSchema({}, option, config, context));
			break;
		case "intersect":
			jsonSchema.allOf = valibotSchema.options.map((option) => convertSchema({}, option, config, context));
			break;
		case "lazy": {
			let wrappedValibotSchema = context.getterMap.get(valibotSchema.getter);
			if (!wrappedValibotSchema) {
				wrappedValibotSchema = valibotSchema.getter(void 0);
				context.getterMap.set(valibotSchema.getter, wrappedValibotSchema);
			}
			let referenceId = context.referenceMap.get(wrappedValibotSchema);
			if (!referenceId) {
				referenceId = context.referenceMap.createId(context.definitions);
				context.referenceMap.set(wrappedValibotSchema, referenceId);
				context.definitions[referenceId] = convertSchema({}, wrappedValibotSchema, config, context, true);
			}
			jsonSchema.$ref = getDefinitionRef(referenceId);
			if (config?.overrideRef) {
				const refOverride = config.overrideRef({
					...context,
					referenceId,
					valibotSchema: wrappedValibotSchema,
					jsonSchema
				});
				if (refOverride) jsonSchema.$ref = refOverride;
			}
			break;
		}
		default: errors = addError(errors, `The "${valibotSchema.type}" schema cannot be converted to JSON Schema.`);
	}
	if (config?.overrideSchema) {
		const schemaOverride = config.overrideSchema({
			...context,
			referenceId: context.referenceMap.get(valibotSchema),
			valibotSchema,
			jsonSchema,
			errors
		});
		if (schemaOverride) return { ...schemaOverride };
	}
	if (errors) for (const message of errors) handleError(message, config);
	return jsonSchema;
}
/**
* Converts a Valibot schema to the JSON Schema format.
*
* @param schema The Valibot schema object.
* @param config The JSON Schema configuration.
*
* @returns The converted JSON Schema.
*/
function toJsonSchema(schema, config) {
	const context = {
		definitions: {},
		referenceMap: new ReferenceMap(),
		getterMap: /* @__PURE__ */ new Map()
	};
	const definitions = config?.definitions ?? void 0;
	if (definitions) {
		for (const key in definitions) context.referenceMap.set(definitions[key], key);
		for (const key in definitions) context.definitions[key] = convertSchema({}, definitions[key], config, context, true);
	}
	const jsonSchema = convertSchema({}, schema, config, context);
	const target = config?.target ?? "draft-07";
	if (target === "draft-2020-12") jsonSchema.$schema = "https://json-schema.org/draft/2020-12/schema";
	else if (target === "draft-07") jsonSchema.$schema = "http://json-schema.org/draft-07/schema#";
	if (context.referenceMap.size) jsonSchema.$defs = context.definitions;
	return jsonSchema;
}
const SUPPORTED_TARGETS = [
	"draft-07",
	"draft-2020-12",
	"openapi-3.0"
];
/**
* Converts a Valibot schema to the Standard JSON Schema format.
*
* @param schema The Valibot schema object.
*
* @returns The Standard JSON Schema.
*/
function toStandardJsonSchema(schema) {
	return { "~standard": {
		...schema["~standard"],
		jsonSchema: {
			input(options) {
				if (SUPPORTED_TARGETS.includes(options.target)) return toJsonSchema(schema, {
					typeMode: "input",
					target: options.target,
					...options.libraryOptions
				});
				throw new Error(`Unsupported target: ${options.target}`);
			},
			output(options) {
				if (SUPPORTED_TARGETS.includes(options.target)) return toJsonSchema(schema, {
					typeMode: "output",
					target: options.target,
					...options.libraryOptions
				});
				throw new Error(`Unsupported target: ${options.target}`);
			}
		}
	} };
}
const DEFAULT_CONFIG = {
	lang: void 0,
	message: void 0,
	abortEarly: void 0,
	abortPipeEarly: void 0
};
/**
* Returns the global configuration.
*
* @param config The config to merge.
*
* @returns The configuration.
*/
/* @__NO_SIDE_EFFECTS__ */
function getGlobalConfig(config$1) {
	if (!config$1 && true) return DEFAULT_CONFIG;
	return {
		lang: config$1?.lang ?? void 0,
		message: config$1?.message,
		abortEarly: config$1?.abortEarly ?? void 0,
		abortPipeEarly: config$1?.abortPipeEarly ?? void 0
	};
}
/**
* Stringifies an unknown input to a literal or type string.
*
* @param input The unknown input.
*
* @returns A literal or type string.
*
* @internal
*/
/* @__NO_SIDE_EFFECTS__ */
function _stringify(input) {
	const type = typeof input;
	if (type === "string") return `"${input}"`;
	if (type === "number" || type === "bigint" || type === "boolean") return `${input}`;
	if (type === "object" || type === "function") return (input && Object.getPrototypeOf(input)?.constructor?.name) ?? "null";
	return type;
}
/**
* Adds an issue to the dataset.
*
* @param context The issue context.
* @param label The issue label.
* @param dataset The input dataset.
* @param config The configuration.
* @param other The optional props.
*
* @internal
*/
function _addIssue(context, label, dataset, config$1, other) {
	const input = other && "input" in other ? other.input : dataset.value;
	const expected = other?.expected ?? context.expects ?? null;
	const received = other?.received ?? /* @__PURE__ */ _stringify(input);
	const issue = {
		kind: context.kind,
		type: context.type,
		input,
		expected,
		received,
		message: `Invalid ${label}: ${expected ? `Expected ${expected} but r` : "R"}eceived ${received}`,
		requirement: context.requirement,
		path: other?.path,
		issues: other?.issues,
		lang: config$1.lang,
		abortEarly: config$1.abortEarly,
		abortPipeEarly: config$1.abortPipeEarly
	};
	const isSchema = context.kind === "schema";
	const message$1 = other?.message ?? context.message ?? (context.reference, issue.lang, void 0) ?? (isSchema ? (issue.lang, void 0) : null) ?? config$1.message ?? (issue.lang, void 0);
	if (message$1 !== void 0) issue.message = typeof message$1 === "function" ? message$1(issue) : message$1;
	if (isSchema) dataset.typed = false;
	if (dataset.issues) dataset.issues.push(issue);
	else dataset.issues = [issue];
}
/**
* Eagerly creates and attaches the Standard Schema properties of a schema.
*
* Hint: The contextual `this` type includes the standard properties that are
* attached before the schema is returned.
*
* @param schema The schema to attach standard properties to.
*
* @returns The schema with standard properties attached.
*
* @internal
*/
function _standardSchema(schema) {
	schema["~standard"] = {
		version: 1,
		vendor: "valibot",
		validate: (value$1) => schema["~run"]({ value: value$1 }, /* @__PURE__ */ getGlobalConfig())
	};
	return schema;
}
/**
* Creates a description metadata action.
*
* @param description_ The description text.
*
* @returns A description action.
*/
/* @__NO_SIDE_EFFECTS__ */
function description(description_) {
	return {
		kind: "metadata",
		type: "description",
		reference: description,
		description: description_
	};
}
/* @__NO_SIDE_EFFECTS__ */
function integer(message$1) {
	return {
		kind: "validation",
		type: "integer",
		reference: integer,
		async: false,
		expects: null,
		requirement: Number.isInteger,
		message: message$1,
		"~run"(dataset, config$1) {
			if (dataset.typed && !this.requirement(dataset.value)) _addIssue(this, "integer", dataset, config$1);
			return dataset;
		}
	};
}
/* @__NO_SIDE_EFFECTS__ */
function maxLength(requirement, message$1) {
	return {
		kind: "validation",
		type: "max_length",
		reference: maxLength,
		async: false,
		expects: `<=${requirement}`,
		requirement,
		message: message$1,
		"~run"(dataset, config$1) {
			if (dataset.typed && dataset.value.length > this.requirement) _addIssue(this, "length", dataset, config$1, { received: `${dataset.value.length}` });
			return dataset;
		}
	};
}
/* @__NO_SIDE_EFFECTS__ */
function minValue(requirement, message$1) {
	return {
		kind: "validation",
		type: "min_value",
		reference: minValue,
		async: false,
		expects: `>=${requirement instanceof Date ? requirement.toJSON() : /* @__PURE__ */ _stringify(requirement)}`,
		requirement,
		message: message$1,
		"~run"(dataset, config$1) {
			if (dataset.typed && !(dataset.value >= this.requirement)) _addIssue(this, "value", dataset, config$1, { received: dataset.value instanceof Date ? dataset.value.toJSON() : /* @__PURE__ */ _stringify(dataset.value) });
			return dataset;
		}
	};
}
/**
* Returns the fallback value of the schema.
*
* @param schema The schema to get it from.
* @param dataset The output dataset if available.
* @param config The config if available.
*
* @returns The fallback value.
*/
/* @__NO_SIDE_EFFECTS__ */
function getFallback(schema, dataset, config$1) {
	return typeof schema.fallback === "function" ? schema.fallback(dataset, config$1) : schema.fallback;
}
/**
* Returns the default value of the schema.
*
* @param schema The schema to get it from.
* @param dataset The input dataset if available.
* @param config The config if available.
*
* @returns The default value.
*/
/* @__NO_SIDE_EFFECTS__ */
function getDefault(schema, dataset, config$1) {
	return typeof schema.default === "function" ? schema.default(dataset, config$1) : schema.default;
}
/* @__NO_SIDE_EFFECTS__ */
function nullable(wrapped, default_) {
	return _standardSchema({
		kind: "schema",
		type: "nullable",
		reference: nullable,
		expects: `(${wrapped.expects} | null)`,
		async: false,
		wrapped,
		default: default_,
		"~run"(dataset, config$1) {
			if (dataset.value === null) {
				if (this.default !== void 0) dataset.value = /* @__PURE__ */ getDefault(this, dataset, config$1);
				if (dataset.value === null) {
					dataset.typed = true;
					return dataset;
				}
			}
			return this.wrapped["~run"](dataset, config$1);
		}
	});
}
/* @__NO_SIDE_EFFECTS__ */
function number(message$1) {
	return _standardSchema({
		kind: "schema",
		type: "number",
		reference: number,
		expects: "number",
		async: false,
		message: message$1,
		"~run"(dataset, config$1) {
			if (typeof dataset.value === "number" && !isNaN(dataset.value)) dataset.typed = true;
			else _addIssue(this, "type", dataset, config$1);
			return dataset;
		}
	});
}
/* @__NO_SIDE_EFFECTS__ */
function object(entries$1, message$1) {
	return _standardSchema({
		kind: "schema",
		type: "object",
		reference: object,
		expects: "Object",
		async: false,
		entries: entries$1,
		message: message$1,
		"~run"(dataset, config$1) {
			const input = dataset.value;
			if (input && typeof input === "object") {
				dataset.typed = true;
				dataset.value = {};
				for (const key in this.entries) {
					const valueSchema = this.entries[key];
					const isKeyPresent = key in input;
					if (isKeyPresent || (valueSchema.type === "exact_optional" || valueSchema.type === "optional" || valueSchema.type === "nullish") && valueSchema.default !== void 0) {
						const value$1 = isKeyPresent ? input[key] : /* @__PURE__ */ getDefault(valueSchema);
						const valueDataset = valueSchema["~run"]({ value: value$1 }, config$1);
						if (valueDataset.issues) {
							const pathItem = {
								type: "object",
								origin: "value",
								input,
								key,
								value: value$1
							};
							for (const issue of valueDataset.issues) {
								if (issue.path) issue.path.unshift(pathItem);
								else issue.path = [pathItem];
								dataset.issues?.push(issue);
							}
							if (!dataset.issues) dataset.issues = valueDataset.issues;
							if (config$1.abortEarly) {
								dataset.typed = false;
								break;
							}
						}
						if (!valueDataset.typed) dataset.typed = false;
						dataset.value[key] = valueDataset.value;
					} else if (valueSchema.fallback !== void 0) dataset.value[key] = /* @__PURE__ */ getFallback(valueSchema);
					else if (valueSchema.type !== "exact_optional" && valueSchema.type !== "optional" && valueSchema.type !== "nullish") {
						_addIssue(this, "key", dataset, config$1, {
							input: void 0,
							expected: `"${key}"`,
							path: [{
								type: "object",
								origin: "key",
								input,
								key,
								value: input[key]
							}]
						});
						if (config$1.abortEarly) break;
					}
				}
			} else _addIssue(this, "type", dataset, config$1);
			return dataset;
		}
	});
}
/* @__NO_SIDE_EFFECTS__ */
function optional(wrapped, default_) {
	return _standardSchema({
		kind: "schema",
		type: "optional",
		reference: optional,
		expects: `(${wrapped.expects} | undefined)`,
		async: false,
		wrapped,
		default: default_,
		"~run"(dataset, config$1) {
			if (dataset.value === void 0) {
				if (this.default !== void 0) dataset.value = /* @__PURE__ */ getDefault(this, dataset, config$1);
				if (dataset.value === void 0) {
					dataset.typed = true;
					return dataset;
				}
			}
			return this.wrapped["~run"](dataset, config$1);
		}
	});
}
/* @__NO_SIDE_EFFECTS__ */
function strictObject(entries$1, message$1) {
	return _standardSchema({
		kind: "schema",
		type: "strict_object",
		reference: strictObject,
		expects: "Object",
		async: false,
		entries: entries$1,
		message: message$1,
		"~run"(dataset, config$1) {
			const input = dataset.value;
			if (input && typeof input === "object") {
				dataset.typed = true;
				dataset.value = {};
				for (const key in this.entries) {
					const valueSchema = this.entries[key];
					const isKeyPresent = key in input;
					if (isKeyPresent || (valueSchema.type === "exact_optional" || valueSchema.type === "optional" || valueSchema.type === "nullish") && valueSchema.default !== void 0) {
						const value$1 = isKeyPresent ? input[key] : /* @__PURE__ */ getDefault(valueSchema);
						const valueDataset = valueSchema["~run"]({ value: value$1 }, config$1);
						if (valueDataset.issues) {
							const pathItem = {
								type: "object",
								origin: "value",
								input,
								key,
								value: value$1
							};
							for (const issue of valueDataset.issues) {
								if (issue.path) issue.path.unshift(pathItem);
								else issue.path = [pathItem];
								dataset.issues?.push(issue);
							}
							if (!dataset.issues) dataset.issues = valueDataset.issues;
							if (config$1.abortEarly) {
								dataset.typed = false;
								break;
							}
						}
						if (!valueDataset.typed) dataset.typed = false;
						dataset.value[key] = valueDataset.value;
					} else if (valueSchema.fallback !== void 0) dataset.value[key] = /* @__PURE__ */ getFallback(valueSchema);
					else if (valueSchema.type !== "exact_optional" && valueSchema.type !== "optional" && valueSchema.type !== "nullish") {
						_addIssue(this, "key", dataset, config$1, {
							input: void 0,
							expected: `"${key}"`,
							path: [{
								type: "object",
								origin: "key",
								input,
								key,
								value: input[key]
							}]
						});
						if (config$1.abortEarly) break;
					}
				}
				if (!dataset.issues || !config$1.abortEarly) {
					for (const key in input) if (!Object.prototype.hasOwnProperty.call(this.entries, key)) {
						_addIssue(this, "key", dataset, config$1, {
							input: key,
							expected: "never",
							path: [{
								type: "object",
								origin: "key",
								input,
								key,
								value: input[key]
							}]
						});
						break;
					}
				}
			} else _addIssue(this, "type", dataset, config$1);
			return dataset;
		}
	});
}
/* @__NO_SIDE_EFFECTS__ */
function string(message$1) {
	return _standardSchema({
		kind: "schema",
		type: "string",
		reference: string,
		expects: "string",
		async: false,
		message: message$1,
		"~run"(dataset, config$1) {
			if (typeof dataset.value === "string") dataset.typed = true;
			else _addIssue(this, "type", dataset, config$1);
			return dataset;
		}
	});
}
/* @__NO_SIDE_EFFECTS__ */
function pipe(...pipe$1) {
	return _standardSchema({
		...pipe$1[0],
		pipe: pipe$1,
		"~run"(dataset, config$1) {
			for (const item of pipe$1) if (item.kind !== "metadata") {
				if (dataset.issues && (item.kind === "schema" || item.kind === "transformation")) {
					dataset.typed = false;
					break;
				}
				if (!dataset.issues || !config$1.abortEarly && !config$1.abortPipeEarly) dataset = item["~run"](dataset, config$1);
			}
			return dataset;
		}
	});
}
// tests/standard-schema/fragment/api.ts
const ID = "org.example.standard-schema";
const { command, adapter } = declare(ID, { toJsonSchema: toStandardJsonSchema });
/** Saves a name and a count: Valibot checks both, and the count's ceiling is a declared error. */
const Save = command("save", {
	title: "Save",
	input: /* @__PURE__ */ strictObject({
		name: /* @__PURE__ */ pipe(/* @__PURE__ */ string(), /* @__PURE__ */ maxLength(10, "Ten characters at most")),
		count: /* @__PURE__ */ pipe(/* @__PURE__ */ number(), /* @__PURE__ */ integer())
	}),
	output: /* @__PURE__ */ object({ saved: /* @__PURE__ */ number() }),
	errors: { full: /* @__PURE__ */ pipe(/* @__PURE__ */ object({ max: /* @__PURE__ */ number() }), /* @__PURE__ */ description("At most {max}")) }
});
/** What is stored. */
const Load = command("load", {
	title: "Load",
	access: "read",
	input: {},
	output: /* @__PURE__ */ object({
		name: /* @__PURE__ */ nullable(/* @__PURE__ */ string()),
		count: /* @__PURE__ */ number(),
		note: /* @__PURE__ */ string()
	})
});
/** Keeps a note: the kernel's `s.*`, as before. */
const Note = command("note", {
	title: "Note",
	input: { text: s.string({
		maxLength: 5,
		description: "The note (5 characters at most)"
	}) },
	output: s.string()
});
/** Stores a count unchecked by the command, so the server part's state check is what refuses
* it: "refused" when it did, and nothing stored. */
const Force = command("force", {
	title: "Force",
	input: { count: s.number() },
	output: s.enum(["stored", "refused"])
});
const Store = adapter("store");
// tests/standard-schema/fragment/index.ts
var fragment_default = defineFragment({
	id: ID,
	title: "Standard Schema",
	contributes: [
		adapter$1(Store, forward("save", "load", "note", "force")),
		command$1(Save, via(Store, "save"), { args: ({ name, count }) => [name, count] }),
		command$1(Load, via(Store, "load")),
		command$1(Note, via(Store, "note"), { args: ({ text }) => [text] }),
		command$1(Force, via(Store, "force"), { args: ({ count }) => [count] })
	]
});
const server = defineServer({
	save: ({ state }, name, count) => {
		if (count > 100) return failed("full", { max: 100 });
		state.put("name", name);
		state.put("count", count);
		return { saved: count };
	},
	load: ({ state }) => ({
		name: state.get("name") ?? null,
		count: state.get("count"),
		note: state.get("note")
	}),
	note: ({ state }, text) => {
		state.put("note", text);
		return text;
	},
	force: ({ state }, count) => {
		try {
			state.put("count", count);
			return "stored";
		} catch {
			return "refused";
		}
	}
}, { state: {
	name: /* @__PURE__ */ nullable(/* @__PURE__ */ pipe(/* @__PURE__ */ string(), /* @__PURE__ */ maxLength(10))),
	count: /* @__PURE__ */ optional(/* @__PURE__ */ pipe(/* @__PURE__ */ number(), /* @__PURE__ */ integer(), /* @__PURE__ */ minValue(0, "Not negative")), 0),
	note: s.string({
		maxLength: 5,
		default: ""
	})
} });
// ../core.host.workerd/dist/cloudflare.js
/** The app runtime part of an instance name of fragment `id`, or undefined when it is not one. */
function runtimeOf(name, id) {
	const instance = instanceOf(name);
	return instance?.fragmentId === id ? instance.appRuntime : void 0;
}
// ../../node_modules/.pnpm/@statewalker+db-sqlite@0.1.4/node_modules/@statewalker/db-sqlite/dist/index.mjs
function newDbCallQueue(name, closeEngine) {
	let tail = Promise.resolve();
	let closing;
	const enqueue = (fn) => {
		const result = tail.then(fn);
		tail = result.catch(() => void 0);
		return result;
	};
	return {
		run: (fn) => closing ? Promise.reject(/* @__PURE__ */ new Error(`${name}: the database is closed`)) : enqueue(fn),
		close: () => {
			closing ??= enqueue(closeEngine);
			return closing;
		}
	};
}
const MIN_SAFE = BigInt(Number.MIN_SAFE_INTEGER);
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const isPlainObject = (value) => {
	const proto = Object.getPrototypeOf(value);
	return proto === Object.prototype || proto === null;
};
/** A bigint within ±(2^53 - 1) as a number; arrays and plain objects converted in place. */
function safeInteger(value) {
	if (typeof value === "bigint") return value >= MIN_SAFE && value <= MAX_SAFE ? Number(value) : value;
	if (Array.isArray(value)) for (let i = 0; i < value.length; i++) value[i] = safeInteger(value[i]);
	else if (value !== null && typeof value === "object" && isPlainObject(value)) {
		const record = value;
		for (const key in record) record[key] = safeInteger(record[key]);
	}
	return value;
}
/**
* Integers within ±(2^53 - 1) become numbers, larger ones stay bigints (no precision loss), in
* every column and inside list, struct and map values. The rows are converted in place.
*/
function toSafeIntegers(rows) {
	for (const row of rows) {
		const record = row;
		for (const key in record) record[key] = safeInteger(record[key]);
	}
	return rows;
}
const SEMI = 0;
const WS = 1;
const OTHER = 2;
const EXPLAIN = 3;
const CREATE = 4;
const TEMP = 5;
const TRIGGER = 6;
const END = 7;
/** trans[state][token]; states 0 INVALID, 1 START, 2 NORMAL, 3 EXPLAIN, 4 CREATE, 5 TRIGGER, 6 SEMI, 7 END. */
const TRANS = [
	[
		1,
		0,
		2,
		3,
		4,
		2,
		2,
		2
	],
	[
		1,
		1,
		2,
		3,
		4,
		2,
		2,
		2
	],
	[
		1,
		2,
		2,
		2,
		2,
		2,
		2,
		2
	],
	[
		1,
		3,
		3,
		2,
		4,
		2,
		2,
		2
	],
	[
		1,
		4,
		2,
		2,
		2,
		4,
		5,
		2
	],
	[
		6,
		5,
		5,
		5,
		5,
		5,
		5,
		5
	],
	[
		6,
		6,
		5,
		5,
		5,
		5,
		5,
		7
	],
	[
		1,
		7,
		5,
		5,
		5,
		5,
		5,
		5
	]
];
const KEYWORDS = {
	create: CREATE,
	temp: TEMP,
	temporary: TEMP,
	trigger: TRIGGER,
	end: END,
	explain: EXPLAIN
};
const isIdChar = (c) => /[A-Za-z0-9_$]/.test(c) || c.charCodeAt(0) >= 128;
/** SQLite's whitespace (sqlite3Isspace): space, \t, \n, \v, \f, \r. */
const isSpace = (c) => c === " " || c === "	" || c === "\n" || c === "\v" || c === "\f" || c === "\r";
/**
* The end (exclusive) of a variable token starting at `i` (`$`, `:`, `@` or `#`), as SQLite's
* tokenizer reads it: identifier characters and `::`, and the Tcl form `$name(…)`, which runs to
* the first `)` (included) or whitespace, quotes and semicolons included.
*/
function variableEnd(sql, i) {
	let j = i + 1;
	let n = 0;
	while (j < sql.length) {
		const c = sql[j];
		if (isIdChar(c)) {
			n++;
			j++;
		} else if (c === "(" && n > 0) {
			j++;
			while (j < sql.length && !isSpace(sql[j]) && sql[j] !== ")") j++;
			if (sql[j] === ")") j++;
			break;
		} else if (c === ":" && sql[j + 1] === ":") j += 2;
		else break;
	}
	return j;
}
function countSqlStatements(sql) {
	return scanSqlStatements(sql).count;
}
/**
* The first statement of `sql` without the semicolon that ends it and without the empty tail
* after it (whitespace, comments, semicolons), for engines that reject such a tail (Durable
* Object SQLite: "SQL code did not contain a statement"). Meant for SQL that
* {@link countSqlStatements} counts as "one"; SQL without an ending semicolon comes back as is.
*/
function firstSqlStatement(sql) {
	const { firstEnd } = scanSqlStatements(sql);
	return firstEnd < 0 ? sql : sql.slice(0, firstEnd);
}
/**
* The first word of every statement of `sql`, lowercased, in order ("" for a statement that does
* not start with a word, such as `(SELECT 1)`). Statements are split as SQLite splits them, so a
* keyword inside a literal, a comment or a trigger body is not a head. Empty statements are
* skipped.
*/
function sqlStatementHeads(sql) {
	return scanSqlStatements(sql).heads;
}
/**
* The statements of `sql`, split as {@link sqlStatementHeads} splits them: each from its first
* token to just before the semicolon that ends it (the last to the end of the text).
*/
function splitSqlStatements(sql) {
	return scanSqlStatements(sql).statements;
}
function scanSqlStatements(sql) {
	const heads = [];
	const statements = [];
	let start = 0;
	let firstEnd = -1;
	let state = 0;
	let inStatement = false;
	let i = 0;
	const n = sql.length;
	const result = () => ({
		count: heads.length === 0 ? "empty" : heads.length === 1 ? "one" : "many",
		firstEnd,
		heads,
		statements: inStatement ? [...statements, sql.slice(start)] : statements
	});
	while (i < n) {
		const c = sql[i];
		const tokenStart = i;
		let token;
		let word = "";
		if (c === ";") token = SEMI;
		else if (isSpace(c)) token = WS;
		else if (c === "/" && sql[i + 1] === "*") {
			const close = sql.indexOf("*/", i + 2);
			if (close < 0) break;
			i = close + 1;
			token = WS;
		} else if (c === "-" && sql[i + 1] === "-") {
			const eol = sql.indexOf("\n", i);
			if (eol < 0) break;
			i = eol;
			token = WS;
		} else if (c === "[" || c === "`" || c === "\"" || c === "'") {
			const close = sql.indexOf(c === "[" ? "]" : c, i + 1);
			if (close < 0) {
				if (!inStatement) {
					heads.push("");
					start = tokenStart;
					inStatement = true;
				}
				return result();
			}
			i = close;
			token = OTHER;
		} else if (c === "$" || c === ":" || c === "@" || c === "#") {
			i = variableEnd(sql, i) - 1;
			token = OTHER;
		} else if (isIdChar(c)) {
			let j = i + 1;
			while (j < n && isIdChar(sql[j])) j++;
			word = sql.slice(i, j).toLowerCase();
			token = KEYWORDS[word] ?? OTHER;
			i = j - 1;
		} else token = OTHER;
		if (token !== SEMI && token !== WS && !inStatement) {
			inStatement = true;
			heads.push(word);
			start = tokenStart;
		}
		state = TRANS[state]?.[token] ?? 2;
		if (token === SEMI && state === 1 && inStatement) {
			inStatement = false;
			statements.push(sql.slice(start, i));
			if (firstEnd < 0) firstEnd = i;
		}
		i++;
	}
	return result();
}
/** Key under which a SQLite Db carries its transaction hook. Shared across bundles via Symbol.for. */
const SQLITE_TRANSACTION = Symbol.for("@statewalker/db-sqlite:transaction");
/**
* Key under which a SQLite Db carries its read-only transaction hook (a separate key, so that a Db
* from an older db-sqlite, which has only the committing hook, is refused rather than committed).
*/
const SQLITE_READ_ONLY_TRANSACTION = Symbol.for("@statewalker/db-sqlite:read-only-transaction");
const NO_HOOK = "inTransaction: this Db has no SQLite transaction hook. It is not a @statewalker/db-sqlite* Db, or it wraps one (a wrapper object loses the hook - pass the driver's Db itself), or it is the handle of a running transaction (nesting is not supported).";
/**
* Run `cb` in one SQLite transaction: every statement issued through `tx` commits together, or
* none does if `cb` throws. Other calls on `db` wait until the transaction ends. `cb` must not do
* external I/O and must be idempotent: a Durable Object may run it more than once.
*/
function inTransaction(db, cb) {
	const hook = db[SQLITE_TRANSACTION];
	if (typeof hook !== "function") return Promise.reject(/* @__PURE__ */ new Error(NO_HOOK));
	return hook(cb);
}
const EMPTY_SQL = "db-sqlite: the SQL is empty (only whitespace, comments or semicolons)";
const MANY_STATEMENTS = "db-sqlite: query runs one statement, and this SQL has more after the first; run them one query at a time, or use exec (no parameters, no rows)";
function checkSql(sql, one) {
	if (typeof sql !== "string") throw new TypeError("db-sqlite: the SQL must be a string");
	const count = countSqlStatements(sql);
	if (count === "empty") throw new Error(EMPTY_SQL);
	if (one && count === "many") throw new Error(MANY_STATEMENTS);
}
/** The type a rejected parameter is named by: `symbol`, `function`, or the object's class. */
function typeName(value) {
	if (typeof value !== "object" || value === null) return typeof value;
	const name = value.constructor?.name;
	return typeof name === "string" && name ? name : "Object";
}
/**
* boolean → 1/0, undefined → NULL, Date → ISO 8601 UTC text, ArrayBuffer or any ArrayBuffer view →
* a Uint8Array over exactly its bytes; null, number, bigint and string are left as given. Anything
* else (a plain object, Map, array, function, symbol, boxed primitive) rejects: node:sqlite would
* take a leading object as named parameters and bind the rest one place to the left, and SQLite
* has no array type (bind a list as JSON text and read it with `json_each`).
*/
function toSqliteParam(value, index) {
	if (value === null || typeof value === "string" || typeof value === "number") return value;
	if (typeof value === "bigint") return value;
	if (typeof value === "boolean") return value ? 1 : 0;
	if (value === void 0) return null;
	if (value instanceof Date) {
		if (Number.isNaN(value.getTime())) throw new RangeError(`db-sqlite: parameter ${index + 1} is an invalid Date`);
		return value.toISOString();
	}
	if ((ArrayBuffer.isView(value) || value instanceof ArrayBuffer) && value.byteLength === 0) return (/* @__PURE__ */ new Uint8Array(1)).subarray(0, 0);
	if (value instanceof Uint8Array && value.constructor === Uint8Array) return value;
	if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
	if (value instanceof ArrayBuffer) return new Uint8Array(value);
	const hint = Array.isArray(value) ? "; bind a list as JSON text and read it with json_each" : "";
	throw new TypeError(`db-sqlite: parameter ${index + 1} has type ${typeName(value)}, which SQLite cannot bind; pass null, undefined, a boolean, number, bigint, string, Date, ArrayBuffer or ArrayBuffer view${hint}`);
}
function runAll(engine, sql, params) {
	checkSql(sql, true);
	return toSafeIntegers(engine.all(firstSqlStatement(sql), params.map(toSqliteParam)));
}
function runExec(engine, sql) {
	checkSql(sql, false);
	engine.exec(sql);
}
/** Statements a read-only transaction refuses: they end it, or reach outside it. */
const READ_ONLY_REFUSED = /* @__PURE__ */ new Set([
	"begin",
	"commit",
	"end",
	"rollback",
	"savepoint",
	"release",
	"attach",
	"detach",
	"pragma",
	"vacuum"
]);
function checkReadOnly(sql) {
	if (typeof sql !== "string") return;
	for (const head of sqlStatementHeads(sql)) {
		if (head === "") throw new Error("db-sqlite: a read-only transaction refuses a statement that does not start with a keyword");
		if (READ_ONLY_REFUSED.has(head)) throw new Error(`db-sqlite: a read-only transaction refuses ${head.toUpperCase()} (it would end the transaction or reach outside it)`);
	}
}
const READ_ONLY_FAILED = "db-sqlite: a statement of this read-only transaction failed, so it refuses later calls (SQLite may have ended the transaction)";
const ROLLBACK_ON_PURPOSE = "db-sqlite: the read-only transaction is rolled back";
/**
* Wrap an engine as a `Db` with the lifecycle of `newSerialisedDb` (calls run one at a time, in
* call order; `close()` waits for earlier calls; later calls reject with
* `db-sqlite: the database is closed`; closing twice is a no-op) and the `inTransaction` hook.
* Every SQLite driver gets the same input handling here: empty SQL rejects, `query` rejects a
* second statement, parameters are normalised (one SQLite cannot bind rejects) and safe integers come back as numbers. The `tx`
* handed to a transaction callback bypasses the queue, has no hook (so nesting is rejected) and
* rejects once its transaction has finished.
*/
function newSerialisedSqliteDb(engine) {
	const queue = newDbCallQueue("db-sqlite", () => engine.close());
	const runTransaction = engine.transaction?.bind(engine) ?? (async (fn) => {
		engine.exec("BEGIN IMMEDIATE");
		try {
			const result = await fn();
			engine.exec("COMMIT");
			return result;
		} catch (error) {
			try {
				engine.exec("ROLLBACK");
			} catch {}
			throw error;
		}
	});
	const platformTransaction = engine.transaction?.bind(engine);
	const runReadOnlyTransaction = platformTransaction ? async (fn) => {
		let result;
		let returned = false;
		try {
			await platformTransaction(async () => {
				returned = false;
				result = await fn();
				returned = true;
				throw new Error(ROLLBACK_ON_PURPOSE);
			});
		} catch (error) {
			if (returned && error instanceof Error && error.message === ROLLBACK_ON_PURPOSE) return result;
			throw error;
		}
		throw new Error("db-sqlite: the platform did not roll back the read-only transaction");
	} : async (fn) => {
		const rollback = () => {
			try {
				engine.exec("ROLLBACK");
			} catch (error) {
				if (!/no transaction is active/i.test(String(error?.message))) throw error;
			}
		};
		engine.exec("BEGIN");
		let result;
		try {
			result = await fn();
		} catch (error) {
			rollback();
			throw error;
		}
		rollback();
		return result;
	};
	const newTransactionHook = (readOnly) => (cb) => queue.run(async () => {
		let finished = false;
		let failed = false;
		const run = (fn) => {
			if (finished) throw new Error("db-sqlite: the transaction is finished; use the outer Db");
			if (!readOnly) return fn();
			if (failed) throw new Error(READ_ONLY_FAILED);
			try {
				return fn();
			} catch (error) {
				failed = true;
				throw error;
			}
		};
		const tx = {
			async query(sql, params = []) {
				return run(() => {
					if (readOnly) checkReadOnly(sql);
					return runAll(engine, sql, params);
				});
			},
			async exec(sql) {
				run(() => {
					if (!readOnly) return runExec(engine, sql);
					checkReadOnly(sql);
					checkSql(sql, false);
					for (const statement of splitSqlStatements(sql)) runAll(engine, statement, []);
				});
			},
			async close() {
				throw new Error("db-sqlite: close the outer Db, not the transaction handle");
			}
		};
		try {
			return await (readOnly ? runReadOnlyTransaction : runTransaction)(() => cb(tx));
		} finally {
			finished = true;
		}
	});
	return {
		query: (sql, params = []) => queue.run(() => runAll(engine, sql, params)),
		exec: (sql) => queue.run(() => runExec(engine, sql)),
		close: () => queue.close(),
		[SQLITE_TRANSACTION]: newTransactionHook(false),
		[SQLITE_READ_ONLY_TRANSACTION]: newTransactionHook(true)
	};
}
// ../../node_modules/.pnpm/@statewalker+db-sqlite-do@0.1.4/node_modules/@statewalker/db-sqlite-do/dist/index.mjs
/** DO SQLite binds BLOBs from ArrayBuffer; copy exactly the view's bytes. */
const toDoValue = (value) => ArrayBuffer.isView(value) ? value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) : value;
/** DO SQLite reads BLOBs back as ArrayBuffer; every SQLite Db returns Uint8Array. */
const fromDoRow = (row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value instanceof ArrayBuffer ? new Uint8Array(value) : value]));
/**
* A {@link Db} over a Durable Object's SQLite storage (`ctx.storage`). Transactions go through
* `storage.transaction`, since DO SQLite rejects `BEGIN`. Create one per DO, in its constructor.
*/
function newDoSqliteDb(storage) {
	return newSerialisedSqliteDb({
		all: (sql, params) => storage.sql.exec(sql, ...params.map(toDoValue)).toArray().map(fromDoRow),
		exec: (sql) => {
			storage.sql.exec(sql).toArray();
		},
		close: () => {},
		transaction: (fn) => storage.transaction(fn)
	});
}
// ../../node_modules/.pnpm/@statewalker+webrun-files@0.12.1/node_modules/@statewalker/webrun-files/dist/esm/index.js
/**
* Path manipulation utilities for virtual filesystem paths.
* All paths use forward slashes and start with "/".
*/
/**
* Returns the normal path of a virtual path: one leading slash, no empty, `.`,
* `..` or trailing segments, never naming anything above the root.
* - Adds leading slash if missing
* - Removes trailing slash
* - Removes `.` segments
* - Collapses multiple slashes
* - Resolves each `..` against the segment before it (`/a/../b` is `/b`)
*
* Guards, filters and mounts decide on this path and backends act on it, so
* both always see the same file.
*
* @throws Error when a `..` segment would climb above the root (`/../x`).
*/
function normalizePath(filePath) {
	const segments = [];
	for (const segment of filePath.split("/")) {
		if (!segment || segment === ".") continue;
		if (segment === "..") {
			if (segments.length === 0) throw new Error(`Path climbs above the root: ${filePath}`);
			segments.pop();
		} else segments.push(segment);
	}
	return `/${segments.join("/")}`;
}
// ../../node_modules/.pnpm/@statewalker+webrun-files-sqlite@0.13.3/node_modules/@statewalker/webrun-files-sqlite/dist/esm/index.js
/** How often a transaction that could not start is tried again, and the longest pause. */
const MAX_ATTEMPTS = 60;
const MAX_DELAY_MS = 100;
/**
* `inTransaction`, tried again while SQLite refuses to start it because another connection
* to the database holds the write lock (`SQLITE_BUSY`, "database is locked").
*
* db-sqlite opens a write transaction with `BEGIN IMMEDIATE` and sets no busy timeout, so
* that statement fails at once while another connection is between the statements of its
* own transaction: another process over the same file, or another `Db` over it in this one,
* whose transaction awaits between statements. Waiting inside SQLite (a busy timeout) would
* block the thread that has to finish the other transaction, so the wait happens here, with
* timers. Only a transaction that did not start is tried again: once `fn` runs, any error
* is rethrown as it is, so `fn` never runs twice.
*/
async function inBusyRetriedTransaction(db, fn) {
	for (let attempt = 1;; attempt++) {
		let started = false;
		try {
			return await inTransaction(db, (tx) => {
				started = true;
				return fn(tx);
			});
		} catch (error) {
			if (started || attempt >= MAX_ATTEMPTS || !isBusy(error)) throw error;
			const delay = Math.min(MAX_DELAY_MS, 2 ** attempt) * (.5 + Math.random() / 2);
			await new Promise((resolve) => setTimeout(resolve, delay));
		}
	}
}
/**
* One write statement, run outside the caller's transactions, with the same busy retry as
* {@link inBusyRetriedTransaction}: the statement runs alone in a transaction of its own, so a
* busy refusal can only come from `BEGIN IMMEDIATE`, before the statement has started, and the
* statement itself runs at most once. A `Db` without db-sqlite's transaction hook (a wrapper that
* does not forward it) runs the statement as a plain `query`, without retry, as before.
*/
function inBusyRetriedStatement(db, sql, params = []) {
	if (!hasTransactionHook(db)) return db.query(sql, params);
	return inBusyRetriedTransaction(db, (tx) => tx.query(sql, params));
}
function hasTransactionHook(db) {
	return typeof db[SQLITE_TRANSACTION] === "function";
}
/** SQLITE_BUSY from node:sqlite (`errcode` 5, extended codes included) or by its message. */
function isBusy(error) {
	const { errcode, message } = error ?? {};
	if (typeof errcode === "number" && (errcode & 255) === 5) return true;
	return typeof message === "string" && /database is locked|SQLITE_BUSY/.test(message);
}
/** BLOBs arrive as Uint8Array from every @statewalker/db-sqlite driver; SQLAR may hold TEXT. */
function toBytes(value) {
	if (value instanceof Uint8Array) return value;
	if (typeof value === "string") return new TextEncoder().encode(value);
	return /* @__PURE__ */ new Uint8Array(0);
}
/**
* Runs the statements in order on a transaction's Db and returns, per
* statement, the rows it changed — zero exactly when it changed nothing. The
* count is SQLite's `changes()` on the same connection, so index writes are
* not counted. Call it only inside `inTransaction`; it does nothing but SQL,
* so a retried transaction callback is safe.
*/
async function runStatements(tx, statements) {
	const counts = [];
	for (const { sql, params = [] } of statements) {
		await tx.query(sql, params);
		const [row] = await tx.query("SELECT changes() AS n");
		counts.push(Number(row.n));
	}
	return counts;
}
/**
* Pull bytes from a chunk source in bounded pieces.
*
* `read(max)` hands out at most `max` bytes as a zero-copy view of the current
* source chunk, and pulls the next chunk only when the current one is spent.
* The source is therefore never read ahead of its consumer: this is the
* backpressure boundary between a caller's stream and block storage.
*/
var ByteReader = class {
	#iterator;
	#chunk;
	#done = false;
	constructor(source) {
		this.#iterator = Symbol.asyncIterator in source ? source[Symbol.asyncIterator]() : source[Symbol.iterator]();
	}
	/** At most `max` bytes, or `undefined` once the source is exhausted. */
	async read(max) {
		while (!this.#chunk || this.#chunk.length === 0) {
			if (this.#done) return void 0;
			const next = await this.#iterator.next();
			if (next.done) {
				this.#done = true;
				this.#chunk = void 0;
				return;
			}
			this.#chunk = next.value;
		}
		const piece = this.#chunk.subarray(0, max);
		this.#chunk = this.#chunk.subarray(piece.length);
		return piece;
	}
	/** Release the source early, as `break` in a `for await` would. */
	async close() {
		if (this.#done) return;
		this.#done = true;
		this.#chunk = void 0;
		await this.#iterator.return?.();
	}
};
/** One Uint8Array from a stream's chunks — only ever used on a single block's worth. */
async function collectBlock(chunks) {
	const parts = [];
	let total = 0;
	for await (const chunk of chunks) {
		parts.push(chunk);
		total += chunk.length;
	}
	const out = new Uint8Array(total);
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}
/**
* Incremental SHA-256 (FIPS 180-4). WebCrypto only hashes a whole buffer, and
* content here arrives as a stream it must never be collected from.
*/
const K = new Uint32Array([
	0x428a2f98,
	0x71374491,
	0xb5c0fbcf,
	0xe9b5dba5,
	961987163,
	0x59f111f1,
	0x923f82a4,
	0xab1c5ed5,
	0xd807aa98,
	310598401,
	607225278,
	0x550c7dc3,
	0x72be5d74,
	0x80deb1fe,
	0x9bdc06a7,
	0xc19bf174,
	0xe49b69c1,
	0xefbe4786,
	0xfc19dc6,
	604807628,
	770255983,
	0x4a7484aa,
	0x5cb0a9dc,
	0x76f988da,
	0x983e5152,
	0xa831c66d,
	0xb00327c8,
	0xbf597fc7,
	0xc6e00bf3,
	0xd5a79147,
	0x6ca6351,
	338241895,
	666307205,
	773529912,
	0x4d2c6dfc,
	0x53380d13,
	0x650a7354,
	0x766a0abb,
	0x81c2c92e,
	0x92722c85,
	0xa2bfe8a1,
	0xa81a664b,
	0xc24b8b70,
	0xc76c51a3,
	0xd192e819,
	0xd6990624,
	0xf40e3585,
	275423344,
	430227734,
	506948616,
	659060556,
	883997877,
	958139571,
	0x4ed8aa4a,
	0x5b9cca4f,
	0x682e6ff3,
	0x748f82ee,
	0x78a5636f,
	0x84c87814,
	0x8cc70208,
	0x90befffa,
	0xa4506ceb,
	0xbef9a3f7,
	0xc67178f2
]);
var Sha256 = class {
	#state = new Uint32Array([
		0x6a09e667,
		0xbb67ae85,
		0x3c6ef372,
		0xa54ff53a,
		0x510e527f,
		0x9b05688c,
		528734635,
		0x5be0cd19
	]);
	#buffer = /* @__PURE__ */ new Uint8Array(64);
	#words = /* @__PURE__ */ new Uint32Array(80);
	#buffered = 0;
	#length = 0;
	#finished = false;
	update(bytes) {
		if (this.#finished) throw new Error("Sha256: already digested");
		this.#length += bytes.length;
		let at = 0;
		if (this.#buffered > 0) {
			const take = Math.min(64 - this.#buffered, bytes.length);
			this.#buffer.set(bytes.subarray(0, take), this.#buffered);
			this.#buffered += take;
			at = take;
			if (this.#buffered < 64) return this;
			this.#compress(this.#buffer, 0);
			this.#buffered = 0;
		}
		for (; at + 64 <= bytes.length; at += 64) this.#compress(bytes, at);
		if (at < bytes.length) {
			this.#buffer.set(bytes.subarray(at));
			this.#buffered = bytes.length - at;
		}
		return this;
	}
	/** Finalises the hash; the instance cannot be used afterwards. */
	digestHex() {
		if (this.#finished) throw new Error("Sha256: already digested");
		const bitLength = this.#length * 8;
		const padding = new Uint8Array((this.#buffered < 56 ? 56 : 120) - this.#buffered + 8);
		padding[0] = 128;
		const view = new DataView(padding.buffer);
		view.setUint32(padding.length - 8, Math.floor(bitLength / 2 ** 32));
		view.setUint32(padding.length - 4, bitLength >>> 0);
		this.update(padding);
		this.#finished = true;
		let hex = "";
		for (const word of this.#state) hex += word.toString(16).padStart(8, "0");
		return hex;
	}
	#compress(bytes, at) {
		const w = this.#words;
		for (let i = 0; i < 16; i++) {
			const j = at + i * 4;
			w[i] = bytes[j] << 24 | bytes[j + 1] << 16 | bytes[j + 2] << 8 | bytes[j + 3];
		}
		for (let i = 16; i < 64; i++) {
			const a = w[i - 15];
			const b = w[i - 2];
			const s0 = (a >>> 7 | a << 25) ^ (a >>> 18 | a << 14) ^ a >>> 3;
			const s1 = (b >>> 17 | b << 15) ^ (b >>> 19 | b << 13) ^ b >>> 10;
			w[i] = s1 + w[i - 7] + s0 + w[i - 16] | 0;
		}
		const h = this.#state;
		let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
		for (let i = 0; i < 64; i++) {
			const t1 = k + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + (e & f ^ ~e & g) + K[i] + w[i] | 0;
			const t2 = ((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + (a & b ^ a & c ^ b & c) | 0;
			k = g;
			g = f;
			f = e;
			e = d + t1 | 0;
			d = c;
			c = b;
			b = a;
			a = t1 + t2 | 0;
		}
		h[0] += a;
		h[1] += b;
		h[2] += c;
		h[3] += d;
		h[4] += e;
		h[5] += f;
		h[6] += g;
		h[7] += k;
	}
};
/**
* zlib-wrapped Deflate over Compression Streams — browsers, Node, Deno, Bun,
* Workers. The source is wrapped in a pull-only ReadableStream, so the
* transform asks for input only when it has room, and cancelling the output
* closes the source.
*/
function webDeflateCodec() {
	if (typeof CompressionStream === "undefined") throw new Error("webDeflateCodec: CompressionStream is not available in this runtime");
	return {
		name: "deflate",
		compress: (input) => iterate(pullStream(input).pipeThrough(asPair(new CompressionStream("deflate")))),
		decompress: (input) => iterate(pullStream(input).pipeThrough(asPair(new DecompressionStream("deflate"))))
	};
}
/** Compression streams accept any BufferSource; this pipe only ever writes Uint8Array. */
function asPair(transform) {
	return transform;
}
function pullStream(source) {
	const iterator = source[Symbol.asyncIterator]();
	return new ReadableStream({
		async pull(controller) {
			const next = await iterator.next();
			if (next.done) controller.close();
			else controller.enqueue(next.value);
		},
		async cancel(reason) {
			await iterator.return?.(reason);
		}
	}, { highWaterMark: 0 });
}
async function* iterate(stream) {
	const reader = stream.getReader();
	let finished = false;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) {
				finished = true;
				return;
			}
			yield value;
		}
	} finally {
		if (!finished) await reader.cancel().catch(() => {});
		reader.releaseLock();
	}
}
const MiB = 1048576;
/** Rows on Durable Objects are capped at 2 MB; leave room for deflate's worst case. */
const MAX_BLOCK_SIZE_LIMIT = 1.5 * MiB;
const LIST_PAGE = 256;
/**
* A FilesApi over three SQLite tables: paths point at immutable contents, and
* a content is a sequence of bounded, optionally compressed blocks. Reads and
* writes stream one block at a time, so no file is ever held whole and no row
* outgrows the 2 MB row limit of Durable Objects.
*
* Streaming happens outside transactions; every step that changes what a path
* shows is one transaction, so an interruption leaves at most an unreferenced
* content, which {@link sweep} removes.
*/
var SqliteFilesApi = class {
	#db;
	#codec;
	#blockSize;
	#paths;
	#files;
	#blocks;
	#prefix;
	constructor(db, opts = {}) {
		const prefix = opts.tablePrefix ?? "fs_";
		if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(prefix)) throw new Error(`SqliteFilesApi: tablePrefix must be a plain SQL identifier, got ${prefix}`);
		this.#blockSize = opts.blockSize ?? MiB;
		if (!Number.isInteger(this.#blockSize) || this.#blockSize < 1 || this.#blockSize > MAX_BLOCK_SIZE_LIMIT) throw new Error(`SqliteFilesApi: blockSize must be an integer from 1 to ${MAX_BLOCK_SIZE_LIMIT}, got ${this.#blockSize}`);
		this.#db = db;
		this.#codec = opts.compression === void 0 ? availableWebCodec() : opts.compression;
		this.#prefix = prefix;
		this.#paths = `${prefix}paths`;
		this.#files = `${prefix}files`;
		this.#blocks = `${prefix}blocks`;
	}
	/** Creates the tables and indexes if missing. Await it before any other call. */
	async init() {
		const statements = [
			`CREATE TABLE IF NOT EXISTS ${this.#files}(
        fid INTEGER PRIMARY KEY,
        size INTEGER,
        compression TEXT NOT NULL,
        block_size INTEGER NOT NULL,
        hash TEXT,
        updated INTEGER NOT NULL
      )`,
			`CREATE TABLE IF NOT EXISTS ${this.#blocks}(
        fid INTEGER NOT NULL,
        shift INTEGER NOT NULL,
        block BLOB NOT NULL,
        PRIMARY KEY (fid, shift)
      ) WITHOUT ROWID`,
			`CREATE TABLE IF NOT EXISTS ${this.#paths}(
        pid INTEGER PRIMARY KEY,
        path TEXT NOT NULL UNIQUE,
        fid INTEGER,
        mtime INTEGER NOT NULL
      )`,
			`CREATE INDEX IF NOT EXISTS ${this.#prefix}paths_fid ON ${this.#paths}(fid)`,
			`CREATE INDEX IF NOT EXISTS ${this.#prefix}files_hash ON ${this.#files}(hash, size)`
		];
		for (const statement of statements) await inBusyRetriedStatement(this.#db, statement);
	}
	async *read(path, options = {}) {
		options.signal?.throwIfAborted();
		const name = normalizePath(path);
		const entry = await this.#entry(name);
		if (!entry || entry.fid === null || entry.size === null) return;
		const start = Math.max(0, options.start ?? 0);
		const end = Math.min(entry.size, options.length === void 0 ? entry.size : start + options.length);
		if (start >= end) return;
		const { fid, size } = entry;
		const blockSize = entry.block_size ?? this.#blockSize;
		const decoder = this.#decoder(name, entry.compression ?? "none");
		for (let shift = start - start % blockSize; shift < end; shift += blockSize) {
			options.signal?.throwIfAborted();
			const block = await this.#block(fid, shift);
			if (!block) throw new Error(`sqlite-files: ${name} changed during read`);
			const expected = Math.min(blockSize, size - shift);
			const bytes = toBytes(block.block);
			const chunks = decoder ? decoder.decompress(once(bytes)) : once(bytes);
			let offset = shift;
			let stoppedEarly = false;
			for await (const chunk of chunks) {
				if (offset + chunk.length - shift > expected) throw corruptBlock(name, shift, `at least ${offset + chunk.length - shift}`, expected);
				const from = Math.max(0, start - offset);
				const to = Math.min(chunk.length, end - offset);
				offset += chunk.length;
				if (to > from) yield chunk.subarray(from, to);
				if (offset >= end) {
					stoppedEarly = true;
					break;
				}
			}
			if (!stoppedEarly && offset - shift !== expected) throw corruptBlock(name, shift, offset - shift, expected);
		}
	}
	/**
	* Streams the content into a new, invisible content row, one block per
	* transaction, then points the path at it in one transaction. Any failure
	* removes the pending content; a crash leaves it for {@link sweep}.
	*/
	async write(path, content) {
		await this.#writeContent(normalizePath(path), content, false);
	}
	/**
	* Streams the content exactly as {@link write} does, into a content no path shows, then
	* points the path at it in one transaction with `INSERT ... ON CONFLICT DO NOTHING`:
	* exclusive against every connection to the database, since SQLite serializes write
	* transactions. Nothing is visible until the content is complete. A path that already
	* exists is turned away before the content is read; one created meanwhile makes the
	* final insert change nothing, and the content is collected in that same transaction.
	*/
	async createExclusive(path, content) {
		const name = normalizePath(path);
		if (name === "/" || await this.#entry(name)) return false;
		return this.#writeContent(name, content, true);
	}
	/** {@link write}, or with `exclusive` {@link createExclusive}; whether the path was set. */
	async #writeContent(name, content, exclusive) {
		const compression = this.#codec?.name ?? "none";
		const fid = await inBusyRetriedTransaction(this.#db, async (tx) => (await tx.query(`INSERT INTO ${this.#files}(size, compression, block_size, hash, updated)
             VALUES (NULL, ?, ?, NULL, ?) RETURNING fid`, [
			compression,
			this.#blockSize,
			Date.now()
		]))[0].fid);
		const limit = this.#blockSize;
		const reader = new ByteReader(content);
		const hash = new Sha256();
		try {
			let size = 0;
			for (;;) {
				const first = await reader.read(limit);
				if (!first) break;
				let raw = 0;
				const pieces = async function* () {
					let piece = first;
					while (piece) {
						hash.update(piece);
						raw += piece.length;
						yield piece;
						if (raw === limit) return;
						piece = await reader.read(limit - raw);
					}
				};
				const block = await collectBlock(this.#codec ? this.#codec.compress(pieces()) : pieces());
				const [alive] = await this.#transaction([{
					sql: `UPDATE ${this.#files} SET updated = ? WHERE fid = ? AND size IS NULL`,
					params: [Date.now(), fid]
				}, {
					sql: `INSERT INTO ${this.#blocks}(fid, shift, block)
                  SELECT ?, ?, ? WHERE EXISTS (${this.#pending("?")})`,
					params: [
						fid,
						size,
						block,
						fid
					]
				}]);
				if (alive === 0) throw sweptDuringWrite(name);
				size += raw;
			}
			const previous = exclusive ? void 0 : await this.#entry(name);
			const statements = this.#finishWrite(name, fid, size, hash.digestHex(), compression, previous?.fid ?? null, exclusive);
			const counts = await this.#transaction(statements.statements);
			if (counts[0] === 0) throw sweptDuringWrite(name);
			return counts[statements.pathIndex] > 0;
		} catch (error) {
			try {
				await reader.close();
			} catch {}
			try {
				await this.#transaction([{
					sql: `DELETE FROM ${this.#files} WHERE fid = ? AND size IS NULL`,
					params: [fid]
				}, ...this.#deleteBlocksOfMissing(fid)]);
			} catch {}
			throw error;
		}
	}
	/**
	* One transaction: finish the content, create the parents, point the path at
	* an identical content if one exists or else at this one, then collect this
	* content if it ended up unused and the path's previous content. Everything
	* after the first statement is conditioned on the content still existing, so
	* a swept write changes nothing. With `exclusive` an existing path is left
	* as it is, and `pathIndex` names the statement whose change count says so.
	*/
	#finishWrite(name, fid, size, digest, compression, previous, exclusive) {
		const now = Date.now();
		const exists = `SELECT 1 FROM ${this.#files} WHERE fid = ?`;
		const statements = [
			{
				sql: `UPDATE ${this.#files} SET size = ?, hash = ?, updated = ? WHERE fid = ? AND size IS NULL`,
				params: [
					size,
					digest,
					now,
					fid
				]
			},
			...ancestorsAndSelf$1(parentOf(name)).map((dir) => ({
				sql: `INSERT INTO ${this.#paths}(path, fid, mtime) SELECT ?, NULL, ? WHERE EXISTS (${exists})
              ON CONFLICT(path) DO NOTHING`,
				params: [
					dir,
					now,
					fid
				]
			})),
			{
				sql: `INSERT INTO ${this.#paths}(path, fid, mtime)
              SELECT ?, COALESCE((
                SELECT f.fid FROM ${this.#files} f
                WHERE f.hash = ? AND f.size = ? AND f.compression = ? AND f.block_size = ? AND f.fid <> ?
                ORDER BY f.fid LIMIT 1
              ), ?), ?
              WHERE EXISTS (${exists})
              ON CONFLICT(path) ${exclusive ? "DO NOTHING" : "DO UPDATE SET fid = excluded.fid, mtime = excluded.mtime"}`,
				params: [
					name,
					digest,
					size,
					compression,
					this.#blockSize,
					fid,
					fid,
					now,
					fid
				]
			},
			...this.#collect(fid)
		];
		const pathIndex = 1 + ancestorsAndSelf$1(parentOf(name)).length;
		if (previous !== null && previous !== fid) statements.push(...this.#collect(previous));
		return {
			statements,
			pathIndex
		};
	}
	async mkdir(path) {
		const now = Date.now();
		for (const dir of ancestorsAndSelf$1(normalizePath(path))) await inBusyRetriedStatement(this.#db, `INSERT INTO ${this.#paths}(path, fid, mtime) VALUES (?, NULL, ?) ON CONFLICT(path) DO NOTHING`, [dir, now]);
	}
	async stats(path) {
		const name = normalizePath(path);
		if (name === "/") return { kind: "directory" };
		const entry = await this.#entry(name);
		return entry && toStats$1(entry);
	}
	async exists(path) {
		return await this.stats(path) !== void 0;
	}
	async *list(path, options = {}) {
		const base = normalizePath(path);
		if ((await this.stats(base))?.kind !== "directory") return;
		const range = descendants$1(base);
		const prefixLength = base === "/" ? 1 : [...base].length + 1;
		const directOnly = options.recursive ? "" : "AND instr(substr(p.path, ?), '/') = 0";
		let cursor = options.after ?? "";
		for (;;) {
			const params = [...range.params, cursor];
			if (!options.recursive) params.push(prefixLength + 1);
			const rows = await this.#db.query(`SELECT p.path, p.fid, p.mtime, f.size, f.compression, f.block_size
         FROM ${this.#paths} p LEFT JOIN ${this.#files} f ON f.fid = p.fid
         WHERE ${range.where} AND p.path > ? ${directOnly}
         ORDER BY p.path LIMIT ${LIST_PAGE}`, params);
			for (const row of rows) {
				const stats = toStats$1(row);
				if (stats) yield {
					...stats,
					name: row.path.slice(row.path.lastIndexOf("/") + 1),
					path: row.path
				};
			}
			if (rows.length < LIST_PAGE) return;
			cursor = rows[rows.length - 1].path;
		}
	}
	async remove(path) {
		const counts = await this.#transaction(this.#removeTree(normalizePath(path)));
		return counts[counts.length - 1] > 0;
	}
	/**
	* Deletes available contents and blocks referenced only from inside the tree, then the tree's
	* path rows. Set-based, so it needs no ids read beforehand. `guard` conditions every statement.
	*/
	#removeTree(path, guard = NO_GUARD) {
		const inP = selfAndDescendants$1(path, "p");
		const inQ = selfAndDescendants$1(path, "q");
		const referenced = `SELECT p.fid FROM ${this.#paths} p WHERE ${inP.where}`;
		return [
			{
				sql: `DELETE FROM ${this.#files} WHERE size IS NOT NULL
              AND fid IN (${referenced})
              AND NOT EXISTS (
                SELECT 1 FROM ${this.#paths} q WHERE q.fid = ${this.#files}.fid AND NOT ${inQ.where}
              ) ${guard.sql}`,
				params: [
					...inP.params,
					...inQ.params,
					...guard.params
				]
			},
			{
				sql: `DELETE FROM ${this.#blocks} WHERE fid IN (${referenced})
              AND NOT EXISTS (SELECT 1 FROM ${this.#files} f WHERE f.fid = ${this.#blocks}.fid)
              ${guard.sql}`,
				params: [...inP.params, ...guard.params]
			},
			{
				sql: `DELETE FROM ${this.#paths} AS p WHERE ${inP.where} ${guard.sql}`,
				params: [...inP.params, ...guard.params]
			}
		];
	}
	async copy(source, target) {
		return this.#transfer(source, target, "copy");
	}
	/**
	* One transaction (see the private `#transfer`): the target's subtree is removed, its
	* contents collected when no other path shares them, and the source's path rows are
	* renamed by prefix, keeping their content ids, so no content is copied. Atomic for
	* readers on every connection; a failure leaves source and target unchanged.
	*/
	async move(source, target) {
		return this.#transfer(source, target, "move");
	}
	/**
	* One transaction: replace the target's subtree, create its parents, then copy
	* or rename. Everything before the last statement is conditioned on the source
	* existing, so a source that vanished leaves the target untouched.
	*/
	async #transfer(source, target, mode) {
		const from = normalizePath(source);
		const to = normalizePath(target);
		if (from === to) return this.exists(from);
		if (isInside$1(to, from) || isInside$1(from, to)) throw new Error(`sqlite-files: cannot ${mode} ${from} to ${to}: one contains the other`);
		const range = selfAndDescendants$1(from, "p");
		const inS = selfAndDescendants$1(from, "s");
		const guard = {
			sql: `AND EXISTS (SELECT 1 FROM ${this.#paths} s WHERE ${inS.where})`,
			params: inS.params
		};
		const now = Date.now();
		const rest = [...from].length + 1;
		const statements = [
			...this.#removeTree(to, guard),
			...ancestorsAndSelf$1(parentOf(to)).map((dir) => ({
				sql: `INSERT INTO ${this.#paths}(path, fid, mtime) SELECT ?, NULL, ? WHERE 1 ${guard.sql}
              ON CONFLICT(path) DO NOTHING`,
				params: [
					dir,
					now,
					...guard.params
				]
			})),
			mode === "copy" ? {
				sql: `INSERT INTO ${this.#paths}(path, fid, mtime)
                  SELECT ? || substr(p.path, ?), p.fid, ? FROM ${this.#paths} p WHERE ${range.where}`,
				params: [
					to,
					rest,
					now,
					...range.params
				]
			} : {
				sql: `UPDATE ${this.#paths} AS p SET path = ? || substr(p.path, ?), mtime = ?
                  WHERE ${range.where}`,
				params: [
					to,
					rest,
					now,
					...range.params
				]
			}
		];
		const counts = await this.#transaction(statements);
		return counts[counts.length - 1] > 0;
	}
	/**
	* Deletes, in one transaction, every content not updated for `olderThan`
	* milliseconds that is still pending or that no path references, with its
	* blocks. Returns how many contents were deleted.
	*
	* A write refreshes its pending content with every block, so only a write
	* stalled longer than `olderThan` can be swept — and it then fails instead of
	* pointing a path at missing content. Never runs on its own.
	*/
	async sweep(options) {
		const { olderThan } = options;
		if (!(Number.isFinite(olderThan) && olderThan >= 0)) throw new Error(`SqliteFilesApi.sweep: olderThan must be a finite number >= 0, got ${olderThan}`);
		const cutoff = Date.now() - olderThan;
		const eligible = `f.updated < ? AND NOT EXISTS (
      SELECT 1 FROM ${this.#paths} p WHERE p.fid = f.fid
    )`;
		const [, contents] = await this.#transaction([{
			sql: `DELETE FROM ${this.#blocks} WHERE fid IN (SELECT f.fid FROM ${this.#files} f WHERE ${eligible})`,
			params: [cutoff]
		}, {
			sql: `DELETE FROM ${this.#files} AS f WHERE ${eligible}`,
			params: [cutoff]
		}]);
		return contents;
	}
	/** The statements as one transaction; per statement, the rows it changed. */
	#transaction(statements) {
		return inBusyRetriedTransaction(this.#db, (tx) => runStatements(tx, statements));
	}
	async #entry(name) {
		return (await this.#db.query(`SELECT p.fid, p.mtime, f.size, f.compression, f.block_size
       FROM ${this.#paths} p LEFT JOIN ${this.#files} f ON f.fid = p.fid
       WHERE p.path = ?`, [name]))[0];
	}
	#decoder(name, compression) {
		if (compression === "none") return null;
		if (this.#codec?.name === compression) return this.#codec;
		if (compression === "deflate") {
			const web = availableWebCodec();
			if (web) return web;
		}
		throw new Error(`sqlite-files: ${name} is compressed with ${compression}, and no codec reads it`);
	}
	async #block(fid, shift) {
		return (await this.#db.query(`SELECT shift, block FROM ${this.#blocks} WHERE fid = ? AND shift = ?`, [fid, shift]))[0];
	}
	/** A subquery selecting the content `fid` while it is still pending. */
	#pending(fid) {
		return `SELECT 1 FROM ${this.#files} WHERE fid = ${fid} AND size IS NULL`;
	}
	/**
	* Delete a finished content no path references, then its blocks. Inside a
	* transaction the reference check and the delete cannot be separated by a
	* write that shares the content.
	*/
	#collect(fid) {
		return [{
			sql: `DELETE FROM ${this.#files} WHERE fid = ? AND size IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM ${this.#paths} WHERE fid = ?)`,
			params: [fid, fid]
		}, ...this.#deleteBlocksOfMissing(fid)];
	}
	#deleteBlocksOfMissing(fid) {
		return [{
			sql: `DELETE FROM ${this.#blocks} WHERE fid = ?
              AND NOT EXISTS (SELECT 1 FROM ${this.#files} WHERE fid = ?)`,
			params: [fid, fid]
		}];
	}
};
const NO_GUARD = {
	sql: "",
	params: []
};
function sweptDuringWrite(name) {
	return /* @__PURE__ */ new Error(`sqlite-files: ${name} content was swept during write`);
}
function corruptBlock(name, shift, holds, expected) {
	return /* @__PURE__ */ new Error(`sqlite-files: ${name} block at ${shift} holds ${holds} bytes, expected ${expected}`);
}
function availableWebCodec() {
	return typeof CompressionStream === "undefined" ? null : webDeflateCodec();
}
function toStats$1(row) {
	if (row.fid === null) return { kind: "directory" };
	if (row.size === null) return void 0;
	return {
		kind: "file",
		size: row.size,
		lastModified: row.mtime
	};
}
async function* once(bytes) {
	yield bytes;
}
/** Rows strictly under `path` as a range on the unique index (case-sensitive, unlike LIKE). */
function descendants$1(path, alias = "p") {
	if (path === "/") return {
		where: "1",
		params: []
	};
	return {
		where: `(${alias}.path > ? AND ${alias}.path < ?)`,
		params: [`${path}/`, `${path}0`]
	};
}
function selfAndDescendants$1(path, alias = "p") {
	if (path === "/") return descendants$1(path, alias);
	const range = descendants$1(path, alias);
	return {
		where: `(${alias}.path = ? OR ${range.where})`,
		params: [path, ...range.params]
	};
}
function isInside$1(path, ancestor) {
	return ancestor === "/" ? path !== "/" : path.startsWith(`${ancestor}/`);
}
function parentOf(path) {
	const i = path.lastIndexOf("/");
	return i <= 0 ? "/" : path.slice(0, i);
}
/** "/a/b" → ["/a", "/a/b"]; the root yields nothing. */
function ancestorsAndSelf$1(path) {
	const parts = path.split("/").filter(Boolean);
	return parts.map((_, i) => `/${parts.slice(0, i + 1).join("/")}`);
}
// ../core.app-runtime/dist/files-backends.js
const backends = /* @__PURE__ */ new Map();
function registerFilesBackend(name, open) {
	backends.set(name, open);
}
const filesBackends = () => [...backends.keys()];
const watchers = /* @__PURE__ */ new Map();
/** Watches a storage with its backend's watcher; undefined when this host has none for it. */
async function watchFiles(spec, files, onChange) {
	return await watchers.get(spec.backend)?.(spec, files, onChange) ?? void 0;
}
async function openFiles(spec, ctx) {
	const open = backends.get(spec.backend);
	if (!open) throw new Error(`No files backend "${spec.backend}" on this host (have: ${filesBackends().join(", ")})`);
	return open(spec, ctx);
}
registerFilesBackend("sqlite", async ({ root = "files" }, { storage }) => {
	const files = new SqliteFilesApi(newDoSqliteDb(storage), { tablePrefix: `fs_${root.replace(/[^A-Za-z0-9]/g, "_")}_` });
	await files.init();
	return files;
});
// ../core.app-runtime/dist/jobs.js
/** How many log lines an instance keeps of a job: the last ones. */
const JOB_LOG_LINES = 1e3;
const num = (v) => v === null || v === void 0 ? void 0 : Number(v);
const json = (v) => v === null || v === void 0 ? void 0 : JSON.parse(String(v));
/** Adds column `name` (of `type`) to `table` made before it had it (a store or an index kept
* across an upgrade). */
function addColumn(sql, table, name, type) {
	if (!sql.exec(`PRAGMA table_info(${table})`).toArray().some((c) => c.name === name)) sql.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
}
/** A job's progress as reported: numbers only. */
function progressOf(p) {
	if (!p || !Number.isFinite(Number(p.done))) return void 0;
	const total = Number(p.total);
	return {
		done: Number(p.done),
		...Number.isFinite(total) ? { total } : {}
	};
}
var JobStore = class {
	#sql;
	#ready = false;
	constructor(sql) {
		this.#sql = sql;
	}
	#init() {
		if (this.#ready) return;
		this.#sql.exec(`CREATE TABLE IF NOT EXISTS _job (id TEXT PRIMARY KEY, done REAL, total REAL,
        cancelled INTEGER NOT NULL DEFAULT 0, stamp INTEGER NOT NULL DEFAULT 0, output TEXT,
        error TEXT, workflow TEXT, title TEXT, starter TEXT, agent TEXT, status TEXT,
        waits_on TEXT)`);
		addColumn(this.#sql, "_job", "waits_on", "TEXT");
		this.#sql.exec(`CREATE TABLE IF NOT EXISTS _job_log (id TEXT NOT NULL, stamp INTEGER NOT NULL,
        at INTEGER NOT NULL, text TEXT NOT NULL, PRIMARY KEY (id, stamp))`);
		this.#ready = true;
	}
	#row(id) {
		this.#init();
		this.#sql.exec("INSERT OR IGNORE INTO _job (id) VALUES (?)", id);
		return this.#sql.exec("SELECT * FROM _job WHERE id = ?", id).toArray()[0] ?? {};
	}
	/** Records a job this instance starts: who started it and what it is, what the app runtime's
	* index reads (never what a caller of the index says). */
	open(id, job) {
		this.#row(id);
		this.#sql.exec("UPDATE _job SET workflow = ?, title = ?, starter = ?, agent = ?, status = 'queued' WHERE id = ?", String(job.workflow), String(job.title ?? ""), String(job.starter ?? ""), job.agent ? String(job.agent) : null, id);
	}
	/** Keeps what a run reports; whether a cancel was recorded. */
	report(id, r) {
		const row = this.#row(id);
		if (r.status) this.#sql.exec("UPDATE _job SET status = ? WHERE id = ?", r.status, id);
		if (r.waitsOn !== void 0) this.#sql.exec("UPDATE _job SET waits_on = ? WHERE id = ?", jobWaitsOn(r.waitsOn) ?? null, id);
		const progress = progressOf(r.progress);
		if (progress) this.#sql.exec("UPDATE _job SET done = ?, total = ? WHERE id = ?", progress.done, progress.total ?? null, id);
		if (r.log !== void 0) {
			const stamp = Number(row.stamp ?? 0) + 1;
			this.#sql.exec("UPDATE _job SET stamp = ? WHERE id = ?", stamp, id);
			this.#sql.exec("INSERT INTO _job_log (id, stamp, at, text) VALUES (?, ?, ?, ?)", id, stamp, Date.now(), String(r.log));
			this.#sql.exec("DELETE FROM _job_log WHERE id = ? AND stamp <= ?", id, stamp - JOB_LOG_LINES);
		}
		if (r.status === "complete" && r.output !== void 0) this.#sql.exec("UPDATE _job SET output = ? WHERE id = ?", JSON.stringify(r.output), id);
		if (r.error !== void 0) this.#sql.exec("UPDATE _job SET error = ? WHERE id = ?", String(r.error), id);
		return Number(row.cancelled ?? 0) === 1;
	}
	/** Records a cancel: the run's next report sees it. */
	cancel(id) {
		this.#row(id);
		this.#sql.exec("UPDATE _job SET cancelled = 1 WHERE id = ?", id);
	}
	/** The job, its log after stamp `since`. */
	read(id, since = 0) {
		this.#init();
		const row = this.#sql.exec("SELECT * FROM _job WHERE id = ?", String(id)).toArray()[0] ?? {};
		const log = this.#sql.exec("SELECT stamp, at, text FROM _job_log WHERE id = ? AND stamp > ? ORDER BY stamp", id, Number(since) || 0).toArray().map((l) => ({
			stamp: Number(l.stamp),
			at: Number(l.at),
			text: String(l.text)
		}));
		const done = num(row.done);
		const total = num(row.total);
		const output = json(row.output);
		return {
			...row.workflow ? { job: {
				workflow: String(row.workflow),
				title: String(row.title ?? ""),
				starter: String(row.starter ?? ""),
				...row.agent ? { agent: String(row.agent) } : {}
			} } : {},
			...row.status ? { status: String(row.status) } : {},
			...jobWaitsOn(row.waits_on) ? { waitsOn: jobWaitsOn(row.waits_on) } : {},
			...done !== void 0 ? { progress: {
				done,
				...total !== void 0 ? { total } : {}
			} } : {},
			log,
			stamp: Number(row.stamp ?? 0),
			...output !== void 0 ? { output } : {},
			...row.error ? { error: String(row.error) } : {},
			cancelled: Number(row.cancelled ?? 0) === 1
		};
	}
};
/** What a step whose job was cancelled before it ran (or while it ran, when it threw) stores as
* its result: the run throws `JobCancelled` there, now and when replayed. */
const CANCELLED = { "statewalker.job": "cancelled" };
const isCancelled = (v) => typeof v === "object" && v !== null && v["statewalker.job"] === "cancelled";
/** The engine's own end of a run (a run superseded, resting until its wait ends, terminated):
* not how the job ended. Across RPC its name survives only in its message (as the engine's own
* NonRetryableError check reads it). */
const isEngineAbort = (e) => e?.name === "WorkflowAbortedError" || String(e?.message).startsWith("WorkflowAbortedError");
const messageOf = (e) => String(e?.message ?? e);
/** Runs `run` as job `id`: its `job` handle (progress, log, the cancel's signal) and its steps,
* which start none once a cancel is recorded; reports how it runs and ends through `report`. */
async function jobRun(id, report, step, run) {
	const controller = new AbortController();
	const { signal } = controller;
	const send = async (r) => {
		const { cancelled } = await report(r);
		if (cancelled && !signal.aborted) controller.abort(new JobCancelled(id));
	};
	const job = {
		id,
		signal,
		progress: (p) => send({ progress: progressOf(p) ?? { done: 0 } }),
		log: (text) => send({ log: String(text) }),
		async waitOn(kind, wait) {
			const waits = jobWaitsOn(kind);
			if (!waits) throw new RangeError(`Not a person's wait: ${JSON.stringify(kind)}`);
			await send({ waitsOn: waits });
			let out;
			try {
				out = await wait();
			} catch (e) {
				if (!isEngineAbort(e)) await send({ waitsOn: null }).catch(() => {});
				throw e;
			}
			await send({ waitsOn: null });
			return out;
		}
	};
	/** Before a step: none starts once cancelled. */
	const guard = async () => {
		if (!signal.aborted) await send({});
		if (signal.aborted) throw new JobCancelled(id);
	};
	const waiting = async (wait) => {
		await guard();
		await send({ status: "waiting" });
		const out = await wait();
		await send({ status: "running" });
		return out;
	};
	const steps = {
		async do(name, a, b) {
			await guard();
			const fn = b ?? a;
			const body = async () => {
				if (signal.aborted) return CANCELLED;
				const timer = setInterval(() => void send({}).catch(() => {}), 250);
				try {
					return await fn();
				} catch (e) {
					if (signal.aborted) return CANCELLED;
					throw e;
				} finally {
					clearInterval(timer);
				}
			};
			const out = b === void 0 ? await step.do(name, body) : await step.do(name, a, body);
			if (isCancelled(out) || signal.aborted) throw new JobCancelled(id);
			return out;
		},
		sleep: (name, duration) => waiting(() => step.sleep(name, duration)),
		sleepUntil: (name, timestamp) => waiting(() => step.sleepUntil(name, timestamp)),
		waitForEvent: (name, options) => waiting(() => step.waitForEvent(name, options))
	};
	try {
		await send({ status: "running" });
		if (signal.aborted) throw new JobCancelled(id);
		const output = await run(job, steps);
		if (signal.aborted) throw new JobCancelled(id);
		await send({
			status: "complete",
			output
		});
		return output;
	} catch (e) {
		if (isEngineAbort(e)) throw e;
		if (signal.aborted || e?.name === "JobCancelled" || String(e?.message).startsWith("JobCancelled")) {
			await report({ status: "cancelled" }).catch(() => {});
			throw e;
		}
		await report({
			status: "errored",
			error: messageOf(e)
		}).catch(() => {});
		throw e;
	}
}
// ../core.app-runtime/dist/kv.js
function sqlKv(sql) {
	sql.exec("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
	return {
		get: (k) => {
			const row = sql.exec("SELECT v FROM kv WHERE k = ?", k).toArray()[0];
			return row ? JSON.parse(String(row.v)) : void 0;
		},
		put: (k, v) => {
			sql.exec("INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, JSON.stringify(v));
		},
		delete: (k) => {
			sql.exec("DELETE FROM kv WHERE k = ?", k);
		},
		list: (prefix = "") => sql.exec("SELECT k, v FROM kv WHERE k >= ? AND k < ? ORDER BY k", prefix, `${prefix}￿`).toArray().map((r) => [String(r.k), JSON.parse(String(r.v))])
	};
}
// ../core.app-runtime/dist/purge.js
function dropTables(storage) {
	const { sql } = storage;
	const tables = sql.exec("SELECT name FROM sqlite_master WHERE type = 'table'").toArray().map((r) => String(r.name)).filter((t) => !t.startsWith("sqlite_") && !t.startsWith("_cf_"));
	for (const t of tables) sql.exec(`DROP TABLE IF EXISTS "${t.replaceAll("\"", "\"\"")}"`);
}
// ../core.app-runtime/dist/fragment-cell.js
/** Who the instance serves, kept for its alarm and its purge: the app runtime, fragment and key of
* its last call. */
const SELF = "_self";
/** A keyed instance: set once it registered in its main instance. */
const REGISTERED = "_registered";
/** The main instance's registry of keyed instances: one entry per key. */
const KEYS = "_instances/";
var FragmentCell = class {
	kv;
	wakes;
	#storage;
	#catalog;
	#files = /* @__PURE__ */ new Map();
	#runtimes;
	#alarms;
	#bindings;
	#jobs;
	#fragments;
	/** Its fragment's declared state over its kv (`ctx.state`): one object while the instance is
	* awake, a new one once a purge replaced the kv, so a cache keyed by it lives as long. */
	#state;
	/** `runtimes`: the app runtimes' namespace, for the batched `access/check` (none: a check for
	* the runtime's own work allows everything, and one for a caller answers no access, #428). `alarms`: the host's timer for this instance (none:
	* `ctx.alarm` does nothing). `bindings`: the host's bindings, given to the fragments that
	* declare them (none: every declared binding is undefined). `fragments`: the host's namespace of
	* fragment instances, for keyed instances (none: a fragment reaches no other instance). */
	constructor(storage, catalog, runtimes, alarms, bindings = {}, fragments) {
		this.#fragments = fragments;
		this.#storage = storage;
		this.#catalog = catalog;
		this.#runtimes = runtimes;
		this.#alarms = alarms;
		this.#bindings = bindings;
		this.kv = sqlKv(storage.sql);
		this.#jobs = new JobStore(storage.sql);
		this.wakes = (this.kv.get("_wakes") ?? 0) + 1;
		this.kv.put("_wakes", this.wakes);
	}
	/** Runs a server method. `envelope`: who the call is for, set by the app runtime on a link only
	* the host routes (statewalker-root#722), trusted as given. */
	async invoke(appRuntime, fragmentId, method, args, envelope = { appRuntime }, key) {
		const fragment = this.#catalog.fragments.get(fragmentId);
		const fn = fragment?.server?.[method];
		if (typeof fn !== "function") throw new Error(`"${fragmentId}" has no server method "${method}"`);
		if (key !== void 0) {
			checkInstanceKey(key);
			if (!this.kv.get(REGISTERED)) {
				await this.#instance(appRuntime, fragmentId).call("instanceAdd", [
					appRuntime,
					fragmentId,
					key
				]);
				this.kv.put(REGISTERED, true);
			}
		}
		const self = this.kv.get(SELF);
		if (self?.appRuntime !== appRuntime || self.fragmentId !== fragmentId || self.key !== key) this.kv.put(SELF, {
			appRuntime,
			fragmentId,
			...key !== void 0 ? { key } : {}
		});
		const runtimes = this.#runtimes;
		const alarms = this.#alarms;
		const { workflows, ...others } = bindingsOf(fragment, this.#bindings, appRuntime);
		const callEnvelope = {
			...envelope,
			appRuntime
		};
		return fn({
			...others,
			...workflows && key === void 0 ? {
				workflows,
				jobs: this.#serverJobs(appRuntime, fragmentId, callEnvelope)
			} : {},
			state: this.#stateOf(fragmentId, fragment?.server),
			kv: this.kv,
			storage: this.#storage,
			appRuntime,
			...key !== void 0 ? { key } : {},
			instances: this.#instances(appRuntime, fragmentId, key, callEnvelope),
			envelope: callEnvelope,
			access: { check: async (uris) => !envelope.principal ? Object.fromEntries(uris.map((u) => [u, "admin"])) : runtimes ? await runtimes.getByName(appRuntime).call("accessCheck", [envelope, [...uris]]) : Object.fromEntries(uris.map((u) => [u, "hidden"])) },
			files: (spec) => this.#open(spec),
			emit: (event) => {
				runtimes?.getByName(appRuntime).call("instanceEvent", [fragmentId, event]).catch((e) => console.error(`${fragmentId}: an event to ${appRuntime} failed:`, e));
			},
			ask: async (op, args = []) => {
				if (!runtimes) throw new Error(`${fragmentId}: no app runtime to ask`);
				return runtimes.getByName(appRuntime).call("objectCall", [
					fragmentId,
					op,
					args
				]);
			},
			watch: async (spec, onChange) => watchFiles(spec, await this.#open(spec), onChange),
			alarm: {
				set: (at) => alarms?.set(at),
				delete: () => alarms?.delete()
			}
		}, ...args);
	}
	#stateOf(fragmentId, server) {
		const kept = this.#state;
		if (kept?.kv === this.kv && kept.fragmentId === fragmentId) return kept.state;
		const state = openState(this.kv, stateDeclarationOf(server));
		this.#state = {
			kv: this.kv,
			fragmentId,
			state
		};
		return state;
	}
	/** The host's stub of the fragment's instance keyed `key` (its main one without). */
	#instance(appRuntime, fragmentId, key) {
		if (!this.#fragments) throw new Error(`"${fragmentId}" reaches no other instance on this host`);
		return this.#fragments.getByName(instanceName(appRuntime, fragmentId, key));
	}
	/** `ctx.instances`: the fragment's own instances, called with `envelope`; this one directly. */
	#instances(appRuntime, fragmentId, self, envelope) {
		const remote = (key) => new Proxy({}, { get: (_, method) => (...args) => key === self ? this.invoke(appRuntime, fragmentId, String(method), args, envelope, key) : this.#instance(appRuntime, fragmentId, key).call("invoke", [
			appRuntime,
			fragmentId,
			String(method),
			args,
			envelope,
			...key !== void 0 ? [key] : []
		]) });
		return {
			main: remote(),
			get: (key) => {
				checkInstanceKey(key);
				return remote(key);
			},
			keys: async () => self === void 0 ? this.instanceKeys() : await this.#instance(appRuntime, fragmentId).call("instanceKeys", []),
			delete: async (key) => {
				checkInstanceKey(key);
				if (self === void 0) await this.instanceDelete(appRuntime, fragmentId, key);
				else await this.#instance(appRuntime, fragmentId).call("instanceDelete", [
					appRuntime,
					fragmentId,
					key
				]);
			}
		};
	}
	/** A keyed instance of this main one called for the first time: it joins the registry. */
	instanceAdd(appRuntime, fragmentId, key) {
		checkInstanceKey(key);
		if (!this.kv.get(SELF)) this.kv.put(SELF, {
			appRuntime,
			fragmentId
		});
		this.kv.put(`${KEYS}${key}`, true);
	}
	/** The keys this main instance registered, sorted. */
	instanceKeys() {
		return this.kv.list(KEYS).map(([k]) => k.slice(11)).sort();
	}
	/** Purges the instance keyed `key` and drops it from the registry. */
	async instanceDelete(appRuntime, fragmentId, key) {
		checkInstanceKey(key);
		await this.#instance(appRuntime, fragmentId, key).call("purge", []);
		this.kv.delete(`${KEYS}${key}`);
	}
	/** The fragment's Workflow `name` of app runtime `appRuntime`, its instances jobs or not. */
	#workflow(appRuntime, fragmentId, name, job = false, caller) {
		const declared = this.#catalog.fragments.get(fragmentId)?.bindings?.workflows?.some((w) => w.name === name);
		const binding = this.#bindings.workflows?.[workflowBindingOf(fragmentId, name)];
		if (!declared || !binding) throw new Error(`"${fragmentId}" has no Workflow "${name}" here`);
		return scopedWorkflow(binding, appRuntime, fragmentId, name, {
			job,
			...caller ? { caller } : {}
		});
	}
	/** `ctx.jobs`: a Workflow started as a job of the envelope's principal (and agent), recorded in
	* the app runtime's index before it starts. */
	#serverJobs(appRuntime, fragmentId, envelope) {
		return { start: async (handle, { title, params }) => {
			const name = workflowNameIn(this.#catalog.fragments.get(fragmentId) ?? {}, handle);
			const caller = envelope.principal ? {
				principal: envelope.principal,
				...envelope.agent !== void 0 ? { agent: envelope.agent } : {}
			} : void 0;
			const workflow = this.#workflow(appRuntime, fragmentId, name, true, caller);
			const id = crypto.randomUUID();
			this.#jobs.open(id, {
				workflow: name,
				title: String(title ?? ""),
				starter: envelope.principal ?? "",
				...envelope.agent !== void 0 ? { agent: envelope.agent } : {}
			});
			const index = this.#runtimes?.getByName(appRuntime);
			await index?.call("jobStarted", [fragmentId, id]);
			try {
				await workflow.create({
					id,
					params
				});
			} catch (e) {
				this.#jobs.report(id, {
					status: "errored",
					error: String(e?.message ?? e)
				});
				await index?.call("jobUpdate", [id]).catch(() => {});
				throw e;
			}
			return id;
		} };
	}
	/** A job's run reports (jobs.ts `jobRun`): kept here, its status line told to the app
	* runtime's index. Whether a cancel was recorded. */
	async jobReport(appRuntime, _fragmentId, id, report) {
		const cancelled = this.#jobs.report(id, report);
		if (report.status || report.progress || report.log !== void 0 || report.waitsOn !== void 0) await this.#runtimes?.getByName(appRuntime).call("jobUpdate", [id]).catch((e) => console.error(`Job ${id}: its index was not told:`, e));
		return { cancelled };
	}
	/** A job's run calls its fragment's runtime step `method` (`Fragment.steps`,
	* statewalker/statewalker-root#882): passed to the app runtime, which runs it as its own work.
	* Refused for a job this instance never started. */
	async jobStep(appRuntime, fragmentId, id, method, args = []) {
		if (!this.#jobs.read(id).job) throw new Error(`"${fragmentId}" started no job ${String(id)}`);
		const runtimes = this.#runtimes;
		if (!runtimes) throw new Error(`No app runtime runs the steps of job ${id}`);
		return runtimes.getByName(appRuntime).call("jobStep", [
			fragmentId,
			id,
			method,
			Array.isArray(args) ? args : []
		]);
	}
	/** A job as kept here (its log after stamp `since`), with its instance's status from the engine
	* when `engine` (none where the host runs no Workflows, or it has gone). The engine is asked
	* first and the record read after: a run reports its end before it returns, so an engine that
	* says it ended means the record holds every report of its run (statewalker-platform#450). */
	async jobRead(appRuntime, fragmentId, workflow, id, since = 0, engine = false) {
		if (!engine) return this.#jobs.read(id, since);
		let status;
		try {
			status = await (await this.#workflow(appRuntime, fragmentId, workflow).get(id)).status();
		} catch {}
		const record = this.#jobs.read(id, since);
		return status ? {
			...record,
			engine: status
		} : record;
	}
	/** Records a cancel of job `id`; a job that waits (queued, sleeping, for an event, paused) is
	* terminated at once: "cancelled". A running one learns it at its next report: "cancelling".
	* `waiting`: its run reported it waits (the index's status), for an engine that reports a
	* sleeping instance as running (Miniflare's, under `wrangler dev`). */
	async jobCancel(appRuntime, fragmentId, workflow, id, waiting = false) {
		this.#jobs.cancel(id);
		const instance = await this.#workflow(appRuntime, fragmentId, workflow).get(id);
		const { status } = await instance.status();
		if ([
			"complete",
			"errored",
			"terminated"
		].includes(status)) return "ended";
		if (status === "running" && !waiting) return "cancelling";
		await instance.terminate();
		this.#jobs.report(id, { status: "cancelled" });
		return "cancelled";
	}
	/** The host's alarm came: runs the fragment's server method `alarm` for the app runtime of the
	* instance's last call, as the runtime's own work. Nothing when it was never called or the
	* fragment has no such method. */
	async alarm() {
		const self = this.kv.get(SELF);
		if (!self) return;
		if (typeof (this.#catalog.fragments.get(self.fragmentId)?.server)?.["alarm"] !== "function") return;
		await this.invoke(self.appRuntime, self.fragmentId, ALARM, [], void 0, self.key);
	}
	#open(spec) {
		const key = JSON.stringify(spec);
		let opened = this.#files.get(key);
		if (!opened) {
			opened = openFiles(spec, { storage: this.#storage });
			opened.catch(() => this.#files.delete(key));
			this.#files.set(key, opened);
		}
		return opened;
	}
	/** Deletes everything this instance stores: its kv and every storage it holds (its app
	* runtime's removal window closed, statewalker-root#741), and first every keyed instance it
	* registered, each dropped from the registry once purged, so a failure leaves the rest listed
	* for a retry. It reads as never used after. */
	async purge() {
		const self = this.kv.get(SELF);
		for (const key of this.instanceKeys()) {
			if (self) await this.#instance(self.appRuntime, self.fragmentId, key).call("purge", []);
			this.kv.delete(`${KEYS}${key}`);
		}
		this.#files.clear();
		dropTables(this.#storage);
		this.kv = sqlKv(this.#storage.sql);
		this.#jobs = new JobStore(this.#storage.sql);
	}
	stats() {
		return {
			wakes: this.wakes,
			keys: this.kv.list().map(([k]) => k)
		};
	}
	/** Everything in its kv and the tables beside it (the `sqlite` storages' files), as the host's
	* disk holds them (debug: the checks that no secret is kept). */
	dump() {
		const { sql } = this.#storage;
		const tables = sql.exec("SELECT name FROM sqlite_master WHERE type = 'table'").toArray().map((r) => String(r.name));
		return Object.fromEntries(tables.map((t) => [t, sql.exec(`SELECT * FROM "${t}"`).toArray().map((row) => Object.values(row).map((v) => v instanceof Uint8Array ? `<${v.length} bytes>` : v))]));
	}
};
// ../core.app-runtime/dist/rpc.js
const METHODS = {
	runtime: {
		edge: ["entry", "admit"],
		public: [
			"run",
			"attach",
			"describe",
			"commands",
			"tools",
			"tool",
			"httpCommand",
			"httpRoute",
			"forward",
			"openapi",
			"card",
			"clientModules",
			"create",
			"install",
			"remove",
			"upgrade",
			"removeRuntime",
			"restoreRuntime",
			"exportRuntime",
			"importRuntime",
			"share",
			"revoke",
			"setRules",
			"consent",
			"readContent",
			"writeContent"
		],
		internal: [
			"alarm",
			"accessCheck",
			"instanceEvent",
			"objectCall",
			"jobStarted",
			"jobUpdate",
			"jobStep"
		],
		debug: [
			"call",
			"open",
			"adapters",
			"setting",
			"setSetting",
			"views",
			"dump",
			"audit"
		]
	},
	fragment: {
		edge: [],
		public: [],
		internal: [
			"invoke",
			"purge",
			"alarm",
			"jobReport",
			"jobRead",
			"jobCancel",
			"jobStep",
			"instanceAdd",
			"instanceKeys",
			"instanceDelete"
		],
		debug: ["stats", "dump"]
	},
	profile: {
		edge: [],
		public: [],
		internal: [
			"runtimes",
			"listRuntime",
			"unlistRuntime",
			"getSetting",
			"setSetting",
			"vaultHeader",
			"vaultCreate",
			"vaultPut",
			"vaultGet",
			"vaultDelete",
			"vaultKeys"
		],
		debug: ["settings", "dump"]
	}
};
const listed = (kind, list, method) => METHODS[kind][list].includes(method);
/** Runs `method` of a cell if its kind answers it; throws otherwise. */
function dispatch(kind, cell, method, args) {
	const answered = Object.keys(METHODS[kind]).some((list) => listed(kind, list, method));
	const fn = cell[method];
	if (!answered || typeof fn !== "function") throw new Error(`No method "${method}" on a ${kind}`);
	return fn.apply(cell, args);
}
// ../core.app-runtime/dist/workflows.js
/** Runs fragment Workflow `event`'s run: the class its fragment declares for it. `ctx` is the
* host's entrypoint context; `fragments`, the host's namespace of fragment instances. */
async function runFragmentWorkflow(catalog, fragments, ctx, event, step, expected) {
	const opened = await openWorkflowEvent(event);
	if (!opened) throw new Error(`Instance ${event.instanceId} is not a fragment's Workflow`);
	const { fragment, workflow, appRuntime } = opened;
	if (expected && (expected.fragment !== fragment || expected.name !== workflow)) throw new Error(`Instance ${event.instanceId} is not one of ${expected.fragment}/${expected.name}`);
	const declared = catalog.fragments.get(fragment)?.bindings?.workflows?.find((w) => w.name === workflow);
	if (!declared) throw new Error(`"${fragment}" declares no Workflow "${workflow}"`);
	const instance = fragments.getByName(`${appRuntime}/${fragment}`);
	const envelope = opened.job && opened.caller ? {
		appRuntime,
		...opened.caller
	} : void 0;
	const env = {
		appRuntime,
		server: (method, ...args) => instance.call("invoke", [
			appRuntime,
			fragment,
			method,
			args,
			...envelope ? [envelope] : []
		])
	};
	const Flow = declared.class;
	if (!opened.job) return new Flow(ctx, env).run(opened.event, step);
	const id = opened.event.instanceId;
	const report = (r) => instance.call("jobReport", [
		appRuntime,
		fragment,
		id,
		r
	]);
	const runtime = (method, ...args) => instance.call("jobStep", [
		appRuntime,
		fragment,
		id,
		method,
		args
	]);
	return jobRun(id, report, step, (job, steps) => new Flow(ctx, {
		...env,
		job,
		runtime
	}).run(opened.event, steps));
}
/** The entrypoint classes of the catalog's Workflows, by `workflowClassOf` name: each extends
* `Base` and runs its Workflow's instances (`runFragmentWorkflow`), its server methods on the
* fragment instances `fragmentsOf(env)` reaches. */
function fragmentWorkflowClasses(catalog, Base, fragmentsOf) {
	const out = {};
	for (const w of workflowsOf(catalog)) {
		const expected = {
			fragment: w.fragment,
			name: w.name
		};
		const Flow = class extends Base {
			run(event, step) {
				const self = this;
				return runFragmentWorkflow(catalog, fragmentsOf(self.env), self.ctx, event, step, expected);
			}
		};
		Object.defineProperty(Flow, "name", { value: w.className });
		out[w.className] = Flow;
	}
	return out;
}
/** The catalog's Workflow bindings a Worker's `env` holds, by binding: what its fragment cells give
* the fragments that declare them (core.kernel `bindingsOf`). */
function workflowBindings(catalog, env) {
	const bound = env;
	const out = {};
	for (const w of workflowsOf(catalog)) {
		const binding = bound[w.binding];
		if (binding) out[w.binding] = binding;
	}
	return out;
}
// ../core.host.workerd/dist/worker.js
/** The alarm port of the object `ctx`, by `options` (worker.ts, fragment-worker.ts). */
function alarmPortOf(ctx, env, kind, options) {
	return options.alarms?.({
		ctx,
		env,
		kind
	}) ?? {
		set: (at) => void ctx.storage.setAlarm(at),
		delete: () => void ctx.storage.deleteAlarm()
	};
}
// ../core.host.workerd/dist/fragment-worker.js
/** The app runtimes as the instance asks them (its access checks, its events): over the binding
* back to the runtime's Worker; none without it, and the instance's checks then answer no
* access for a caller (fragment-cell.ts). */
const runtimesOver = (service) => service && { getByName: (name) => ({
	call: (method, args) => service.call(name, method, args),
	fetch: async () => new Response("Not found", { status: 404 })
}) };
function fragmentWorker(fragment, options = {}) {
	const catalog = newCatalog([], [fragment]);
	class FragmentDO extends DurableObject {
		cell = new FragmentCell(this.ctx.storage, catalog, runtimesOver(this.env.RUNTIME_SERVICE), alarmPortOf(this.ctx, this.env, "fragment", options), {
			loader: this.env.LOADER,
			workflows: workflowBindings(catalog, this.env),
			objects: objectBindings(catalog, this.env)
		}, this.env.INSTANCE);
		call(method, args = []) {
			return dispatch("fragment", this.cell, method, args);
		}
		/** The Durable Object's alarm: the instance's own (`ctx.alarm`, fragment-cell.ts). */
		alarm() {
			return this.cell.alarm();
		}
	}
	const PINNED = [
		"invoke",
		"jobReport",
		"jobRead",
		"jobCancel",
		"jobStep",
		"instanceAdd",
		"instanceDelete"
	];
	class FragmentEntrypoint extends WorkerEntrypoint {
		async call(name, method, args = []) {
			const runtime = runtimeOf(name, fragment.id);
			if (!runtime) throw new Error(`"${name}" is not an instance of "${fragment.id}"`);
			const key = instanceOf(name)?.key;
			const sent = PINNED.includes(method) ? [
				runtime,
				fragment.id,
				...args.slice(2)
			] : args;
			if (method === "invoke") {
				sent.length = Math.min(sent.length, 5);
				if (key !== void 0) sent.push(...Array(5 - sent.length).fill(void 0), key);
			}
			return this.env.INSTANCE.getByName(name).call(method, sent);
		}
		/** No route: instances are reached only through the app runtime's binding. */
		fetch() {
			return new Response("Not found", { status: 404 });
		}
	}
	return {
		FragmentDO,
		FragmentEntrypoint,
		workflows: fragmentWorkflowClasses(catalog, WorkflowEntrypoint, (env) => env.INSTANCE)
	};
}
const { FragmentDO, FragmentEntrypoint } = fragmentWorker(withServer(fragment_default, server));
var entry_default = { fetch: () => new Response("Not found", { status: 404 }) };
export { FragmentDO, FragmentEntrypoint, entry_default as default };
