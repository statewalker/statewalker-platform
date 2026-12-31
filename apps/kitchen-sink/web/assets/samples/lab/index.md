# Weather in Paris

The warmest month has ${d3.max(year, (d) => d.high)} °C: see [all the months](details/months.md).

```js
import { celsius } from "./lib/units.ts";
const year = await FileAttachment("data/paris.csv").csv({ typed: true });
const above = view(Inputs.range([0, 25], { step: 1, value: 10, label: "Warmer than, °C" }));
```

## By month

```js echo
Plot.plot({
  y: { grid: true, label: "°C" },
  x: { domain: year.map((d) => d.month), label: null },
  marks: [
    Plot.barY(year, { x: "month", y: "high", fill: (d) => (d.high > above ? "high" : "low") }),
    Plot.ruleY([above]),
  ],
})
```

${year.filter((d) => d.high > above).length} months are warmer than ${celsius(above)}.
