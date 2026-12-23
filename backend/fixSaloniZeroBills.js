// One-time fix: SALONI bills (staff_sales) saved with rate 0 / amount 0 on some lines.
// Each such line gets the product's Retail price from the latest SALONI DMS stock
// (Retail only: never Price per piece, DP or Wholesale), and amount = qty x rate. The bill's price and balance go up by the amount added, so
// payments already collected are kept.
//
//   node fixSaloniZeroBills.js            -> only lists what would change
//   node fixSaloniZeroBills.js --apply    -> makes the change (one transaction)
//
// Uses DB_NAME from backend/.env. Take a database backup before --apply.
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

dotenv.config();
const APPLY = process.argv.includes('--apply');
const round2 = (value) => Math.round(value * 100) / 100;

const conn = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
});

try {
    const [[company]] = await conn.query("SELECT id, name FROM companies WHERE UPPER(TRIM(name)) = 'SALONI' LIMIT 1");
    if (!company) throw new Error('Company SALONI not found.');

    // Latest SALONI stock line per product (same rule as the requisition price lookup).
    const [stockRows] = await conn.query(
        `SELECT LOWER(TRIM(dsi.product_erp_id)) AS erp_key, dsi.retail_price
         FROM dms_stock_items dsi
         JOIN dms_stock_imports i ON i.id = dsi.import_id
         JOIN (SELECT LOWER(TRIM(dsi2.product_erp_id)) AS erp_key, MAX(dsi2.id) AS latest_id
               FROM dms_stock_items dsi2 JOIN dms_stock_imports i2 ON i2.id = dsi2.import_id
               WHERE i2.company_id = ? AND dsi2.product_erp_id IS NOT NULL
               GROUP BY LOWER(TRIM(dsi2.product_erp_id))) latest ON latest.latest_id = dsi.id
         WHERE i.company_id = ?`,
        [company.id, company.id]
    );
    // A product code that another company also stocks is left alone: we could not be
    // sure the bill line is a SALONI item.
    const [sharedRows] = await conn.query(
        `SELECT DISTINCT LOWER(TRIM(dsi.product_erp_id)) AS erp_key
         FROM dms_stock_items dsi JOIN dms_stock_imports i ON i.id = dsi.import_id
         WHERE i.company_id <> ? AND dsi.product_erp_id IS NOT NULL`,
        [company.id]
    );
    const sharedKeys = new Set(sharedRows.map((row) => row.erp_key));
    const priceOf = new Map(stockRows
        .filter((row) => !sharedKeys.has(row.erp_key))
        .map((row) => [
            row.erp_key,
            Number(row.retail_price) || 0,
        ]));
    const sharedSaloni = stockRows.filter((row) => sharedKeys.has(row.erp_key)).map((row) => row.erp_key);
    if (sharedSaloni.length) {
        console.log(`Skipping ${sharedSaloni.length} SALONI product code(s) also used by another company: ${sharedSaloni.join(', ')}`);
    }

    // Zero lines on active bills that belong to SALONI: the bill came from a SALONI
    // requisition, or its staff member is assigned to SALONI and the product is a SALONI product.
    const [lines] = await conn.query(
        `SELECT i.id AS item_id, i.sale_id, ss.invoice_number, ss.sale_date, ss.price, ss.paid_amount,
                ss.balance_amount, i.product_erp_id, i.product_name, i.qty, i.rate, i.line_total
         FROM staff_sale_items i
         JOIN staff_sales ss ON ss.id = i.sale_id
         WHERE (i.rate = 0 OR i.line_total = 0) AND i.qty > 0
           AND COALESCE(ss.packaging_status, '') <> 'cancelled'
           AND (
               EXISTS (SELECT 1 FROM purchase_requisitions pr WHERE pr.invoiced_sale_id = ss.id AND pr.company_id = ?)
               OR EXISTS (SELECT 1 FROM staff_companies sc WHERE sc.staff_id = ss.staff_id AND sc.company_id = ?)
           )
         ORDER BY ss.sale_date, ss.id, i.sort_order, i.id`,
        [company.id, company.id]
    );

    const fixes = [];
    const missing = [];
    for (const line of lines) {
        const key = String(line.product_erp_id || '').trim().toLowerCase();
        if (!priceOf.has(key)) continue; // not a SALONI product
        const rate = priceOf.get(key);
        if (!(rate > 0)) {
            missing.push(line);
            continue;
        }
        fixes.push({ ...line, newRate: rate, newTotal: round2(Number(line.qty) * rate) });
    }

    const bySale = new Map();
    for (const fix of fixes) {
        const entry = bySale.get(fix.sale_id) || { ...fix, added: 0, count: 0 };
        entry.added = round2(entry.added + fix.newTotal - Number(fix.line_total));
        entry.count += 1;
        bySale.set(fix.sale_id, entry);
    }

    console.log(`\nSALONI lines to fix: ${fixes.length} on ${bySale.size} bill(s)\n`);
    console.table(fixes.map((f) => ({
        bill: f.invoice_number, date: f.sale_date?.toISOString?.().slice(0, 10) ?? f.sale_date,
        product: f.product_erp_id, qty: Number(f.qty), oldRate: Number(f.rate), newRate: f.newRate,
        oldAmount: Number(f.line_total), newAmount: f.newTotal,
    })));
    console.table([...bySale.values()].map((s) => ({
        bill: s.invoice_number, lines: s.count, oldPrice: Number(s.price), newPrice: round2(Number(s.price) + s.added),
        paid: Number(s.paid_amount), oldBalance: Number(s.balance_amount), newBalance: round2(Number(s.balance_amount) + s.added),
    })));
    if (missing.length) {
        console.log(`\n${missing.length} line(s) skipped: no Retail price in DMS stock. Update DMS Entry, then run again.`);
        console.table(missing.map((m) => ({ bill: m.invoice_number, product: m.product_erp_id, name: m.product_name, qty: Number(m.qty) })));
    }

    if (!APPLY) {
        console.log('\nNothing changed. Run again with --apply to save these amounts.');
    } else if (fixes.length) {
        await conn.beginTransaction();
        for (const fix of fixes) {
            await conn.execute('UPDATE staff_sale_items SET rate = ?, line_total = ? WHERE id = ?', [fix.newRate, fix.newTotal, fix.item_id]);
        }
        for (const sale of bySale.values()) {
            await conn.execute(
                'UPDATE staff_sales SET price = price + ?, balance_amount = balance_amount + ? WHERE id = ?',
                [sale.added, sale.added, sale.sale_id]
            );
        }
        await conn.commit();
        console.log(`\nSaved: ${fixes.length} line(s) on ${bySale.size} bill(s).`);
    }
} catch (error) {
    await conn.rollback().catch(() => {});
    console.error('Failed, nothing saved:', error.message);
    process.exitCode = 1;
} finally {
    await conn.end();
}
