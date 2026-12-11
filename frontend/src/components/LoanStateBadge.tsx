import {
  LOAN_STATE_LABEL,
  loanStateClass,
  type LoanState,
} from "../lib/loan-state";

type Props = {
  state: LoanState;
};

export function LoanStateBadge({ state }: Props) {
  return (
    <span
      className={loanStateClass(state)}
      data-testid={`loan-state-${state}`}
      data-state={state}
    >
      {LOAN_STATE_LABEL[state]}
    </span>
  );
}
