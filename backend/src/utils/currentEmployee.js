import db from '../config/db.js';

// After an employee handover (staff_handovers / staff_outlet_transfers) the outlet belongs to the
// new employee, but its old bills keep the employee who sold them. Lists and downloaded reports
// show the CURRENT employee with the earlier one in brackets, e.g. "ASHIK (prev: ABHISHEK SAHA)",
// and carry current_staff_id so filtering by the new employee finds those bills too.
//
// Only rows on handed-over outlets whose seller is not the outlet's employee now are touched:
// without a handover, rows come back unchanged.

let cache = { at: 0, owners: null };
const CACHE_MS = 30 * 1000;

async function getTransferredOutletOwners() {
    if (cache.owners && Date.now() - cache.at < CACHE_MS) return cache.owners;
    const [rows] = await db.query(
        `SELECT sc.id AS outlet_id, sc.staff_id, s.name AS staff_name
         FROM staff_counters sc
         JOIN staff s ON s.id = sc.staff_id
         WHERE sc.id IN (SELECT outlet_id FROM staff_outlet_transfers)`
    ).catch((error) => {
        // Table not created yet (server not restarted since the update): nothing handed over.
        if (error.code === 'ER_NO_SUCH_TABLE') return [[]];
        throw error;
    });
    cache = { at: Date.now(), owners: new Map(rows.map((row) => [Number(row.outlet_id), row])) };
    return cache.owners;
}

/** Call after a handover so lists show the new employee at once. */
export function clearCurrentEmployeeCache() {
    cache = { at: 0, owners: null };
}

/**
 * rows: objects with an outlet id and the seller's id / name.
 * Adds current_staff_id / current_staff_name (always) and previous_staff_id / previous_staff_name
 * (handed-over bills only); the name field becomes "CURRENT (prev: SELLER)".
 */
export async function withCurrentEmployee(rows, {
    outletKey = 'outlet_id',
    staffIdKey = 'staff_id',
    staffNameKey = 'staff_name',
} = {}) {
    if (!Array.isArray(rows) || rows.length === 0) return rows;
    const owners = await getTransferredOutletOwners();
    return rows.map((row) => {
        const owner = owners.get(Number(row?.[outletKey]));
        const sellerId = row?.[staffIdKey];
        if (!owner || sellerId == null || Number(sellerId) === Number(owner.staff_id)) {
            return { ...row, current_staff_id: sellerId ?? null, current_staff_name: row?.[staffNameKey] ?? null };
        }
        const sellerName = row[staffNameKey] || `Staff ${sellerId}`;
        return {
            ...row,
            [staffNameKey]: `${owner.staff_name} (prev: ${sellerName})`,
            current_staff_id: owner.staff_id,
            current_staff_name: owner.staff_name,
            previous_staff_id: sellerId,
            previous_staff_name: sellerName,
        };
    });
}
