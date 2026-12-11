| Runtime | Sleep | Variant | Reactivated | Wake ms (calls) | First request ms | Calls by first read |
|---|---|---|---|---|---|---|
| workerd | idle | A stub | yes | 3 (2) | 9 | 4 |
| workerd | idle | B stub | yes | 0 (0) | 9 | 2 |
| workerd | idle | A service | yes | 3 (2) | 7 | 4 |
| workerd | idle | B service | yes | 0 (0) | 8 | 2 |
| workerd | idle | A facet | yes | 3 (2) | 6 | 4 |
| workerd | idle | B facet | yes | 0 (0) | 5 | 2 |
| workerd | idle | A loader | yes | 4 (2) | 8 | 4 |
| workerd | idle | B loader | yes | 0 (0) | 6 | 2 |
| workerd | restart | A stub | yes | 4 (2) | 10 | 4 |
| workerd | restart | B stub | yes | 0 (0) | 11 | 2 |
| workerd | restart | A service | yes | 4 (2) | 11 | 4 |
| workerd | restart | B service | yes | 0 (0) | 7 | 2 |
| workerd | restart | A facet | yes | 4 (2) | 7 | 4 |
| workerd | restart | B facet | yes | 1 (0) | 7 | 2 |
| workerd | restart | A loader | yes | 15 (2) | 22 | 4 |
| workerd | restart | B loader | yes | 0 (0) | 7 | 2 |
| CellB Node | idle | A stub | yes | 2 (2) | 7 | 4 |
| CellB Node | idle | B stub | yes | 0 (0) | 5 | 2 |
| CellB Node | idle | A service | yes | 2 (2) | 8 | 4 |
| CellB Node | idle | B service | yes | 0 (0) | 4 | 2 |
| CellB Node | idle | A facet | yes | 0 (2) | 6 | 4 |
| CellB Node | idle | B facet | yes | 0 (0) | 3 | 2 |
| CellB Node | idle | A loader | yes | 4 (2) | 10 | 4 |
| CellB Node | idle | B loader | yes | 0 (0) | 3 | 2 |
| CellB Node | restart | A stub | yes | 4 (2) | 17 | 4 |
| CellB Node | restart | B stub | yes | 0 (0) | 6 | 2 |
| CellB Node | restart | A service | yes | 21 (2) | 24 | 4 |
| CellB Node | restart | B service | yes | 0 (0) | 5 | 2 |
| CellB Node | restart | A facet | yes | 3 (2) | 7 | 4 |
| CellB Node | restart | B facet | yes | 0 (0) | 6 | 2 |
| CellB Node | restart | A loader | **woke, data lost** | 244 (2) | 252 | 4 |
| CellB Node | restart | B loader | **woke, data lost** | 0 (0) | 15 | 2 |
| CellB Bun | idle | A stub | yes | 2 (2) | 10 | 4 |
| CellB Bun | idle | B stub | yes | 1 (0) | 6 | 2 |
| CellB Bun | idle | A service | yes | 2 (2) | 8 | 4 |
| CellB Bun | idle | B service | yes | 0 (0) | 5 | 2 |
| CellB Bun | idle | A facet | yes | 0 (2) | 4 | 4 |
| CellB Bun | idle | B facet | yes | 0 (0) | 4 | 2 |
| CellB Bun | idle | A loader | yes | 5 (2) | 10 | 4 |
| CellB Bun | idle | B loader | yes | 1 (0) | 6 | 2 |
| CellB Bun | restart | A stub | yes | 7 (2) | 25 | 4 |
| CellB Bun | restart | B stub | yes | 0 (0) | 8 | 2 |
| CellB Bun | restart | A service | yes | 6 (2) | 12 | 4 |
| CellB Bun | restart | B service | yes | 0 (0) | 7 | 2 |
| CellB Bun | restart | A facet | yes | 4 (2) | 9 | 4 |
| CellB Bun | restart | B facet | yes | 0 (0) | 6 | 2 |
| CellB Bun | restart | A loader | **woke, data lost** | 228 (2) | 237 | 4 |
| CellB Bun | restart | B loader | **woke, data lost** | 0 (0) | 16 | 2 |
| CellB browser | idle | A stub | yes | 17 (2) | 39 | 4 |
| CellB browser | idle | B stub | yes | 0 (0) | 28 | 2 |
| CellB browser | idle | A facet | yes | 1 (2) | 15 | 4 |
| CellB browser | idle | B facet | yes | 0 (0) | 20 | 2 |
| CellB browser | idle | A loader | yes | 6 (2) | 23 | 4 |
| CellB browser | idle | B loader | yes | 0 (0) | 16 | 2 |
| CellB browser | restart | A stub | yes | 34 (2) | 70 | 4 |
| CellB browser | restart | B stub | yes | 0 (0) | 63 | 2 |
| CellB browser | restart | A facet | yes | 27 (2) | 53 | 4 |
| CellB browser | restart | B facet | yes | 0 (0) | 49 | 2 |
| CellB browser | restart | A loader | yes | 382 (2) | 411 | 4 |
| CellB browser | restart | B loader | yes | 0 (0) | 63 | 2 |
| CellB browser fragment host | reload | A service | yes | 35 (2) | 535 | 4 |
| CellB browser fragment host | reload | B service | yes | 0 (0) | 56 | 2 |
| CellB browser fragment host | reload | A stub | yes | 27 (2) | 58 | 4 |

