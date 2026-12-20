// What finance does next about each kind of exception: the chase, in the
// trade's own words. Keyed by the issue labels the API puts in exceptions.csv
// (backend/src/recon/issues.ts); a label not listed here simply shows no step.

const NEXT_STEP: Record<string, string> = {
  SETTLEMENT_NOT_IN_BANK: "Trace the UTR with the bank and the gateway",
  SETTLEMENT_BANK_MISMATCH: "Ask the bank about the difference",
  CAPTURED_NOT_SETTLED: "Ask the gateway when it will pay out",
  ORDER_PAID_PAYMENT_FAILED: "Collect payment, or cancel the order",
  DUPLICATE_PAYMENT: "Refund the second charge",
  REFUND_FAILED: "Retry the refund to the customer",
  COD_REMITTANCE_OVERDUE: "Chase the courier for the cash",
  COD_SHORT_REMITTANCE: "Claim the shortfall from the courier",
  COD_REMITTANCE_NOT_IN_BANK: "Ask the courier for proof of transfer",
  COD_BANK_MISMATCH: "Ask the bank about the difference",
  WON_DISPUTE_DEDUCTED: "Claim the deduction back from the gateway",
  AMOUNT_MISMATCH: "Refund the overcharge, or collect the rest",
  PAYMENT_WITHOUT_ORDER: "Find the order, or refund the customer",
  CHARGEBACK_LOST: "Write it off, or recover it from the customer",
  DISPUTE_OPEN: "Send the gateway evidence before the deadline",
  SETTLED_PAYMENT_UNKNOWN: "Ask the gateway what the payment was for",
  SETTLEMENT_LINE_MISMATCH: "Ask the gateway about the difference",
  UNEXPLAINED_DEDUCTION: "Ask the gateway what it deducted",
  REFUND_NOT_DEDUCTED: "Check it comes off a later payout",
  GATEWAY_RECORD_CONFLICT: "Check the payment in the gateway's dashboard",
  COD_COLLECTED_MISMATCH: "Check what the courier collected",
  UNMATCHED_BANK_CREDIT: "Find out who sent the money",
};

export const nextStep = (type: string): string | undefined => NEXT_STEP[type];
