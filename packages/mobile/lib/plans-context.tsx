import React, { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createJsonStore, type ActionResult } from "./json-store";
import { DEFAULT_PLANS_STATE, addPlan, parsePlansText, recordWeek, removePlan, replacePlans, setPlanAuto, type Plan, type PlanFailure, type PlanWeek } from "./plans";

export const PLANS_KEY = "dayform.plans.v1";
export const PLANS_CORRUPT_PREFIX = "dayform.plans.corrupt.";
export type PlansContextValue = {
  items: readonly Plan[]; ready: boolean; saveError: boolean; locked: boolean;
  add: (plan: Plan) => Promise<ActionResult<PlanFailure>>; replace: (plans: readonly Plan[]) => Promise<ActionResult<PlanFailure>>; remove: (id: string) => Promise<ActionResult<PlanFailure>>;
  addWeek: (planId: string, week: PlanWeek) => Promise<ActionResult<PlanFailure>>; setAuto: (planId: string, auto: boolean) => Promise<ActionResult<PlanFailure>>;
};
const refused = async (): Promise<ActionResult<PlanFailure>> => ({ ok: false, reason: "locked" });
const FALLBACK: PlansContextValue = { items: DEFAULT_PLANS_STATE.items, ready: true, saveError: false, locked: true, add: refused, replace: refused, remove: refused, addWeek: refused, setAuto: refused };
const PlansContext = createContext<PlansContextValue>(FALLBACK);

export function PlansProvider({ children }: { children: React.ReactNode }) {
  const [store] = useState(() => createJsonStore(AsyncStorage, { key: PLANS_KEY, corruptPrefix: PLANS_CORRUPT_PREFIX, empty: DEFAULT_PLANS_STATE, parse: parsePlansText }));
  useEffect(() => {
    void store.load();
    return () => store.dispose();
  }, [store]);
  const snapshot = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const value = useMemo<PlansContextValue>(() => ({
    items: snapshot.state.items, ready: snapshot.ready, saveError: snapshot.saveError, locked: snapshot.locked,
    add: plan => store.apply(state => addPlan(state, plan)),
    replace: plans => store.apply(state => replacePlans(state, plans)),
    remove: id => store.apply(state => removePlan(state, id)),
    addWeek: (id, week) => store.apply(state => recordWeek(state, id, week)),
    setAuto: (id, auto) => store.apply(state => setPlanAuto(state, id, auto)),
  }), [snapshot, store]);
  return <PlansContext.Provider value={value}>{children}</PlansContext.Provider>;
}
export function usePlans(): PlansContextValue { return useContext(PlansContext); }