workerd: workerd workerd 2026-12-09; host {}; client {"read":["Notes","Todo","Done"],"readAfterWrite":["Edited in the browser"],"html":"<h1>Edited in the browser</h1><p>from the client page</p>"}
  p1_holdStub: {"ok":true,"value":{"fragment":"org.example.files","name":"wd-probe1-pxa5/org.example.files","instanceNo":20,"wakes":1}}
  p2_holdRpcTarget: {"ok":true,"value":{"fragment":"org.example.files","name":"wd-probe2-pxa5/org.example.files","instanceNo":21,"wakes":1}}
  p3_controlTouch: {"fragment":"org.example.files","name":"wd-probe3-pxa5/org.example.files","instanceNo":22,"wakes":1}
  p1_heldStubCallAfterIdle: {"ok":true,"value":{"fragment":"org.example.files","name":"wd-probe1-pxa5/org.example.files","instanceNo":23,"wakes":2}}
  p2_rpcTargetCallAfterIdle: {"ok":true,"value":{"fragment":"org.example.files","name":"wd-probe2-pxa5/org.example.files","instanceNo":21,"wakes":1}}
  p3_controlAfterIdle: {"fragment":"org.example.files","name":"wd-probe3-pxa5/org.example.files","instanceNo":24,"wakes":2}
  p4_holdStub: {"ok":true,"value":{"fragment":"org.example.files","name":"wd-probe4-pxa5/org.example.files","instanceNo":26,"wakes":1}}
  p4_holdRpcTarget: {"ok":true,"value":{"fragment":"org.example.files","name":"wd-probe4-pxa5/org.example.files","instanceNo":26,"wakes":1}}
  p4_abortFragment: {"ok":false,"error":"Error: Error: probe: abort"}
  p4_fragmentAfterAbort: {"fragment":"org.example.files","name":"wd-probe4-pxa5/org.example.files","instanceNo":27,"wakes":2}
  p4_heldStubCallAfterAbort: {"ok":false,"error":"Error: Error: probe: abort"}
  p4_heldStubCallAgain: {"ok":false,"error":"Error: Error: probe: abort"}
  p4_rpcTargetCallAfterAbort: {"ok":false,"error":"Error: The execution context which hosts this callback is no longer running."}
  p5_giveCallback: {"ok":true,"value":true}
  p5_callbackWhileAlive: {"calledBack":true,"configInstanceNo":28}
  p5_abortConfig: {"error":"500 Internal Server Error"}
  p5_callbackAfterConfigAbort: {"error":"Error: The execution context which hosts this callback is no longer running."}
  p5_configAfterAbort: {"instanceNo":30,"wakes":2}
  storeStub: {"ok":false,"error":"DataCloneError: ServiceStub cannot be serialized in this context."}
  storeExportsHandle: {"ok":false,"error":"DataCloneError: ServiceStub cannot be serialized in this context."}
  serviceReturnsStub: {"ok":true,"value":{"fragment":"org.example.files","name":"wd-probe1-pxa5/org.example.files","instanceNo":3,"wakes":1}}
  serviceTakesCallback: {"ok":true,"value":true}
  hostAfterProbes: {"error":"404 not found"}

