// What a Guest sees once it is in, after statewalker-sandbox's peershare-ui-protos
// (viewer-frame.tsx): whose Services these are, which one, and the Service itself, or why it does
// not show. It takes data and callbacks only; client.tsx connects it and draws each Service's frame.

import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from "@statewalker/core.ui.view-shadcn";
import { type ReactNode, type Ref, useEffect } from "react";
import { type Labels, say } from "./guest-screens.js";

export interface ViewedService {
  id: string;
  name: string;
  paused: boolean;
}

export interface GuestViewerProps {
  labels: Labels;
  sharerName: string;
  /** The Sharer went offline while this Guest was in: it comes back by itself. */
  offline: boolean;
  /** All the Sharer's Services, the paused ones too. */
  services: readonly ViewedService[];
  /** The one on screen. */
  shown?: string;
  onSelect(serviceId: string): void;
  /** The Services that do not answer, though the Sharer does. */
  down: readonly string[];
  onTryAgain(serviceId: string): void;
  onClose(): void;
  /** Draws a Service that is not paused; it stays mounted while another one is on screen. */
  frame(service: ViewedService): ReactNode;
  /** The element that holds the Services' frames. */
  frames?: Ref<HTMLDivElement>;
}

/** In a Service's place: what happened, and what comes next. */
function Notice({ title, hint, children }: { title: string; hint: string; children?: ReactNode }) {
  return (
    <div role="status" className="grid place-content-center gap-2 p-8 text-center">
      <p className="font-medium">{title}</p>
      <p className="max-w-md text-sm text-muted-foreground">{hint}</p>
      {children}
    </div>
  );
}

export function GuestViewer({
  labels,
  sharerName: name,
  offline,
  services,
  shown,
  onSelect,
  down,
  onTryAgain,
  onClose,
  frame,
  frames,
}: GuestViewerProps) {
  const away = say(labels, "guest.machine-offline", { name });
  // in the page's own toasts, for as long as it lasts; a new one each time: under an id of its
  // own, one shown again while the last is still leaving would leave with it
  useEffect(() => {
    if (!offline) return;
    const id = toast.warning(away, { duration: Number.POSITIVE_INFINITY });
    return () => void toast.dismiss(id);
  }, [offline, away]);
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-base">{say(labels, "guest.joined", { name })}</CardTitle>
          <Badge variant={offline ? "outline" : "secondary"} data-testid="guest-link">
            {say(labels, offline ? "guest.offline" : "guest.connected")}
          </Badge>
        </div>
        <Button variant="outline" size="sm" onClick={onClose}>
          {say(labels, "guest.close")}
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {services.length === 0 ? (
          <Notice
            title={say(labels, "guest.empty", { name })}
            hint={say(labels, "guest.empty.hint")}
          />
        ) : (
          <Tabs value={shown} onValueChange={onSelect}>
            <TabsList>
              {services.map((s) => (
                <TabsTrigger key={s.id} value={s.id}>
                  {s.name}
                </TabsTrigger>
              ))}
            </TabsList>
            <div ref={frames} className={offline ? "opacity-50" : undefined}>
              {services.map((s) => (
                <TabsContent key={s.id} value={s.id} forceMount hidden={s.id !== shown}>
                  {s.paused ? (
                    <Notice
                      title={say(labels, "guest.paused", { name, service: s.name })}
                      hint={say(labels, "guest.paused.hint", { name })}
                    />
                  ) : down.includes(s.id) && !offline ? (
                    <Notice
                      title={say(labels, "guest.down", { service: s.name })}
                      hint={say(labels, "guest.down.hint", { name })}
                    >
                      <Button
                        variant="outline"
                        className="justify-self-center"
                        onClick={() => onTryAgain(s.id)}
                      >
                        {say(labels, "guest.try-again")}
                      </Button>
                    </Notice>
                  ) : (
                    frame(s)
                  )}
                </TabsContent>
              ))}
            </div>
          </Tabs>
        )}
      </CardContent>
    </Card>
  );
}
