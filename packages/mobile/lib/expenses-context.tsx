import React, { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  DEFAULT_EXPENSES_STATE, addExpense, addExpenseCategory, importExpensesState, removeExpense, removeExpenseCategory, renameExpenseCategory, updateExpense,
  type Expense, type ExpenseCategory, type ExpenseFailure, type ExpensesState,
} from "./expenses";
import type { ActionResult } from "./json-store";
import { createExpensesStore } from "./expenses-store";

type Result = Promise<ActionResult<ExpenseFailure>>;
export type ExpensesContextValue = {
  items: readonly Expense[]; categories: readonly ExpenseCategory[]; ready: boolean; saveError: boolean; locked: boolean;
  add: (expense: Expense) => Result;
  update: (id: string, patch: Partial<Omit<Expense, "id" | "createdAt">>) => Result;
  remove: (id: string) => Result;
  addCategory: (name: string) => Result; renameCategory: (id: string, name: string) => Result; removeCategory: (id: string) => Result;
  /** Applies the ledger of a backup, recovery copy or snapshot (see `mergeExpensesState`). */
  importState: (incoming: ExpensesState, mode: "merge" | "replace") => Result;
};
const refused = async (): Result => ({ ok: false, reason: "locked" });
const FALLBACK: ExpensesContextValue = { items: DEFAULT_EXPENSES_STATE.items, categories: DEFAULT_EXPENSES_STATE.categories, ready: true, saveError: false, locked: true, add: refused, update: refused, remove: refused, addCategory: refused, renameCategory: refused, removeCategory: refused, importState: refused };
const ExpensesContext = createContext<ExpensesContextValue>(FALLBACK);

export function ExpensesProvider({ children }: { children: React.ReactNode }) {
  const [store] = useState(() => createExpensesStore(AsyncStorage));
  useEffect(() => { void store.load(); return () => store.dispose(); }, [store]);
  const snapshot = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const value = useMemo<ExpensesContextValue>(() => ({
    items: snapshot.state.items, categories: snapshot.state.categories, ready: snapshot.ready, saveError: snapshot.saveError, locked: snapshot.locked,
    add: expense => store.apply(state => addExpense(state, expense)), update: (id, patch) => store.apply(state => updateExpense(state, id, patch)),
    remove: id => store.apply(state => removeExpense(state, id)), addCategory: name => store.apply(state => addExpenseCategory(state, name)),
    renameCategory: (id, name) => store.apply(state => renameExpenseCategory(state, id, name)), removeCategory: id => store.apply(state => removeExpenseCategory(state, id)),
    importState: (incoming, mode) => store.apply(state => importExpensesState(state, incoming, mode)),
  }), [snapshot, store]);
  return <ExpensesContext.Provider value={value}>{children}</ExpensesContext.Provider>;
}
export function useExpenses(): ExpensesContextValue { return useContext(ExpensesContext); }
