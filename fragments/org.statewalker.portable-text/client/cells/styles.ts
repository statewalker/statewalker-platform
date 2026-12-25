// How results look: Observable's inputs and inspected values, in the note's own font and colour.

export const styles = `
html { background: transparent; }
body { margin: 0; padding: 1px 0; display: flow-root; line-height: 1.5; overflow-wrap: anywhere; }
body > div { max-width: 100%; overflow-x: auto; }
svg, img, canvas { max-width: 100%; }
a { color: inherit; }
h1, h2, h3, h4, p { margin: 0 0 0.4em; }
.observablehq--inspect, .observablehq--error { font: 0.85em/1.5 ui-monospace, monospace; white-space: pre-wrap; }
.observablehq--error { color: light-dark(#b42318, #ff9a8f); }
form[class*="inputs-"] { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; margin: 0; min-height: 26px; font: inherit; }
form[class*="inputs-"] > label { min-width: 7em; }
form[class*="inputs-"] input, form[class*="inputs-"] select, form[class*="inputs-"] button, form[class*="inputs-"] textarea { font: inherit; }
form[class*="inputs-"] input[type="number"] { width: 5.5em; }
form[class*="inputs-"] input[type="range"] { width: 12em; accent-color: currentColor; }
form[class*="inputs-"] div { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; }
form[class*="inputs-"] table { width: 100%; border-collapse: collapse; }
form[class*="inputs-"] :is(th, td) { padding: 2px 8px 2px 0; text-align: start; border-bottom: 1px solid color-mix(in srgb, currentColor 15%, transparent); }
table { border-collapse: collapse; }
`;