CellB Node: CellB 0.24.2 on node v22.23.5; host {"startMs":84,"slept":0,"unhandled":[],"unsupported":{"org.example.app":[],"org.example.files":[],"org.example.markdown":[]}}; client {"read":["Notes","Todo","Done"],"readAfterWrite":["Edited in the browser"],"html":"<h1>Edited in the browser</h1><p>from the client page</p>"}
  p1_holdStub: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-node-probe1-kz2o/org.example.files","instanceNo":20,"wakes":1}}
  p2_holdRpcTarget: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-node-probe2-kz2o/org.example.files","instanceNo":21,"wakes":1}}
  p3_controlTouch: {"fragment":"org.example.files","name":"cb-node-probe3-kz2o/org.example.files","instanceNo":22,"wakes":1}
  p1_heldStubCallAfterIdle: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-node-probe1-kz2o/org.example.files","instanceNo":23,"wakes":2}}
  p2_rpcTargetCallAfterIdle: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-node-probe2-kz2o/org.example.files","instanceNo":21,"wakes":1}}
  p3_controlAfterIdle: {"fragment":"org.example.files","name":"cb-node-probe3-kz2o/org.example.files","instanceNo":24,"wakes":2}
  p4_holdStub: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-node-probe4-kz2o/org.example.files","instanceNo":26,"wakes":1}}
  p4_holdRpcTarget: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-node-probe4-kz2o/org.example.files","instanceNo":26,"wakes":1}}
  p4_abortFragment: {"ok":false,"error":"Error: probe: abort"}
  p4_fragmentAfterAbort: {"fragment":"org.example.files","name":"cb-node-probe4-kz2o/org.example.files","instanceNo":27,"wakes":2}
  p4_heldStubCallAfterAbort: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-node-probe4-kz2o/org.example.files","instanceNo":27,"wakes":2}}
  p4_heldStubCallAgain: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-node-probe4-kz2o/org.example.files","instanceNo":27,"wakes":2}}
  p4_rpcTargetCallAfterAbort: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-node-probe4-kz2o/org.example.files","instanceNo":26,"wakes":1}}
  p5_giveCallback: {"ok":true,"value":true}
  p5_callbackWhileAlive: {"calledBack":true,"configInstanceNo":28}
  p5_abortConfig: {"error":"Error: probe: abort\n    at #probe (file:///tmp/cells-worker-lioseD/worker.mjs:504:24)\n    at RuntimeConfig.fetch (file:///tmp/cells-worker-lioseD/wo
  p5_callbackAfterConfigAbort: {"calledBack":true,"configInstanceNo":28}
  p5_configAfterAbort: {"instanceNo":30,"wakes":2}
  storeStub: {"ok":false,"error":"DataCloneError: Only ctx.exports.<name>({ props }) stubs and class handles can be stored."}
  storeExportsHandle: {"ok":true,"value":{"stored":true,"typeofBack":"object"}}
  serviceReturnsStub: {"ok":false,"error":"DataCloneError: services[FILES_SVC] → \"org.example.files\" FragmentApi.stub(): the result is a stub; only structured-cloneable values and 
  serviceTakesCallback: {"ok":false,"error":"DataCloneError: services[FILES_SVC] → \"org.example.files\" FragmentApi.remember(): the arguments[1] is a function; only structured-cloneab
  hostAfterProbes: {"startMs":66,"slept":19,"unhandled":[],"unsupported":{"org.example.app":[],"org.example.files":[],"org.example.markdown":[]}}

CellB Bun: CellB 0.24.2 on bun 1.4.4; host {"startMs":86,"slept":0,"unhandled":[],"unsupported":{"org.example.app":[],"org.example.files":[],"org.example.markdown":[]}}; client {"read":["Notes","Todo","Done"],"readAfterWrite":["Edited in the browser"],"html":"<h1>Edited in the browser</h1><p>from the client page</p>"}
  p1_holdStub: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-bun-probe1-w9ih/org.example.files","instanceNo":20,"wakes":1}}
  p2_holdRpcTarget: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-bun-probe2-w9ih/org.example.files","instanceNo":21,"wakes":1}}
  p3_controlTouch: {"fragment":"org.example.files","name":"cb-bun-probe3-w9ih/org.example.files","instanceNo":22,"wakes":1}
  p1_heldStubCallAfterIdle: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-bun-probe1-w9ih/org.example.files","instanceNo":23,"wakes":2}}
  p2_rpcTargetCallAfterIdle: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-bun-probe2-w9ih/org.example.files","instanceNo":21,"wakes":1}}
  p3_controlAfterIdle: {"fragment":"org.example.files","name":"cb-bun-probe3-w9ih/org.example.files","instanceNo":24,"wakes":2}
  p4_holdStub: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-bun-probe4-w9ih/org.example.files","instanceNo":26,"wakes":1}}
  p4_holdRpcTarget: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-bun-probe4-w9ih/org.example.files","instanceNo":26,"wakes":1}}
  p4_abortFragment: {"ok":false,"error":"Error: probe: abort"}
  p4_fragmentAfterAbort: {"fragment":"org.example.files","name":"cb-bun-probe4-w9ih/org.example.files","instanceNo":27,"wakes":2}
  p4_heldStubCallAfterAbort: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-bun-probe4-w9ih/org.example.files","instanceNo":27,"wakes":2}}
  p4_heldStubCallAgain: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-bun-probe4-w9ih/org.example.files","instanceNo":27,"wakes":2}}
  p4_rpcTargetCallAfterAbort: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-bun-probe4-w9ih/org.example.files","instanceNo":26,"wakes":1}}
  p5_giveCallback: {"ok":true,"value":true}
  p5_callbackWhileAlive: {"calledBack":true,"configInstanceNo":28}
  p5_abortConfig: {"error":"Error: probe: abort\n    at #probe (/tmp/cells-worker-pPqKQ7/worker.mjs:504:28)\n    at fetch (/tmp/cells-worker-pPqKQ7/worker.mjs:466:76)\n    at <an
  p5_callbackAfterConfigAbort: {"calledBack":true,"configInstanceNo":28}
  p5_configAfterAbort: {"instanceNo":30,"wakes":2}
  storeStub: {"ok":false,"error":"DataCloneError: Only ctx.exports.<name>({ props }) stubs and class handles can be stored."}
  storeExportsHandle: {"ok":true,"value":{"stored":true,"typeofBack":"object"}}
  serviceReturnsStub: {"ok":false,"error":"DataCloneError: services[FILES_SVC] → \"org.example.files\" FragmentApi.stub(): the result is a stub; only structured-cloneable values and 
  serviceTakesCallback: {"ok":false,"error":"DataCloneError: services[FILES_SVC] → \"org.example.files\" FragmentApi.remember(): the arguments[1] is a function; only structured-cloneab
  hostAfterProbes: {"startMs":74,"slept":19,"unhandled":[],"unsupported":{"org.example.app":[],"org.example.files":[],"org.example.markdown":[]}}

CellB browser: CellB 0.24.2 in Chromium 158.0.8127.88; host {"reloadToReadyMs":439,"host":{"loadMs":326,"unsupported":["services[FILES_SVC] → \"org.example.files\" (only this script's own entrypoints)","services[MARKDOWN_SVC] → \"org.example.markdown\" (only t; client {"read":["Notes","Todo","Done"],"readAfterWrite":["Edited in the browser"],"html":"<h1>Edited in the browser</h1><p>from the client page</p>"}
  p1_holdStub: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-browser-probe1-vxwa/org.example.files","instanceNo":18,"wakes":1}}
  p2_holdRpcTarget: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-browser-probe2-vxwa/org.example.files","instanceNo":19,"wakes":1}}
  p3_controlTouch: {"fragment":"org.example.files","name":"cb-browser-probe3-vxwa/org.example.files","instanceNo":20,"wakes":1}
  p1_heldStubCallAfterIdle: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-browser-probe1-vxwa/org.example.files","instanceNo":21,"wakes":2}}
  p2_rpcTargetCallAfterIdle: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-browser-probe2-vxwa/org.example.files","instanceNo":19,"wakes":1}}
  p3_controlAfterIdle: {"fragment":"org.example.files","name":"cb-browser-probe3-vxwa/org.example.files","instanceNo":22,"wakes":2}
  p4_holdStub: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-browser-probe4-vxwa/org.example.files","instanceNo":24,"wakes":1}}
  p4_holdRpcTarget: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-browser-probe4-vxwa/org.example.files","instanceNo":24,"wakes":1}}
  p4_abortFragment: {"ok":false,"error":"Error: probe: abort"}
  p4_fragmentAfterAbort: {"fragment":"org.example.files","name":"cb-browser-probe4-vxwa/org.example.files","instanceNo":25,"wakes":2}
  p4_heldStubCallAfterAbort: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-browser-probe4-vxwa/org.example.files","instanceNo":25,"wakes":2}}
  p4_heldStubCallAgain: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-browser-probe4-vxwa/org.example.files","instanceNo":25,"wakes":2}}
  p4_rpcTargetCallAfterAbort: {"ok":true,"value":{"fragment":"org.example.files","name":"cb-browser-probe4-vxwa/org.example.files","instanceNo":24,"wakes":1}}
  p5_giveCallback: {"ok":true,"value":true}
  p5_callbackWhileAlive: {"calledBack":true,"configInstanceNo":26}
  p5_abortConfig: {"error":"Error: probe: abort\n    at #probe (blob:http://127.0.0.1:8798/0fa55c60-aab2-451e-87e8-00bb258bb105:561:24)\n    at RuntimeConfig.fetch (blob:http://1
  p5_callbackAfterConfigAbort: {"calledBack":true,"configInstanceNo":26}
  p5_configAfterAbort: {"instanceNo":28,"wakes":2}
  storeStub: {"ok":false,"error":"DataCloneError: Only ctx.exports.<name>({ props }) stubs and class handles can be stored."}
  storeExportsHandle: {"ok":true,"value":{"stored":true,"typeofBack":"object"}}
  serviceReturnsStub: {"ok":false,"error":"TypeError: Cannot read properties of undefined (reading 'stub')"}
  serviceTakesCallback: {"ok":false,"error":"TypeError: Cannot read properties of undefined (reading 'remember')"}
  hostAfterProbes: {"loadMs":303,"unsupported":["services[FILES_SVC] → \"org.example.files\" (only this script's own entrypoints)","services[MARKDOWN_SVC] → \"org.example.markdown

CellB browser fragment host: CellB fragment host in Chromium 158.0.8127.88; host {"reloadToReadyMs":373,"loadMs":342,"unsupported":{"org.example.app":[],"org.example.files":[],"org.example.markdown":[]}}; client ""
