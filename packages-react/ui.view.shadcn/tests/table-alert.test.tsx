import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Icon,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../src/index.js";

// SMOKE TESTS ONLY: upstream shadcn/ui's Table and Alert, the FSM process explorer's runs list and
// refusals (statewalker-root#792), mount with their roles and data-slot attributes.
describe("Table and Alert (shadcn/ui)", () => {
  it("Table mounts as a table with its head, rows and caption", () => {
    const { getByRole, getAllByRole } = render(
      <Table>
        <TableCaption>Runs</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Process</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow data-run="r1">
            <TableCell>review</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    const table = getByRole("table", { name: "Runs" });
    expect(table.getAttribute("data-slot")).toBe("table");
    expect(getAllByRole("row")).toHaveLength(2);
    expect(getByRole("columnheader").textContent).toBe("Process");
    expect(getByRole("cell").textContent).toBe("review");
  });

  it("Alert mounts as an alert, in its destructive variant too", () => {
    const { getByRole } = render(
      <Alert variant="destructive">
        <AlertTitle>Refused</AlertTitle>
        <AlertDescription>title is required</AlertDescription>
      </Alert>,
    );
    const alert = getByRole("alert");
    expect(alert.getAttribute("data-slot")).toBe("alert");
    expect(alert.textContent).toContain("title is required");
    expect(alert.className).toContain("text-destructive");
  });

  it("Icon draws the explorer's names", () => {
    for (const name of ["workflow", "play", "circle-x", "octagon-x"]) {
      const { container } = render(<Icon name={name} plain />);
      expect(container.querySelector("svg")?.getAttribute("class"), name).toContain(
        `lucide-${name}`,
      );
    }
  });
});
