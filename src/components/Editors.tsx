import { lazy, Suspense, type ComponentProps } from "react";
import { Loading } from "./ui";

const LazyCodeEditor = lazy(() => import("./CodeEditor"));

export function CodeEditor(props: ComponentProps<typeof LazyCodeEditor>) {
  return (
    <div className="overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
      <Suspense fallback={<Loading label="Loading editor…" />}>
        <LazyCodeEditor {...props} />
      </Suspense>
    </div>
  );
}
