import db from '../config/db.js';

// EVEREST (NEEVAN) outlets carry the outlet's own ERP ID with "NEEV" at the end
// (EVWB-573826809 -> EVWB-573826809NEEV), so the same shop can also be an EVEREST outlet
// (ERP IDs are unique across all outlets). The invoice PDFs still print the plain ERP ID,
// so matching ignores the ending (see outletErpMatchKey).
export const NEEVAN_ERP_SUFFIX = 'NEEV';
const ERP_ID_MAX = 50; // staff_counters.outlet_erp_id is VARCHAR(50)

export const isNeevanCompany = (name) => /NEE?VAN/.test(String(name || '').toUpperCase().replace(/[^A-Z]/g, ''));

/** "NEEV" when every company of this staff member is EVEREST (NEEVAN), otherwise ''. */
export async function outletErpSuffixForStaff(staffId, executor = db) {
    const [rows] = await executor.query(
        `SELECT DISTINCT c.name
         FROM companies c
         WHERE c.id IN (SELECT company_id FROM staff_companies WHERE staff_id = ?)
            OR c.id = (SELECT company_id FROM staff WHERE id = ?)`,
        [staffId, staffId]
    );
    return rows.length && rows.every((row) => isNeevanCompany(row.name)) ? NEEVAN_ERP_SUFFIX : '';
}

/** Adds the suffix unless the ID already ends with it (also NEEV2, NEEV3 ... from copies). */
export function withOutletErpSuffix(erpId, suffix) {
    const id = String(erpId || '').trim();
    if (!id || !suffix) return id;
    if (new RegExp(`${suffix}\\d*$`, 'i').test(id)) return id;
    return `${id.slice(0, ERP_ID_MAX - suffix.length)}${suffix}`;
}

/** Comparison key for an ERP ID from an invoice PDF: letters/digits only, NEEV ending removed. */
export function outletErpMatchKey(erpId) {
    return String(erpId || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(new RegExp(`${NEEVAN_ERP_SUFFIX}\\d*$`), '');
}
