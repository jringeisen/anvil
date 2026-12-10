import { useRef } from "react";
import { api } from "../../lib/api";
import { siteKey, useSite } from "./context";
import { EditAndReview } from "./EditAndReview";
import { Loading } from "../../components/ui";

export function Script() {
  const { ref, target } = useSite();
  // Keep Forge's auto_source flag unchanged when saving.
  const autoSource = useRef<boolean | undefined>(undefined);
  if (!ref || !target) return <Loading />;

  return (
    <EditAndReview
      queryKey={siteKey(ref, "script")}
      load={async () => {
        const s = await api.getDeployScript(ref);
        autoSource.current = s.attributes.auto_source;
        return s.attributes.content ?? "";
      }}
      save={(content) => api.updateDeployScript(ref, content, autoSource.current)}
      target={target}
      language="shell"
      what="deploy script"
      notice={<p className="text-xs text-zinc-500">Changes apply to the next deployment.</p>}
    />
  );
}
