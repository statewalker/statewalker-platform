// Tables edited in place, on Portable Text's own table plugin: its cells hold the note's text, and
// its handles insert, move and delete rows and columns.
import { type ContainerRenderProps, defineContainer } from "@portabletext/editor";
import { defineTable } from "@portabletext/plugin-table";
import { referenceContainers, Table } from "@portabletext/plugin-table/ui";
import { Button, Icon } from "@statewalker/core.ui.view-shadcn";
import { t } from "./i18n.js";

/** The table with one entry in the place of its menu: a Markdown table always has its header row,
 * so there is nothing to switch. */
const NoteTable = (props: ContainerRenderProps) => (
  <Table
    {...props}
    renderMenu={({ onDeleteTable }) => (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-6 min-w-6 text-muted-foreground"
        aria-label={t("table.delete", {}, "Delete table")}
        title={t("table.delete", {}, "Delete table")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onDeleteTable}
      >
        <Icon name="trash-2" className="size-3.5" />
      </Button>
    )}
  />
);

export const table = defineTable({
  containers: {
    ...referenceContainers,
    table: defineContainer({
      type: "table",
      arrayField: "rows",
      render: (props) => <NoteTable {...props} />,
    }),
  },
});
