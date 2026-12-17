Classify the issue in the `issue` variable. Its severity is `high` when customers lose money or
cannot log in, otherwise `low`. Its component is one of `billing`, `search`, `login`.

When the report does not say which component, call the `ask` tool once with the message "Which
component is affected?" and the schema
`{"type":"object","properties":{"component":{"type":"string","enum":["billing","search","login"]}},"required":["component"]}`.
