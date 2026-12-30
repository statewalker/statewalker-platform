// The elements an installed fragment's own styles are for (statewalker/statewalker-root#1138): the
// page was built without the fragment, whose archive brings a stylesheet of its own, `client.css`.
// Its rules hold inside elements with `data-fragment="<id>"`, and stop at another `data-fragment`.
// Around a view of the page's own build there is none, and nothing here changes what is drawn.

import { createContext, type ReactNode, useContext } from "react";

const Scope = createContext<string | undefined>(undefined);
const box = { display: "contents" } as const;

/** The views of fragment `id`, which its styles are for. */
export function FragmentScope({ id, children }: { id: string; children: ReactNode }) {
  return (
    <Scope.Provider value={id}>
      <div data-fragment={id} style={box}>
        {children}
      </div>
    </Scope.Provider>
  );
}

/** What the page draws inside a fragment's view (another view's slot): not that fragment's. */
export function PageScope({ children }: { children: ReactNode }) {
  return useContext(Scope) === undefined ? (
    children
  ) : (
    <Scope.Provider value={undefined}>
      <div data-fragment="" style={box}>
        {children}
      </div>
    </Scope.Provider>
  );
}

/** What a view draws elsewhere in the page (a portal), for its fragment's styles to reach it. */
export function SameScope({ children }: { children: ReactNode }) {
  const id = useContext(Scope);
  return id === undefined ? (
    children
  ) : (
    <div data-fragment={id} style={box}>
      {children}
    </div>
  );
}

/** The same as an attribute, for one element drawn elsewhere: a dialog's box, a menu. */
export function useFragmentScope(): { "data-fragment"?: string } {
  const id = useContext(Scope);
  return id === undefined ? {} : { "data-fragment": id };
}
