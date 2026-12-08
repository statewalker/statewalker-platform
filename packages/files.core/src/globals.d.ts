// The one platform API the package uses beyond ECMAScript: base64 (`btoa`/`atob`), present in
// browsers, workers and Node alike. Declared here because the package compiles without the DOM
// library and without Node's types, so no other DOM or Node API can creep in.
declare function btoa(data: string): string;
declare function atob(data: string): string;
declare const console: { warn(...data: unknown[]): void; error(...data: unknown[]): void };
