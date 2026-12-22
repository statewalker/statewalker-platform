// A2UI's Image on the page: shown at its natural size, scaled down only to fit its panel, never
// stretched to the Column's width (statewalker-platform#360).

import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { pageRegistry } from "../../src/index.js";

const context = { run: async () => undefined, content: {} } as never;

it("draws an Image in a box that does not stretch it, scaled down to fit", () => {
  const Image = pageRegistry(context).registry.get("Image") as unknown as (p: {
    props: Record<string, unknown>;
    hints: object;
  }) => null;
  const { container } = render(
    <div className="flex flex-col">
      <Image props={{ url: "data:image/png;base64,AA==" }} hints={{}} />
    </div>,
  );
  const img = container.querySelector("img");
  expect(img?.className).toContain("max-w-full");
  const box = img?.parentElement;
  expect(box?.getAttribute("data-slot")).toBe("image-box");
  expect(box?.className).toContain("items-start");
});
