// Purchase (DMS stock) entry maths and helpers.
//
// DMS prices purchase lines from the DP price (sent with pricingMode "mrp", a name kept
// so lines saved earlier still match; MRP itself is only stored for reference):
//   Qty         = pcs per box x boxes + loose pcs
//   Net amount  = DP x Qty
//   Discount %  = Trade + Primary + Cash (EVEREST companies) or a single Discount %
//   Taxable     = Net amount - discount
//   CGST = SGST = Taxable x GST% / 2   (GST % comes from the item, default 5)
//   Line total  = Taxable + CGST + SGST
//   Cost / pc   = Line total / Qty     (shown, incl. GST)
//               = Taxable / Qty        (excl. GST, saved as the purchase price)
// Keep in sync with calcMrpLine in backend/src/controllers/dmsStockController.js.

// Shared with the main site and its Purchase History "edit invoice" button.
export const DRAFT_KEY = "dms-manual-stock-draft";

export const DMS_STOCK_TEMPLATE_URL =
  "https://res.cloudinary.com/ddwp5cuhl/raw/upload/v1782977868/DMS_Stock_-_Copy_cgba8i.xlsx";

/** EVEREST and EVEREST (NEEVAN) use Trade / Primary / Cash discounts. */
export const isEverestCompany = (companyName) =>
  String(companyName || "").trim().toUpperCase().startsWith("EVEREST");

export const erpKey = (value) => String(value || "").trim().toLowerCase();

// ASSAM TEA CORPORATION: a line can be ticked "Free goods". The server saves it as its own item
// (ERP ID + "-FREE"), with its own stock and no purchase value. Keep in sync with
// backend/src/utils/freeGoods.js.
const FREE_GOODS_COMPANIES = ["ASSAM TEA CORPORATION"];
export const isFreeGoodsCompany = (companyName) =>
  FREE_GOODS_COMPANIES.includes(String(companyName || "").trim().replace(/\s+/g, " ").toUpperCase());
export const isFreeGoodsErp = (erpId) => String(erpId || "").trim().toUpperCase().endsWith("-FREE");

export const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const num = (value) => Number(value) || 0;
const clampPct = (value) => Math.min(100, Math.max(0, num(value)));
const trimNumber = (value) => {
  if (value == null || value === "") return "";
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : String(value);
};

export const emptyLine = () => ({
  productErpId: "",
  productName: "",
  variantName: "",
  itemCode: "",
  hsnCode: "",
  pcsPerBox: "",
  currentStockInCase: "",
  currentStockInPcs: "",
  batchNumber: "",
  mfgDate: "",
  expiryDate: "",
  mrp: "",
  dpPrice: "",
  discountPercent: "",
  tradeDiscountPercent: "",
  primaryDiscountPercent: "",
  cashDiscountPercent: "",
  gstPercent: "5",
  // Sale prices per piece; shown only for companies that make sale bills.
  // Left blank, the backend keeps the item's last known prices.
  wholesalePrice: "",
  retailPrice: "",
  sourceItemId: null,
  sourceDmsItemId: null,
  isFree: false,
});

/** Item details for a line, taken from the seller's item (Add Item). */
export const itemFields = (item) => ({
  productErpId: item.product_erp_id || "",
  productName: item.sku_name || "",
  variantName: item.variant_name || "",
  itemCode: item.item_code || "",
  hsnCode: item.hsn_code || "",
  pcsPerBox: item.pcs_per_box != null ? trimNumber(item.pcs_per_box) : "",
  gstPercent: item.gst_percent != null ? trimNumber(item.gst_percent) : "5",
  sourceItemId: item.id || null,
});

/** Total discount % for the line. */
export const lineDiscountPercent = (line, everest) =>
  clampPct(
    everest
      ? num(line.tradeDiscountPercent) + num(line.primaryDiscountPercent) + num(line.cashDiscountPercent)
      : line.discountPercent
  );

