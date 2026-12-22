// The question before PeerShare takes something away (a Service, a Guest's access, a session): one
// dialog for all of them, on the kit's AlertDialog.

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@statewalker/core.ui.view-shadcn";

export interface ConfirmProps {
  open: boolean;
  title: string;
  /** What it does, and how to come back from it. */
  description: string;
  cancel: string;
  action: string;
  onConfirm(): void;
  onClose(): void;
}

export function Confirm(props: ConfirmProps) {
  return (
    <AlertDialog open={props.open} onOpenChange={(open) => (open ? null : props.onClose())}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{props.title}</AlertDialogTitle>
          <AlertDialogDescription>{props.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{props.cancel}</AlertDialogCancel>
          <AlertDialogAction onClick={props.onConfirm}>{props.action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
