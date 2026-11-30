import React from "react";
import { useBackToPersonal } from "../hooks/use-back-to-personal";
import { ExpensesContent } from "../components/expenses/ExpensesContent";

/** Local expense ledger, opened from Personal and Leo. It is a root route, not a fifth tab. */
export default function ExpensesScreen() {
  useBackToPersonal();
  return <ExpensesContent />;
}