export function calcLine(line, everest) {
  const qty = num(line.pcsPerBox) * num(line.currentStockInCase) + num(line.currentStockInPcs);
  // Lines saved before DP was on the form used MRP as the base rate.
  // Free goods have no DP price, so every amount on them is 0.
  const dp = line.isFree ? 0 : num(line.dpPrice) || num(line.mrp);
  const discountPercent = lineDiscountPercent(line, everest);
  const gstPercent = line.gstPercent === "" || line.gstPercent == null ? 5 : clampPct(line.gstPercent);

  const net = dp * qty;
  const discountAmount = (net * discountPercent) / 100;
  const taxable = net - discountAmount;
  const cgst = (taxable * gstPercent) / 200;
  const sgst = cgst;
  return {
    qty,
    dp,
    net,
    discountPercent,
    discountAmount,
    taxable,
    gstPercent,
    cgst,
    sgst,
    totalGst: cgst + sgst,
    total: taxable + cgst + sgst,
    // Excl. GST: saved as the purchase price (other screens add GST on top of it).
    costPerPiece: qty ? taxable / qty : dp * (1 - discountPercent / 100),
    // Incl. GST: what one piece really costs = line total / qty.
    costPerPieceWithGst: qty ? (taxable + cgst + sgst) / qty : dp * (1 - discountPercent / 100) * (1 + gstPercent / 100),
  };
}

/** DP amt per piece = DP + GST (no discount). Free goods have none. */
export const dpAmtPerPiece = (line) => {
  if (line.isFree) return 0;
  const gst = line.gstPercent === "" || line.gstPercent == null ? 5 : clampPct(line.gstPercent);
  return num(line.dpPrice) * (1 + gst / 100);
};

/** Returns an error message, or "" when the line can be added. */
export function validateLine(line, everest) {
  if (!String(line.productErpId || "").trim()) return "Pick an item first.";
  if (!line.pcsPerBox) return "This item has no '1 box = pieces' value. Set it on the Add Item page.";
  if (!(Number(line.currentStockInCase) > 0) && !(Number(line.currentStockInPcs) > 0)) {
    return "Enter the number of boxes or loose pieces.";
  }
  if (!line.mrp || Number(line.mrp) <= 0) return "Enter a valid MRP.";
  if (!line.isFree && (!line.dpPrice || Number(line.dpPrice) <= 0)) return "Enter a valid DP price.";
  if (line.mfgDate && line.expiryDate && line.mfgDate > line.expiryDate) return "Expiry date must be after MFG date.";
  // Free goods: no DP, wholesale or retail price, so nothing more to check.
  if (line.isFree) return "";
  const parts = everest
    ? [line.tradeDiscountPercent, line.primaryDiscountPercent, line.cashDiscountPercent]
    : [line.discountPercent];
  if (parts.some((p) => p !== "" && (Number(p) < 0 || Number(p) > 100))) return "Discount must be between 0 and 100%.";
  if (lineDiscountPercent(line, everest) >= 100) return "Total discount can't be 100% or more.";
  if ([line.wholesalePrice, line.retailPrice].some((p) => p !== "" && p != null && Number(p) < 0)) {
    return "Sale prices can't be negative.";
  }
  // Blank sale prices can reuse the last saved price.
  const dp = Number(line.dpPrice);
  for (const [key, name] of [["wholesalePrice", "Wholesale"], ["retailPrice", "Retail"]]) {
    const p = line[key];
    if (p !== "" && p != null && Math.round(Number(p) * 10000) < Math.round(dp * 10000)) {
      return `${name} price can't be below the DP price of ${rupees(dp, 4)}.`;
    }
  }
  return "";
}

