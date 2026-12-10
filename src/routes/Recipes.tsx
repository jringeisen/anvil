import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Recipe } from "../lib/api";
import { useCurrentAccount } from "./Layout";
import { AccountHeader } from "./AccountHome";
import { CodeEditor } from "../components/Editors";
import { ConfirmModal, type ConfirmTarget } from "../components/ConfirmModal";
import { RecipeRuns, recipeRunsKey } from "../components/RecipeRuns";
import { Button, ErrorBox, Field, Input, Loading } from "../components/ui";

const NEW = "new";

export function Recipes() {
  const account = useCurrentAccount();
  const { org = "" } = useParams();
  const [selected, setSelected] = useState<string | null>(null);
  const recipes = useQuery({
    queryKey: ["recipes", account?.id, org],
    queryFn: () => api.listRecipes(account!.id, org),
    enabled: !!account,
  });

  if (!account) return <Loading />;
  const current = recipes.data?.find((r) => r.id === selected);

  return (
    <div className="space-y-4 p-6">
      <div className="flex items-center justify-between">
        <AccountHeader account={account} subtitle={`Recipes · ${org}`} />
        <Link className="text-xs text-zinc-500 hover:underline" to={`/accounts/${account.id}/orgs/${org}/servers`}>
          ← Servers
        </Link>
      </div>
      <ErrorBox error={recipes.error} />
      <div className="grid grid-cols-[16rem_minmax(0,1fr)] gap-4">
        <aside className="space-y-2">
          <Button className="w-full justify-center" variant="ghost" onClick={() => setSelected(NEW)}>
            + New recipe
          </Button>
          <ul className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
            {recipes.isLoading && <Loading />}
            {recipes.data?.map((r) => (
              <li key={r.id}>
                <button
                  onClick={() => setSelected(r.id)}
                  className={`block w-full px-3 py-2 text-left text-sm hover:bg-zinc-50 dark:hover:bg-zinc-800 ${
                    r.id === selected ? "bg-zinc-100 font-medium dark:bg-zinc-800" : ""
                  }`}
                >
                  <div className="truncate">{r.attributes.name}</div>
                  <div className="text-xs text-zinc-500">as {r.attributes.user}</div>
                </button>
              </li>
            ))}
            {recipes.data?.length === 0 && <li className="px-3 py-3 text-sm text-zinc-500">No recipes yet.</li>}
          </ul>
        </aside>
        <main>
          {selected === NEW && (
            <RecipeEditor key="new" org={org} target={{ account, org }} onSaved={(id) => setSelected(id)} />
          )}
          {current && (
            <RecipeEditor key={current.id} org={org} recipe={current} target={{ account, org }} onSaved={() => {}} onDeleted={() => setSelected(null)} />
          )}
          {!selected && <p className="p-6 text-sm text-zinc-500">Select a recipe, or create one.</p>}
        </main>
      </div>
    </div>
  );
}

