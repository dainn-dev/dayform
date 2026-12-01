import { useCallback, useMemo, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { MergeMode } from "../../lib/backup";
import type { ParsedTasks } from "../../lib/backup-flow";
import {
  deleteRecoveryItems,
  listRecoveryItems,
  previewRecoveryItem,
  restoreRecoveryItem,
  type PreviewFailure,
  type RecoveryItem,
} from "../../lib/recovery";
import {
  deleteNotice,
  restoreErrorMessage,
  restoredNotice,
  type RecoveryNotice,
} from "../../lib/recovery-messages";
import { useCategories } from "../../lib/categories-context";
import { useFinance } from "../../lib/finance-context";
import { useSpecialDays } from "../../lib/special-days-context";
import { useCycle } from "../../lib/cycle-context";
import { useTasks } from "../../lib/tasks-context";
import { useCycleAuth } from "./use-cycle-auth";

export type PendingAction =
  | { kind: "replace"; key: string }
  | { kind: "delete"; key: string }
  | { kind: "delete-all" };
export type PreviewState = { key: string; result: { ok: true; parsed: ParsedTasks } | { ok: false; reason: PreviewFailure } };

export type RecoveryActions = {
  /** The card starts collapsed: nothing is listed (or read) until the user expands it. */
  expanded: boolean;
  /** `null` until the first listing after expanding finished. */
  items: RecoveryItem[] | null;
  listFailed: boolean;
  notice: RecoveryNotice | null;
  busy: boolean;
  /** Restores write through the store, which refuses them while loading or read-only. */
  canRestore: boolean;
  pending: PendingAction | null;
  preview: PreviewState | null;
  toggleExpanded: () => Promise<void>;
  refresh: () => Promise<void>;
  togglePreview: (key: string) => Promise<void>;
  restore: (key: string, mode: MergeMode) => Promise<void>;
  ask: (action: PendingAction) => Promise<void>;
  cancel: () => void;
  confirmDelete: () => Promise<void>;
};

const failure = (message: string): RecoveryNotice => ({ tone: "error", parts: [{ key: message }] });

/** State machine behind RecoverySection: expand + list, preview, restore (merge / confirmed replace), delete. */
export function useRecoveryActions(): RecoveryActions {
  const { loading, writesBlocked, mutate } = useTasks();
  const { state: categoriesState, importState } = useCategories();
  const { items: specialItems, importState: importSpecialDays } = useSpecialDays();
  const specialDays = useMemo(() => ({ items: [...specialItems] }), [specialItems]);
  const financeStore = useFinance();
  // Until the ledger is read (or if it could not be) the empty one would stand in for it, so no safety copy of it is made.
  const finance = financeStore.ready && !financeStore.locked ? financeStore.state : undefined;
  const { state: cycleState, ready: cycleReady, locked: cycleLocked, importState: importCycle } = useCycle();
  // Until the tracker is read (or if it could not be) the defaults would stand in for it, so no safety copy of it is made.
  const cycle = cycleReady && !cycleLocked ? cycleState : undefined;
  const authorize = useCycleAuth();
  const [expanded, setExpanded] = useState(false);
  const [items, setItems] = useState<RecoveryItem[] | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [notice, setNotice] = useState<RecoveryNotice | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);

  const refresh = useCallback(async () => {
    const result = await listRecoveryItems(AsyncStorage);
    setListFailed(!result.ok);
    setItems(result.ok ? result.items : []);
  }, []);

  const toggleExpanded = useCallback(async () => {
    if (expanded) {
      setExpanded(false);
      setPending(null);
      setPreview(null);
      return;
    }
    setExpanded(true);
    await refresh();
  }, [expanded, refresh]);

  const loadPreview = useCallback(async (key: string) => {
    const result = await previewRecoveryItem(AsyncStorage, key);
    setPreview({ key, result: result.ok ? { ok: true, parsed: result } : result });
  }, []);

  const togglePreview = useCallback(async (key: string) => {
    if (preview?.key === key) setPreview(null);
    else await loadPreview(key);
  }, [preview, loadPreview]);

  const restore = useCallback(async (key: string, mode: MergeMode) => {
    setBusy(true);
    setPending(null);
    try {
      const outcome = await restoreRecoveryItem(AsyncStorage, mutate, key, mode, new Date(), {
        categories: categoriesState, importCategories: importState, specialDays, importSpecialDays, cycle, importCycle, finance, importFinance: financeStore.importState, authorize,
      });
      setNotice(outcome.ok ? restoredNotice(outcome.summary, outcome.categories, outcome) : failure(restoreErrorMessage(outcome.reason)));
      // A replace saves the current list as a new recovery copy, so the list is out of date now.
      await refresh();
    } finally {
      setBusy(false);
    }
  }, [mutate, refresh, categoriesState, importState, specialDays, importSpecialDays, cycle, importCycle, finance, financeStore.importState, authorize]);

  const ask = useCallback(async (action: PendingAction) => {
    setNotice(null);
    if (action.kind === "replace") await loadPreview(action.key);
    setPending(action);
  }, [loadPreview]);

  const confirmDelete = useCallback(async () => {
    if (pending === null || pending.kind === "replace") return;
    const keys = pending.kind === "delete" ? [pending.key] : (items ?? []).map(item => item.key);
    setBusy(true);
    setPending(null);
    try {
      setNotice(deleteNotice(await deleteRecoveryItems(AsyncStorage, keys)));
      setPreview(current => (current !== null && keys.includes(current.key) ? null : current));
      await refresh();
    } finally {
      setBusy(false);
    }
  }, [pending, items, refresh]);

  const cancel = useCallback(() => setPending(null), []);

  return {
    expanded, items, listFailed, notice, busy, canRestore: !loading && !writesBlocked,
    pending, preview, toggleExpanded, refresh, togglePreview, restore, ask, cancel, confirmDelete,
  };
}
