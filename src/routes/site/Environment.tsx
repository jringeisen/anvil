import { api } from "../../lib/api";
import { siteKey, useSite } from "./context";
import { EditAndReview } from "./EditAndReview";
import { Loading } from "../../components/ui";

export function Environment() {
  const { ref, target } = useSite();
  if (!ref || !target) return <Loading />;

  return (
    <EditAndReview
      queryKey={siteKey(ref, "environment")}
      load={() => api.getEnvironment(ref)}
      save={(content) => api.updateEnvironment(ref, content)}
      target={target}
      language="ini"
      what=".env"
      typeToConfirm={target.site}
      notice={
        <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          This file holds the site&apos;s secrets. A bad value can take the site down: review the diff carefully.
        </p>
      }
      afterSave={
        <p className="text-xs text-zinc-500">
          Forge applies the change in the background. If config is cached, run <code>php artisan config:cache</code> from
          the Commands tab, or deploy, for it to take effect.
        </p>
      }
    />
  );
}