function RecipeEditor({
  org,
  recipe,
  target,
  onSaved,
  onDeleted,
}: {
  org: string;
  recipe?: Recipe;
  target: ConfirmTarget;
  onSaved: (id: string) => void;
  onDeleted?: () => void;
}) {
  const accountId = target.account.id;
  const qc = useQueryClient();
  const [name, setName] = useState(recipe?.attributes.name ?? "");
  const [user, setUser] = useState(recipe?.attributes.user ?? "forge");
  const [script, setScript] = useState(recipe?.attributes.script ?? "");
  const [dialog, setDialog] = useState<"save" | "delete" | "run" | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [watchUntil, setWatchUntil] = useState(0);
  useEffect(() => setChosen(new Set()), [recipe?.id]);

  const servers = useQuery({
    queryKey: ["servers", accountId, org],
    queryFn: () => api.listServers(accountId, org),
  });
  const serverNames = Object.fromEntries((servers.data ?? []).map((s) => [s.id, s.attributes.name ?? s.id]));

  const dirty =
    !recipe ||
    name !== recipe.attributes.name ||
    user !== recipe.attributes.user ||
    script !== (recipe.attributes.script ?? "");

  const save = useMutation({
    mutationFn: () => api.saveRecipe(accountId, org, { id: recipe?.id, name, user, script }),
    onSuccess: async (res) => {
      setDialog(null);
      await qc.invalidateQueries({ queryKey: ["recipes", accountId, org] });
      const id = (res as { data?: { id?: string | number } } | null)?.data?.id;
      onSaved(String(id ?? recipe?.id ?? ""));
    },
  });
  const remove = useMutation({
    mutationFn: () => api.deleteRecipe(accountId, org, recipe!.id),
    onSuccess: async () => {
      setDialog(null);
      await qc.invalidateQueries({ queryKey: ["recipes", accountId, org] });
      onDeleted?.();
    },
  });
  const run = useMutation({
    mutationFn: () => api.runRecipe(accountId, org, recipe!.id, [...chosen]),
    onSuccess: async () => {
      setDialog(null);
      setWatchUntil(Date.now() + 60_000);
      await qc.invalidateQueries({ queryKey: recipeRunsKey(accountId, org, recipe!.id) });
    },
  });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-[minmax(0,1fr)_10rem] gap-3">
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Run as">
          <select
            className="w-full rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
            value={user}
            onChange={(e) => setUser(e.target.value)}
          >
            <option value="forge">forge</option>
            <option value="root">root</option>
          </select>
        </Field>
      </div>
      <CodeEditor value={script} onChange={setScript} language="shell" height="35vh" />
      <div className="flex items-center gap-2">
        <Button disabled={!dirty || !name.trim() || !script.trim()} onClick={() => setDialog("save")}>
          {recipe ? "Review & save…" : "Create recipe…"}
        </Button>
        {recipe && (
          <Button variant="ghost" className="ml-auto text-red-600" onClick={() => setDialog("delete")}>
            Delete…
          </Button>
        )}
      </div>

      {recipe && (
        <section className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Run on servers</h2>
            <div className="flex gap-1">
              <Button variant="ghost" onClick={() => setChosen(new Set(servers.data?.map((s) => s.id)))}>
                All
              </Button>
              <Button variant="ghost" onClick={() => setChosen(new Set())}>
                None
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1 lg:grid-cols-3">
            {servers.data?.map((s) => (
              <label key={s.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={chosen.has(s.id)}
                  onChange={(e) => {
                    const next = new Set(chosen);
                    if (e.target.checked) next.add(s.id);
                    else next.delete(s.id);
                    setChosen(next);
                  }}
                />
                {s.attributes.name}
              </label>
            ))}
          </div>
          <Button disabled={chosen.size === 0 || dirty} onClick={() => setDialog("run")} title={dirty ? "Save your changes first" : undefined}>
            Run on {chosen.size} server{chosen.size === 1 ? "" : "s"}…
          </Button>
          <RecipeRuns accountId={accountId} org={org} recipeId={recipe.id} serverNames={serverNames} watchUntil={watchUntil} />
        </section>
      )}

      {dialog === "save" && (
        <ConfirmModal
          wide={!!recipe}
          title={recipe ? `Save “${name}”?` : `Create “${name}”?`}
          target={target}
          confirmLabel={recipe ? "Save recipe" : "Create recipe"}
          pending={save.isPending}
          error={save.error}
          onConfirm={() => save.mutate()}
          onClose={() => setDialog(null)}
        >
          <p>
            Runs as <code>{user}</code>
            {user === "root" && <strong className="text-red-600"> (root)</strong>}.
          </p>
          {recipe && <CodeEditor value={script} original={recipe.attributes.script ?? ""} language="shell" height="40vh" />}
        </ConfirmModal>
      )}
      {dialog === "delete" && recipe && (
        <ConfirmModal
          title={`Delete “${recipe.attributes.name}”?`}
          target={target}
          confirmLabel="Delete recipe"
          danger
          typeToConfirm={recipe.attributes.name}
          pending={remove.isPending}
          error={remove.error}
          onConfirm={() => remove.mutate()}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "run" && recipe && (
        <ConfirmModal
          title={`Run “${recipe.attributes.name}”?`}
          target={target}
          confirmLabel={`Run on ${chosen.size} server${chosen.size === 1 ? "" : "s"}`}
          danger={user === "root"}
          typeToConfirm={chosen.size > 1 ? `${chosen.size} servers` : undefined}
          pending={run.isPending}
          error={run.error}
          onConfirm={() => run.mutate()}
          onClose={() => setDialog(null)}
        >
          <p>
            As <code>{recipe.attributes.user}</code> on:
          </p>
          <ul className="list-disc pl-5 text-sm">
            {[...chosen].map((id) => (
              <li key={id}>{serverNames[id] ?? id}</li>
            ))}
          </ul>
        </ConfirmModal>
      )}
    </div>
  );
}
