import React, { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { acknowledgeBudgetThresholds, removeBudget, setBudget, type BudgetInput } from "./finance-budget";
import {
  accountBalances, addAccount, addTransaction, archiveAccount, removeTransaction, updateAccount, updateTransaction,
  type AccountInput, type AccountPatch, type LedgerFailure, type LedgerResult, type TransactionPatch,
} from "./finance-ledger";
import { importFinanceState } from "./finance-merge";
import { EMPTY_FINANCE_STATE, type FinanceAccount, type FinanceCategory, type FinanceStateV2, type FinanceTransaction } from "./finance-model";
import { createFinanceStore } from "./finance-store";
import type { ActionResult } from "./json-store";

type Result = Promise<ActionResult<LedgerFailure>>;
export type FinanceActions = {
  addAccount: (input: AccountInput, now?: string, id?: string) => Result;
  updateAccount: (id: string, patch: AccountPatch, now?: string) => Result;
  archiveAccount: (id: string, now?: string) => Result;
  addTransaction: (transaction: FinanceTransaction, options?: { allowUnassigned?: boolean }) => Result;
  updateTransaction: (id: string, patch: TransactionPatch, now?: string) => Result;
  removeTransaction: (id: string) => Result;
  /** Applies the ledger of a backup, recovery copy or snapshot; refused when the result would not fit in one stored value. */
  importState: (incoming: FinanceStateV2, mode: "merge" | "replace") => Result;
  setBudget: (input: BudgetInput, now?: string) => Result;
  removeBudget: (id: string) => Result;
  acknowledgeBudgetThresholds: (id: string, now?: string) => Result;
};
export type FinanceContextValue = FinanceActions & {
  state: FinanceStateV2;
  accounts: readonly FinanceAccount[];
  transactions: readonly FinanceTransaction[];
  categories: readonly FinanceCategory[];
  balances: ReturnType<typeof accountBalances>;
  ready: boolean;
  locked: boolean;
  saveError: boolean;
};

const refused = async (): Result => ({ ok: false, reason: "locked" });
const FALLBACK: FinanceContextValue = {
  state: EMPTY_FINANCE_STATE, accounts: [], transactions: [], categories: [], balances: [], ready: true, locked: true, saveError: false,
  addAccount: refused, updateAccount: refused, archiveAccount: refused, addTransaction: refused, updateTransaction: refused, removeTransaction: refused, importState: refused, setBudget: refused, removeBudget: refused, acknowledgeBudgetThresholds: refused,
};
const FinanceContext = createContext<FinanceContextValue>(FALLBACK);
const now = (): string => new Date().toISOString();

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const [store] = useState(() => createFinanceStore(AsyncStorage));
  useEffect(() => { void store.load(); return () => store.dispose(); }, [store]);
  const snapshot = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const actions = useMemo<FinanceActions>(() => {
    const apply = (change: (state: FinanceStateV2) => LedgerResult): Result => store.apply(change);
    return {
      addAccount: (input, stamp = now(), id) => apply(state => addAccount(state, input, stamp, id)),
      updateAccount: (id, patch, stamp = now()) => apply(state => updateAccount(state, id, patch, stamp)),
      archiveAccount: (id, stamp = now()) => apply(state => archiveAccount(state, id, stamp)),
      addTransaction: (transaction, options) => apply(state => addTransaction(state, transaction, options)),
      updateTransaction: (id, patch, stamp = now()) => apply(state => updateTransaction(state, id, patch, stamp)),
      removeTransaction: id => apply(state => removeTransaction(state, id)),
      importState: (incoming, mode) => apply(state => importFinanceState(state, incoming, mode)),
      setBudget: (input, stamp = now()) => apply(state => setBudget(state, input, stamp)),
      removeBudget: id => apply(state => removeBudget(state, id)),
      acknowledgeBudgetThresholds: (id, stamp = now()) => apply(state => acknowledgeBudgetThresholds(state, id, stamp)),
    };
  }, [store]);
  const value = useMemo<FinanceContextValue>(() => ({
    ...actions, state: snapshot.state, accounts: snapshot.state.accounts, transactions: snapshot.state.transactions,
    categories: snapshot.state.categories, balances: accountBalances(snapshot.state), ready: snapshot.ready, locked: snapshot.locked, saveError: snapshot.saveError,
  }), [snapshot, actions]);
  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
}

export function useFinance(): FinanceContextValue { return useContext(FinanceContext); }