/** The object sent to the backend for one line. Also what the lines table shows. */
export function lineSnapshot(line, everest, isUpdate) {
  const c = calcLine(line, everest);
  const isFree = Boolean(line.isFree);
  // Free goods: same item details, but no purchase value (the server saves them at Rs. 0).
  const money = (v) => (isFree ? "0" : (Math.round(v * 10000) / 10000).toString());
  return {
    pricingMode: "mrp",
    productErpId: String(line.productErpId || "").trim(),
    productName: String(line.productName || "").trim(),
    variantName: String(line.variantName || "").trim(),
    itemCode: line.itemCode || "",
    hsnCode: line.hsnCode || "",
    pcsPerBox: line.pcsPerBox,
    currentStockInCase: line.currentStockInCase,
    currentStockInPcs: line.currentStockInPcs,
    totalCurrentStockInPcs: String(c.qty),
    batchNumber: line.batchNumber,
    mfgDate: line.mfgDate,
    expiryDate: line.expiryDate,
    mrp: line.mrp,
    dpPrice: isFree ? "" : line.dpPrice,
    discountPercent: String(c.discountPercent),
    tradeDiscountPercent: everest ? line.tradeDiscountPercent : "",
    primaryDiscountPercent: everest ? line.primaryDiscountPercent : "",
    cashDiscountPercent: everest ? line.cashDiscountPercent : "",
    gstPercent: String(c.gstPercent),
    wholesalePrice: isFree ? "" : line.wholesalePrice ?? "",
    retailPrice: isFree ? "" : line.retailPrice ?? "",
    isFree,
    price: money(c.net),
    discountAmount: money(c.discountAmount),
    taxableAmount: money(c.taxable),
    cgstAmount: money(c.cgst),
    sgstAmount: money(c.sgst),
    totalValue: money(c.total),
    pricePerPiece: money(c.costPerPiece),
    purchasePrice: money(c.costPerPiece),
    sourceItemId: line.sourceItemId || null,
    sourceDmsItemId: line.sourceDmsItemId || null,
    isUpdate: Boolean(isUpdate),
  };
}

export const loadDraft = () => {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
  } catch {
    return null;
  }
};

// Add Purchase stays mounted as a tab, so a draft written elsewhere (Purchase History's
// "Edit") is announced with this event and Add Purchase reloads it.
export const DRAFT_EVENT = "dms-purchase-draft";

// Lines added on Add Purchase that are not on the server yet (only kept in the draft).
export const unsavedLines = (draft) =>
  (Array.isArray(draft?.pendingItems) ? draft.pendingItems : []).filter((l) => !l.sourceDmsItemId);

const sameInvoice = (a, b) =>
  String(a?.manualCompanyId || "") === String(b?.manualCompanyId || "") &&
  String(a?.manualSellerId || "") === String(b?.manualSellerId || "") &&
  String(a?.manualInvoiceNumber || "").trim().toLowerCase() === String(b?.manualInvoiceNumber || "").trim().toLowerCase();

/**
 * Opens a saved invoice in Add Purchase. Lines already added to the same invoice but not
 * saved yet are kept. Returns an error message instead when Add Purchase holds unsaved
 * lines of another invoice (they would be lost).
 */
export function openInvoiceDraft(next) {
  const current = loadDraft();
  const pending = unsavedLines(current);
  if (pending.length && !sameInvoice(current, next)) {
    return `Add Purchase has ${pending.length} unsaved item${pending.length === 1 ? "" : "s"}${
      current?.manualInvoiceNumber ? ` for invoice ${current.manualInvoiceNumber}` : ""
    }. Save or discard them first.`;
  }
  // An unsaved line that replaced a saved one (same item, MRP and free / paid) wins over it.
  const keep = sameInvoice(current, next) ? pending : [];
  const lineKey = (l) =>
    `${String(l.productErpId || "").trim().toLowerCase()}|${(Math.round((Number(l.mrp) || 0) * 100) / 100).toFixed(2)}|${l.isFree ? "free" : "paid"}`;
  const replaced = new Set(keep.map(lineKey));
  const draft = {
    ...next,
    pendingItems: [...(next.pendingItems || []).filter((l) => !replaced.has(lineKey(l))), ...keep],
  };
  localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  window.dispatchEvent(new Event(DRAFT_EVENT));
  return "";
}

// ---- display helpers ----

export const rupees = (value, decimals = 2) =>
  `₹${Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;

export const qty = (value) => Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });

export const showDate = (value, withTime = false) => {
  if (!value) return "—";
  const s = String(value);
  const ymd = s.slice(0, 10);
  if (!withTime && /^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
    const [y, m, d] = ymd.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  }
  const date = new Date(s.replace(" ", "T"));
  if (Number.isNaN(date.getTime())) return s;
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};
