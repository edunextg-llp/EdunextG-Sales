// One-time update: EVEREST (NEEVAN) outlets get "NEEV" at the end of their ERP ID
// (EVWB-573826809 -> EVWB-573826809NEEV). Only outlets of staff whose every company is
// EVEREST (NEEVAN). IDs already ending in NEEV are left alone. If the new ID is already
// used, 2, 3 ... is added (EVWB-573826809NEEV2).
// Other tables that keep an outlet's ERP ID as text (overdue permissions / requests, other-day
// requests, ...) are updated from the old ID to the new one in the same transaction.
// Backup tables (name contains "backup") are not touched.
//
//   node addNeevanErpSuffix.js            -> only lists what would change
//   node addNeevanErpSuffix.js --apply    -> saves it
//
// Run from the backend folder (uses DB_NAME from backend/.env). Take a database backup before --apply.
import db from './src/config/db.js';
import { NEEVAN_ERP_SUFFIX, isNeevanCompany, withOutletErpSuffix } from './src/utils/outletErpId.js';

const APPLY = process.argv.includes('--apply');
const ERP_ID_MAX = 50;
const lower = (value) => String(value || '').trim().toLowerCase();

const conn = await db.getConnection();
try {
    const [companies] = await conn.query('SELECT id, name FROM companies');
    const neevanIds = companies.filter((c) => isNeevanCompany(c.name)).map((c) => Number(c.id));
    if (!neevanIds.length) throw new Error('Company EVEREST (NEEVAN) not found.');

    // Staff whose companies are all EVEREST (NEEVAN) (same rule as new outlets).
    const [staffRows] = await conn.query(
        `SELECT s.id, s.name, s.company_id, GROUP_CONCAT(DISTINCT sc.company_id) AS company_ids
         FROM staff s
         LEFT JOIN staff_companies sc ON sc.staff_id = s.id
         GROUP BY s.id`
    );
    const neevanStaff = staffRows.filter((row) => {
        const ids = new Set(String(row.company_ids || '').split(',').map(Number).filter((id) => id > 0));
        if (Number(row.company_id) > 0) ids.add(Number(row.company_id));
        return ids.size > 0 && [...ids].every((id) => neevanIds.includes(id));
    });
    const staffName = new Map(neevanStaff.map((row) => [Number(row.id), row.name]));

    const [outlets] = neevanStaff.length
        ? await conn.query(
            'SELECT id, staff_id, day, outlet_erp_id, outlet_name FROM staff_counters WHERE staff_id IN (?) ORDER BY staff_id, id',
            [neevanStaff.map((row) => row.id)]
        )
        : [[]];
    const [allIds] = await conn.query('SELECT id, outlet_erp_id FROM staff_counters');
    const used = new Map(allIds.map((row) => [lower(row.outlet_erp_id), Number(row.id)]));

    const changes = [];
    let alreadyDone = 0;
    for (const outlet of outlets) {
        const oldId = String(outlet.outlet_erp_id || '').trim();
        if (!oldId) continue;
        const base = withOutletErpSuffix(oldId, NEEVAN_ERP_SUFFIX);
        if (base === oldId) {
            alreadyDone += 1;
            continue;
        }
        let newId = base;
        for (let n = 2; used.has(lower(newId)) && used.get(lower(newId)) !== Number(outlet.id); n += 1) {
            newId = `${base.slice(0, ERP_ID_MAX - String(n).length)}${n}`;
        }
        used.delete(lower(oldId));
        used.set(lower(newId), Number(outlet.id));
        changes.push({ id: outlet.id, staff: staffName.get(Number(outlet.staff_id)), day: outlet.day, outlet: outlet.outlet_name, oldId, newId });
    }

    // Other tables with an outlet_erp_id text column (backup copies stay as they were).
    const [linked] = await conn.query(
        `SELECT TABLE_NAME AS name FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME = 'outlet_erp_id'
           AND TABLE_NAME <> 'staff_counters' AND TABLE_NAME NOT LIKE '%backup%'`
    );
    const linkedCounts = [];
    if (changes.length) {
        for (const { name } of linked) {
            const [[row]] = await conn.query(
                `SELECT COUNT(*) AS n FROM \`${name}\` WHERE LOWER(TRIM(outlet_erp_id)) IN (?)`,
                [changes.map((c) => lower(c.oldId))]
            );
            if (Number(row.n)) linkedCounts.push({ table: name, rows: Number(row.n) });
        }
    }

    console.log(`\nEVEREST (NEEVAN) staff: ${neevanStaff.map((row) => row.name).join(', ') || '-'}`);
    console.log(`Outlets to update: ${changes.length} (already ending in ${NEEVAN_ERP_SUFFIX}: ${alreadyDone})`);
    if (changes.length) console.table(changes.slice(0, 50));
    if (changes.length > 50) console.log(`... and ${changes.length - 50} more`);
    if (linkedCounts.length) {
        console.log('\nOther records that keep these ERP IDs (updated too):');
        console.table(linkedCounts);
    }

    if (!APPLY) {
        console.log('\nNothing changed. Run again with --apply to save.');
    } else if (changes.length) {
        await conn.beginTransaction();
        for (const change of changes) {
            await conn.execute('UPDATE staff_counters SET outlet_erp_id = ? WHERE id = ?', [change.newId, change.id]);
            for (const { table } of linkedCounts) {
                await conn.execute(
                    `UPDATE \`${table}\` SET outlet_erp_id = ? WHERE LOWER(TRIM(outlet_erp_id)) = ?`,
                    [change.newId, lower(change.oldId)]
                );
            }
        }
        await conn.commit();
        console.log(`\nSaved: ${changes.length} outlet ERP ID(s) now end in ${NEEVAN_ERP_SUFFIX}.`);
    }
} catch (error) {
    await conn.rollback().catch(() => {});
    console.error('Failed, nothing saved:', error.message);
    process.exitCode = 1;
} finally {
    conn.release();
    await db.end();
}
