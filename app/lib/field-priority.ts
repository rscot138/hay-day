import type { HayDecision } from "@/app/types/hay";

export type RankedFieldDecision = {
  id: string;
  name: string;
  decision: HayDecision;
};

export function rankFieldDecisions<T extends RankedFieldDecision>(
  fields: readonly T[]
) {
  return fields.slice().sort((left, right) => {
    const actionOrder =
      actionRank(left.decision) - actionRank(right.decision);
    if (actionOrder !== 0) return actionOrder;

    const confidenceOrder =
      confidenceRank(left.decision) - confidenceRank(right.decision);
    if (confidenceOrder !== 0) return confidenceOrder;

    const rainProbabilityOrder =
      left.decision.breakdown.rain.maxProbability -
      right.decision.breakdown.rain.maxProbability;
    if (rainProbabilityOrder !== 0) return rainProbabilityOrder;

    const rainAmountOrder =
      left.decision.breakdown.rain.amountDuringCuring -
      right.decision.breakdown.rain.amountDuringCuring;
    if (rainAmountOrder !== 0) return rainAmountOrder;

    return left.name.localeCompare(right.name) || left.id.localeCompare(right.id);
  });
}

function actionRank(decision: HayDecision) {
  if (decision.recommendation === "Cut Now") return 0;
  if (decision.recommendation === "Proceed With Caution") return 1;
  if (decision.bestWindow.exists) return 2;
  return 3;
}

function confidenceRank(decision: HayDecision) {
  if (!decision.bestWindow.exists) return 3;
  if (decision.bestWindow.confidence === "high") return 0;
  if (decision.bestWindow.confidence === "medium") return 1;
  return 2;
}
