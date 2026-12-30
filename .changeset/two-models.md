---
"@statewalker/system.agents": minor
---

The owner may choose a fast model beside the strong one (`system.agents/fast-model`), for many small requests; the helper that chooses commands uses it. `Model.step` takes which of the two (`use`) and how long the answer may be (`maxTokens`), and says when an answer was cut off (`cut`). `askData` (`@statewalker/system.agents/data`) asks the model for data of a schema.
