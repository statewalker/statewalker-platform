// The A2UI 1.0 message and component types the model names (a view type's components, a
// command's reply). Builders and the catalog id stay in src/a2ui/messages.ts, which re-exports
// these: the model imports nothing outside itself (statewalker-root#759, S0).

export interface Binding {
  "@path": string;
}

export type Bound<T> = T | Binding;

/** A2UI 1.0's Button variants. */
export type ButtonVariant = "default" | "primary" | "borderless";

export interface Component {
  id: string;
  component: string;
  [prop: string]: unknown;
}

export type A2uiMessage = { version: "1.0" } & (
  | { deleteSurface: { surfaceId: string } }
  | { createSurface: { surfaceId: string; catalogId: string } }
  | { updateComponents: { surfaceId: string; components: Component[] } }
  | { updateDataModel: { surfaceId: string; path?: string; value: unknown } }
);

/** What the page sends when a Button is pressed. */
export interface ActionMessage {
  version: "1.0";
  action: {
    name: string;
    surfaceId: string;
    sourceComponentId: string;
    timestamp: string;
    context: Record<string, unknown>;
  };
}
