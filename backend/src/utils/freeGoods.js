// Free goods (ASSAM TEA CORPORATION purchases): a purchase line ticked "Free goods" is saved as
// its own item, the product ERP ID + "-FREE" (AT001 -> AT001-FREE) and "(FREE)" after the name.
// Stock is kept per ERP ID everywhere (purchase, physical, current stock, requisitions), so free
// goods get their own stock and are only taken from that stock. They carry no purchase value and
// go out at Rs. 0.
export const FREE_GOODS_COMPANIES = new Set(['ASSAM TEA CORPORATION']);
export const FREE_ERP_SUFFIX = '-FREE';
const ERP_MAX = 100; // dms_stock_items.product_erp_id is VARCHAR(100)

export const isFreeGoodsCompany = (companyName) =>
    FREE_GOODS_COMPANIES.has(String(companyName || '').trim().replace(/\s+/g, ' ').toUpperCase());

export const isFreeGoodsErp = (erpId) => String(erpId || '').trim().toUpperCase().endsWith(FREE_ERP_SUFFIX);

/** AT001 -> AT001-FREE (unchanged when it already ends in -FREE). */
export function freeGoodsErp(erpId) {
    const id = String(erpId || '').trim();
    if (!id || isFreeGoodsErp(id)) return id;
    return `${id.slice(0, ERP_MAX - FREE_ERP_SUFFIX.length)}${FREE_ERP_SUFFIX}`;
}

/** "Assam Tea 250g" -> "Assam Tea 250g (FREE)". */
export function freeGoodsName(name) {
    const text = String(name || '').trim();
    if (!text || /\(FREE\)\s*$/i.test(text)) return text;
    return `${text.slice(0, 248)} (FREE)`;
}

/** The ERP ID without the -FREE ending (for HSN / item lookups). */
export const paidErp = (erpId) => (isFreeGoodsErp(erpId)
    ? String(erpId).trim().slice(0, -FREE_ERP_SUFFIX.length)
    : String(erpId || '').trim());
