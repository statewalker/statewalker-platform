// Every component of the kit marks its parts with `data-slot`, as shadcn's new-york v4 components
// do (statewalker-platform#208): a view's test can tell that a control comes from the kit.

import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Input,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
} from "../src/index.js";

const slots = (root: HTMLElement) =>
  [...root.querySelectorAll("[data-slot]")].map((e) => e.getAttribute("data-slot"));

it("marks Input, Textarea, Tabs and Card with their data-slot", () => {
  const { container } = render(
    <div>
      <Input aria-label="a" />
      <Textarea aria-label="b" />
      <Tabs defaultValue="x">
        <TabsList>
          <TabsTrigger value="x">X</TabsTrigger>
        </TabsList>
        <TabsContent value="x">x</TabsContent>
      </Tabs>
      <Card>
        <CardHeader>
          <CardTitle>T</CardTitle>
          <CardDescription>D</CardDescription>
        </CardHeader>
        <CardContent>C</CardContent>
        <CardFooter>F</CardFooter>
      </Card>
    </div>,
  );
  expect(slots(container)).toEqual([
    "input",
    "textarea",
    "tabs",
    "tabs-list",
    "tabs-trigger",
    "tabs-content",
    "card",
    "card-header",
    "card-title",
    "card-description",
    "card-content",
    "card-footer",
  ]);
});

it("marks Resizable's group, panels and handle with their data-slot", () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  const { container } = render(
    <ResizablePanelGroup>
      <ResizablePanel>A</ResizablePanel>
      <ResizableHandle />
      <ResizablePanel>B</ResizablePanel>
    </ResizablePanelGroup>,
  );
  expect(slots(container)).toEqual([
    "resizable-panel-group",
    "resizable-panel",
    "resizable-handle",
    "resizable-panel",
  ]);
});
