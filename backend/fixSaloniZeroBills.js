// One-time fix: put SALONI requisitions and bills on the Retail price.
//
// SALONI is billed at the Retail price only. Before that rule, some SALONI requisitions took
// Price per piece (e.g. M OIL BTL 200 ML at 36.48 instead of Retail 40) and some bills were
// saved with rate 0. This script:
//   1. Requisitions (not cancelled): each paid line whose rate is not the Retail price gets
//      rate = Retail (same lot lookup as new requisitions), amount = qty x rate.
//   2. Bills made from those requisitions (staff_sales): the matching line gets
//      rate = Retail + GST (how a bill line is made from a requisition line), amount = qty x rate,
//      but only if the line still has the old price (old rate, old rate + GST, or 0).
//   3. Other SALONI bills with rate 0 / amount 0: rate = Retail, amount = qty x rate.
//   A bill's price and balance go up or down by the change, so payments already collected stay.
// Never uses Price per piece, DP or Wholesale. A product with no Retail price is listed and skipped.
//
//   node fixSaloniZeroBills.js            -> only lists what would change
//   node fixSaloniZeroBills.js --apply    -> makes the change (one transaction)
//
// Run from the backend folder (uses DB_NAME from backend/.env). Take a database backup before --apply.
import db from './src/config/db.js';
import DmsStockModel from './src/models/dmsStockModel.js';
import { lotPrices } from './src/utils/stockLots.js';

const APPLY = process.argv.includes('--apply');
const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const key = (value) => String(value || '').trim().toLowerCase();
const same = (a, b) => Math.abs(Number(a) - Number(b)) < 0.011;
const day = (value) => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '').slice(0, 10));
const parseItems = (value) => {
    try {
        const items = typeof value === 'string' ? JSON.parse(value) : value;
        return Array.isArray(items) ? items : [];
    } catch {
        return [];
    }
};

