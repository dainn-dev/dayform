import React from "react";
import { useBackToPersonal } from "../hooks/use-back-to-personal";
import { PlansContent } from "../components/plans/PlansContent";

/** The study plans screen, opened from Personal and the Stats goals card. A root route beside the tabs, like /expenses. */
export default function PlansScreen() {
  useBackToPersonal();
  return <PlansContent />;
}
