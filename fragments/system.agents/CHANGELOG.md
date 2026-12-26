# @statewalker/system.agents

## 0.1.0

### Minor Changes

- b4bc121: A chat's view has a Stop button while a turn runs. It stops that chat's turn alone, through the new command `StopSession`: `StopTurn` and the `Agents` adapter's `stop` take an optional `thread`, without which they stop the member's latest turn, as before. The icon `square` joins the kit's.
- aae07d5: First release of the platform's packages on npm (statewalker/statewalker-root#952): the core packages (`core.sdk`, `core.host` and its three hosts, `core.shell.browser`, `core.ui.view-shadcn`), the application builder for Node (`devkit.app.node`) and the `system.*` fragments, enough for an application to build and boot from npm.
- 32400f6: system.agents gives a `Model` adapter: one-shot requests of the owner's model through the harness's
  model gateway (statewalker/statewalker-root#944). The wiki's ask and fsm-process's agent states use
  it in place of org.statewalker.model-proxy: an application lists system.agents, and the owner
  chooses the model in its settings and keeps the key in her vault (`SetProviderKey`).

### Patch Changes

- Updated dependencies [e22d5d6]
- Updated dependencies [3c1419c]
- Updated dependencies [6f04cf7]
- Updated dependencies [406e42d]
- Updated dependencies [bdc3bec]
- Updated dependencies [d9eca5b]
- Updated dependencies [d051be3]
- Updated dependencies [9e99dc2]
- Updated dependencies [a392c9d]
- Updated dependencies [c290766]
- Updated dependencies [4eb4072]
- Updated dependencies [5506334]
- Updated dependencies [2644e21]
- Updated dependencies [aae07d5]
- Updated dependencies [c9df45d]
- Updated dependencies [6b517ba]
- Updated dependencies [a21c2b1]
- Updated dependencies [2d3f975]
- Updated dependencies [b5dad27]
- Updated dependencies [297444f]
- Updated dependencies [70cf1f6]
- Updated dependencies [c77dda1]
- Updated dependencies [020efa4]
- Updated dependencies [a8e8031]
- Updated dependencies [0ac8fc1]
- Updated dependencies [e47e504]
- Updated dependencies [2046585]
- Updated dependencies [41c9fb1]
- Updated dependencies [78b2326]
- Updated dependencies [0c50753]
- Updated dependencies [3a70700]
- Updated dependencies [315dd96]
- Updated dependencies [6342ebe]
- Updated dependencies [36505e5]
- Updated dependencies [56dd0c8]
- Updated dependencies [6af4e94]
- Updated dependencies [447ada6]
- Updated dependencies [5df17aa]
- Updated dependencies [5a414ad]
- Updated dependencies [f53d52a]
- Updated dependencies [0322780]
- Updated dependencies [ded7ce3]
- Updated dependencies [297444f]
- Updated dependencies [e76cd4f]
- Updated dependencies [06b3ece]
- Updated dependencies [447d8b1]
- Updated dependencies [6b199ad]
- Updated dependencies [89a7782]
- Updated dependencies [6b9901d]
- Updated dependencies [ff959f3]
- Updated dependencies [7f1f769]
  - @statewalker/core.sdk@0.1.0
  - @statewalker/system.files@0.1.0
