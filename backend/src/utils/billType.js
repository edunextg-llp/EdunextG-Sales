// Every bill, requisition and distributor order is marked Cash or Credit when it is made.
// It is only a label: it records no payment (payment_mode is how money was received).
// NULL on rows saved before this was added.
export const BILL_TYPES = ['cash', 'credit'];

export const parseBillType = (value) => {
    const type = String(value ?? '').trim().toLowerCase();
    return BILL_TYPES.includes(type) ? type : null;
};
