import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { useServer } from "./context";
import { useConfirmedAction } from "../../components/useConfirmedAction";
import { RecipeRuns, REBOOT_MARKER, recipeRunsKey } from "../../components/RecipeRuns";
import { Button, ErrorBox, Loading } from "../../components/ui";

export function Updates() {
  const { account, org, serverId, name, target } = useServer();
  const qc = useQueryClient();
  const { ask, modal, lastDone } = useConfirmedAction(target);
  const [watchUntil, setWatchUntil] = useState(0);
  const recipe = useQuery({
    queryKey: ["os-update-recipe", account?.id, org],
    queryFn: () => api.osUpdateRecipe(account!.id, org),
    enabled: !!account,
  });

  if (!account) return <Loading />;
  const recipeId = recipe.data?.recipeId;

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold">Update OS packages</h2>
            <p className="mt-1 text-xs text-zinc-500">
              Runs <code>apt-get upgrade</code> as root through a Forge recipe named “{recipe.data?.name ?? "Anvil: Update OS packages"}”,
              keeping existing config files. Anvil creates the recipe in this organization the first time.
            </p>
          </div>
          <Button
            disabled={!recipe.data}
            onClick={() =>
              ask({
                title: "Update OS packages?",
                confirmLabel: "Run update",
                danger: true,
                body: (
                  <>
                    <p>Services may restart briefly while packages upgrade. This script runs as root:</p>
                    <pre className="max-h-48 overflow-auto rounded-md bg-zinc-950 p-2 font-mono text-[11px] text-zinc-100">
                      {recipe.data?.script}
                    </pre>
                  </>
                ),
                doneMessage: "OS update started",
                run: async () => {
                  const id = await api.runOsUpdate(account.id, org, [serverId]);
                  setWatchUntil(Date.now() + 60_000);
                  await qc.invalidateQueries({ queryKey: ["os-update-recipe", account.id, org] });
                  await qc.invalidateQueries({ queryKey: recipeRunsKey(account.id, org, id) });
                },
              })
            }
          >
            Update packages…
          </Button>
        </div>
        {lastDone && <p className="text-xs text-emerald-600">{lastDone}</p>}
        <ErrorBox error={recipe.error} />
        <p className="text-xs text-zinc-500">
          Needs the <code>recipe:view</code> and <code>recipe:manage</code> token scopes.
        </p>
      </section>

      {recipeId && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-zinc-500">Update runs on this server</h2>
          <RecipeRuns
            accountId={account.id}
            org={org}
            recipeId={recipeId}
            onlyServer={serverId}
            watchUntil={watchUntil}
            serverNames={{ [serverId]: name }}
            renderExtra={(run) =>
              run.attributes.status === "finished" && run.attributes.output?.includes(REBOOT_MARKER) ? (
                <div className="flex items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
                  The server needs a reboot to finish applying these updates.
                  <Button
                    variant="danger"
                    onClick={() =>
                      ask({
                        title: "Reboot server?",
                        confirmLabel: "Reboot",
                        danger: true,
                        typeToConfirm: name,
                        body: <p>Every site on this server is unavailable until it comes back up.</p>,
                        doneMessage: "Reboot requested",
                        run: () => api.serverAction(account.id, org, serverId, "reboot"),
                      })
                    }
                  >
                    Reboot…
                  </Button>
                </div>
              ) : null
            }
          />
        </section>
      )}
      {modal}
    </div>
  );
}