const conn = await db.getConnection();
try {
    const [[company]] = await conn.query("SELECT id, name FROM companies WHERE UPPER(TRIM(name)) = 'SALONI' LIMIT 1");
    if (!company) throw new Error('Company SALONI not found.');

    // Retail price per product (and per MRP lot), from the latest SALONI DMS stock.
    const stock = new Map((await DmsStockModel.getLatestItemsByCompanyId(company.id, 2000))
        .map((row) => [key(row.product_erp_id), row]));
    // A product code another company also stocks is left alone on bills not tied to a SALONI requisition.
    const [sharedRows] = await conn.query(
        `SELECT DISTINCT LOWER(TRIM(dsi.product_erp_id)) AS erp_key
         FROM dms_stock_items dsi JOIN dms_stock_imports i ON i.id = dsi.import_id
         WHERE i.company_id <> ? AND dsi.product_erp_id IS NOT NULL`,
        [company.id]
    );
    const shared = new Set(sharedRows.map((row) => row.erp_key));
    const retailOf = (erpId, mrp) => {
        const row = stock.get(key(erpId));
        if (!row) return 0;
        const lot = Number(mrp) > 0 ? lotPrices({ mrp: Number(mrp) }, row).retail_price : 0;
        return round2(Number(lot) || Number(row.retail_price) || 0);
    };

    const reqFixes = [];      // { id, number, items, oldTotal, newTotal }
    const reqLineReport = [];
    const billLineFixes = new Map(); // staff_sale_items.id -> { saleId, invoice, product, qty, oldRate, newRate, oldTotal, newTotal }
    const missing = [];

    // ---- 1 + 2: requisitions and the bills made from them ----
    const [requisitions] = await conn.query(
        `SELECT id, requisition_number, status, items, total_amount, invoiced_sale_id, created_at
         FROM purchase_requisitions WHERE company_id = ? AND status <> 'cancelled' ORDER BY id`,
        [company.id]
    );
    for (const requisition of requisitions) {
        const items = parseItems(requisition.items);
        const oldRates = new Map(); // erp -> [old requisition rates]
        let changed = false;
        const nextItems = items.map((item) => {
            if (item.is_free || item.priceType === 'free') return item;
            const retail = retailOf(item.product_erp_id, item.mrp);
            if (!(retail > 0)) {
                missing.push({ where: `Requisition ${requisition.requisition_number}`, product: item.product_erp_id, name: item.product_name });
                return item;
            }
            if (same(item.rate, retail) && item.priceType === 'retail') return item;
            const quantity = Number(item.quantity) || 0;
            const erp = key(item.product_erp_id);
            oldRates.set(erp, [...(oldRates.get(erp) || []), { rate: Number(item.rate) || 0, gst: Number(item.gst_percent) || 5, retail }]);
            reqLineReport.push({
                requisition: requisition.requisition_number, status: requisition.status, product: item.product_erp_id,
                mrp: Number(item.mrp), qty: quantity, oldRate: Number(item.rate) || 0, newRate: retail,
                oldAmount: round2(item.amount), newAmount: round2(quantity * retail),
            });
            changed = true;
            return { ...item, priceType: 'retail', rate: retail, retail_price: retail, amount: round2(quantity * retail) };
        });
        if (!changed) continue;
        const newTotal = round2(nextItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0));
        reqFixes.push({ id: requisition.id, number: requisition.requisition_number, items: nextItems, oldTotal: Number(requisition.total_amount), newTotal });

        if (!requisition.invoiced_sale_id) continue;
        const [billLines] = await conn.query(
            `SELECT i.id, i.product_erp_id, i.qty, i.rate, i.line_total, ss.invoice_number
             FROM staff_sale_items i JOIN staff_sales ss ON ss.id = i.sale_id
             WHERE i.sale_id = ? AND COALESCE(ss.packaging_status, '') <> 'cancelled'`,
            [requisition.invoiced_sale_id]
        );
        for (const line of billLines) {
            const olds = oldRates.get(key(line.product_erp_id));
            if (!olds?.length) continue;
            // Only a line that still carries the old price (before or after GST, or 0).
            const match = olds.find((old) => Number(line.rate) === 0
                || same(line.rate, old.rate) || same(line.rate, round2(old.rate * (1 + old.gst / 100))));
            if (!match) continue;
            const withGst = same(line.rate, match.rate) && Number(line.rate) !== 0 ? false : true;
            const newRate = withGst ? round2(match.retail * (1 + match.gst / 100)) : match.retail;
            billLineFixes.set(line.id, {
                saleId: requisition.invoiced_sale_id, invoice: line.invoice_number, product: line.product_erp_id,
                qty: Number(line.qty), oldRate: Number(line.rate), newRate,
                oldTotal: Number(line.line_total), newTotal: round2(Number(line.qty) * newRate),
            });
        }
    }

    // ---- 3: other SALONI bills with rate 0 / amount 0 ----
    const [zeroLines] = await conn.query(
        `SELECT i.id, i.sale_id, ss.invoice_number, i.product_erp_id, i.product_name, i.qty, i.rate, i.line_total
         FROM staff_sale_items i JOIN staff_sales ss ON ss.id = i.sale_id
         WHERE (i.rate = 0 OR i.line_total = 0) AND i.qty > 0
           AND COALESCE(ss.packaging_status, '') <> 'cancelled'
           AND (
               EXISTS (SELECT 1 FROM purchase_requisitions pr WHERE pr.invoiced_sale_id = ss.id AND pr.company_id = ?)
               OR EXISTS (SELECT 1 FROM staff_companies sc WHERE sc.staff_id = ss.staff_id AND sc.company_id = ?)
           )`,
        [company.id, company.id]
    );
    for (const line of zeroLines) {
        if (billLineFixes.has(line.id)) continue;
        const erp = key(line.product_erp_id);
        if (!stock.has(erp) || shared.has(erp)) continue; // not (only) a SALONI product
        const retail = retailOf(line.product_erp_id, 0);
        if (!(retail > 0)) {
            missing.push({ where: `Bill ${line.invoice_number}`, product: line.product_erp_id, name: line.product_name });
            continue;
        }
        billLineFixes.set(line.id, {
            saleId: line.sale_id, invoice: line.invoice_number, product: line.product_erp_id,
            qty: Number(line.qty), oldRate: Number(line.rate), newRate: retail,
            oldTotal: Number(line.line_total), newTotal: round2(Number(line.qty) * retail),
        });
    }

    const bySale = new Map();
    for (const fix of billLineFixes.values()) {
        bySale.set(fix.saleId, round2((bySale.get(fix.saleId) || 0) + fix.newTotal - fix.oldTotal));
    }
    const saleIds = [...bySale.keys()];
    const [sales] = saleIds.length
        ? await conn.query('SELECT id, invoice_number, sale_date, price, paid_amount, balance_amount FROM staff_sales WHERE id IN (?)', [saleIds])
        : [[]];

    console.log(`\n1) SALONI requisition lines to put on Retail: ${reqLineReport.length} in ${reqFixes.length} requisition(s)`);
    if (reqLineReport.length) console.table(reqLineReport);
    console.log(`\n2+3) SALONI bill lines to fix: ${billLineFixes.size} on ${bySale.size} bill(s)`);
    if (billLineFixes.size) console.table([...billLineFixes.values()].map(({ saleId, ...row }) => row));
    if (sales.length) {
        console.table(sales.map((sale) => {
            const delta = bySale.get(sale.id);
            return {
                bill: sale.invoice_number, date: day(sale.sale_date), oldPrice: Number(sale.price), newPrice: round2(Number(sale.price) + delta),
                paid: Number(sale.paid_amount), oldBalance: Number(sale.balance_amount), newBalance: round2(Number(sale.balance_amount) + delta),
            };
        }));
    }
    if (missing.length) {
        console.log(`\n${missing.length} line(s) skipped: no Retail price in DMS stock. Enter the Retail Price in DMS Entry, then run again.`);
        console.table(missing);
    }

    if (!APPLY) {
        console.log('\nNothing changed. Run again with --apply to save.');
    } else if (reqFixes.length || billLineFixes.size) {
        await conn.beginTransaction();
        for (const fix of reqFixes) {
            await conn.execute(
                'UPDATE purchase_requisitions SET items = ?, total_amount = ? WHERE id = ?',
                [JSON.stringify(fix.items), fix.newTotal, fix.id]
            );
        }
        for (const [itemId, fix] of billLineFixes) {
            await conn.execute('UPDATE staff_sale_items SET rate = ?, line_total = ? WHERE id = ?', [fix.newRate, fix.newTotal, itemId]);
        }
        for (const [saleId, delta] of bySale) {
            await conn.execute('UPDATE staff_sales SET price = price + ?, balance_amount = balance_amount + ? WHERE id = ?', [delta, delta, saleId]);
        }
        await conn.commit();
        console.log(`\nSaved: ${reqFixes.length} requisition(s), ${billLineFixes.size} bill line(s) on ${bySale.size} bill(s).`);
    }
} catch (error) {
    await conn.rollback().catch(() => {});
    console.error('Failed, nothing saved:', error.message);
    process.exitCode = 1;
} finally {
    conn.release();
    await db.end();
}
