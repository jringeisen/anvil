import { useEffect } from "react";
import { TrayIcon } from "@tauri-apps/api/tray";
import { Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { invoke } from "@tauri-apps/api/core";
import type { Account } from "./api";
import type { ActiveDeploy } from "../components/DeployWatcher";

const TRAY_ID = "anvil"; // created in src-tauri/src/tray.rs

/** What the menu displays; the menu is rebuilt only when this changes. */
export const signature = (accounts: Account[], deploys: ActiveDeploy[]) =>
  JSON.stringify([accounts.map((a) => [a.id, a.label]), deploys.map((d) => [d.key, d.site])]);

/** Label for the menu-bar title: the number of running deploys, or nothing. */
export const trayTitle = (running: number) => (running > 0 ? `${running}` : "");

/**
 * Keeps the menu-bar menu in step with the app: running deploys first, then
 * search, clients and update check. Picking an item brings the window back.
 */
export function useTrayMenu(opts: {
  accounts: Account[];
  deploys: ActiveDeploy[];
  navigate: (to: string) => void;
  onSearch: () => void;
  onCheckUpdates: () => void;
}) {
  const { accounts, deploys, navigate, onSearch, onCheckUpdates } = opts;
  useEffect(() => {
    let cancelled = false;
    const show = () => invoke("show_main_window");
    const open = (to: string) => () => {
      void show();
      navigate(to);
    };

    void (async () => {
      const tray = await TrayIcon.getById(TRAY_ID);
      if (!tray || cancelled) return;
      const sep = () => PredefinedMenuItem.new({ item: "Separator" });

      const deployItems =
        deploys.length > 0
          ? [
              await MenuItem.new({ text: `Deploying (${deploys.length})`, enabled: false }),
              ...(await Promise.all(
                deploys.map((d) => MenuItem.new({ text: `  ${d.site} · ${d.account.label}`, action: open(d.href) })),
              )),
              await sep(),
            ]
          : [];

      const clients =
        accounts.length > 0
          ? [
              await Submenu.new({
                text: "Clients",
                items: await Promise.all(
                  accounts.map((a) => MenuItem.new({ text: a.label, action: open(`/accounts/${a.id}`) })),
                ),
              }),
            ]
          : [];

      const menu = await Menu.new({
        items: [
          ...deployItems,
          await MenuItem.new({ text: "Open Anvil", action: () => void show() }),
          await MenuItem.new({
            text: "Search…",
            action: () => {
              void show();
              onSearch();
            },
          }),
          ...clients,
          await sep(),
          await MenuItem.new({
            text: "Check for Updates…",
            action: () => {
              void show();
              onCheckUpdates();
            },
          }),
          await PredefinedMenuItem.new({ item: "Quit", text: "Quit Anvil" }),
        ],
      });
      if (cancelled) return;
      await tray.setMenu(menu);
      await tray.setTitle(trayTitle(deploys.length));
      await tray.setTooltip(deploys.length ? `Anvil · ${deploys.length} deploying` : "Anvil");
    })().catch((e) => {
      if (import.meta.env.DEV) console.debug("[anvil] tray update failed", e);
    });

    return () => {
      cancelled = true;
    };
    // Rebuild only when what the menu shows changes, not on every new array identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature(accounts, deploys), navigate, onSearch, onCheckUpdates]);
}
