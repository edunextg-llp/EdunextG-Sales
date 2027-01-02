// Every bill and requisition is marked Cash or Credit when it is made. A label only: it
// records no payment. Empty on rows saved before this was added.
export const BILL_TYPE_OPTIONS = [
  { value: "cash", label: "Cash" },
  { value: "credit", label: "Credit" },
];

export const billTypeLabel = (value, empty = "—") =>
  BILL_TYPE_OPTIONS.find((option) => option.value === value)?.label || empty;
