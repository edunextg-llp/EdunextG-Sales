import db from '../config/db.js';

/**
 * Adds assigned_by_name, assigned_by_employee_id and assigned_by_role to each delivery row:
 * the person who last gave this bill to the current holder. That is whoever set it
 * Out for Delivery (staff_sale_status_history), or the delivery boy who transferred it to
 * them (delivery_transfers), whichever happened later.
 *
 * holder: { deliveryBoyId } for a delivery boy, { staffId } for a marketing staff.
 * Employee ID is the login ID: staff.login_id, delivery_boys.delivery_login_id, or the
 * admin username.
 */
export async function attachAssignedBy(rows, { deliveryBoyId = null, staffId = null } = {}) {
    if (!rows?.length) return rows;
    const ids = [...new Set(rows.map((row) => Number(row.id)).filter((id) => Number.isSafeInteger(id) && id > 0))];
    if (!ids.length) return rows;
    const marks = ids.map(() => '?').join(',');

    try {
        const [history] = await db.query(
            `SELECT h.sale_id, h.changed_by_type AS type, h.changed_by_id AS actor_id, h.changed_at AS at, h.id
             FROM staff_sale_status_history h
             WHERE h.sale_id IN (${marks}) AND h.status = 'out_for_delivery' AND h.changed_by_type IS NOT NULL`,
            ids
        );
        const [transfers] = await db.query(
            `SELECT dt.sale_id, 'delivery_boy' AS type, dt.from_delivery_boy_id AS actor_id, dt.transferred_at AS at, dt.id
             FROM delivery_transfers dt
             WHERE dt.sale_id IN (${marks}) AND ${deliveryBoyId ? 'dt.to_delivery_boy_id = ?' : 'dt.to_staff_id = ?'}`,
            [...ids, deliveryBoyId || staffId]
        );

        // Latest event per sale (ties: the transfer wins, it always follows the dispatch).
        const latest = new Map();
        const consider = (event, rank) => {
            const current = latest.get(event.sale_id);
            const at = new Date(event.at).getTime();
            if (!current || at > current.at || (at === current.at && rank >= current.rank)) {
                latest.set(event.sale_id, { ...event, at, rank });
            }
        };
        history.forEach((event) => consider(event, 0));
        transfers.forEach((event) => consider(event, 1));
        if (!latest.size) return rows;

        const idsOf = (type) => [...new Set([...latest.values()].filter((e) => e.type === type).map((e) => Number(e.actor_id)))];
        const lookup = async (type, sql) => {
            const list = idsOf(type);
            if (!list.length) return new Map();
            const [people] = await db.query(sql.replace('?', list.map(() => '?').join(',')), list);
            return new Map(people.map((p) => [Number(p.id), p]));
        };
        const admins = await lookup('admin', 'SELECT id, username AS code FROM admins WHERE id IN (?)');
        const staff = await lookup('staff', 'SELECT id, name, login_id AS code FROM staff WHERE id IN (?)');
        const boys = await lookup('delivery_boy', 'SELECT id, name, role, delivery_login_id AS code FROM delivery_boys WHERE id IN (?)');

        return rows.map((row) => {
            const event = latest.get(Number(row.id));
            if (!event) return row;
            const id = Number(event.actor_id);
            let person = null;
            if (event.type === 'admin' && admins.has(id)) person = { name: 'Admin', code: admins.get(id).code, role: 'Admin' };
            if (event.type === 'staff' && staff.has(id)) person = { ...staff.get(id), role: 'Marketing staff' };
            if (event.type === 'delivery_boy' && boys.has(id)) {
                const boy = boys.get(id);
                person = { ...boy, role: boy.role === 'packaging_staff' ? 'Packaging staff' : 'Delivery boy' };
            }
            if (!person) return row;
            return {
                ...row,
                assigned_by_name: person.name || null,
                assigned_by_employee_id: person.code || null,
                assigned_by_role: person.role,
            };
        });
    } catch (error) {
        // Never fail the delivery list over this label.
        console.error('Could not resolve who assigned the deliveries:', error);
        return rows;
    }
}
