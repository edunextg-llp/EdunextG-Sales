import { resolveGoogleMapsCoordinates } from '../utils/googleMapsLocation.js';
import db from '../config/db.js';
import { attachAssignedBy } from '../utils/assignedBy.js';
import StaffModel from './staffModel.js';
import { actorParams } from '../utils/requestContext.js';
import bcrypt from 'bcryptjs';
import { PERMISSION_KEYS, approverRuleFromRow, permissionColumnsSql, permissionsFromRow } from '../utils/permissionKeys.js';
import {
    decryptDeliveryPasscode,
    encryptDeliveryPasscode,
    formatDeliveryLoginId,
    generateDeliveryPasscode,
} from '../utils/deliveryCredentials.js';

class DeliveryBoyModel {
    static formatLoginId(id) {
        return formatDeliveryLoginId(id);
    }

    static generatePasscode() {
        return generateDeliveryPasscode();
    }

    static async create(name, contactNo, companyId = null, role = 'delivery_boy', aadharNo = null) {
        const deliveryPasscode = DeliveryBoyModel.generatePasscode();
        const passcodeHash = await bcrypt.hash(deliveryPasscode, 10);
        const encryptedPasscode = encryptDeliveryPasscode(deliveryPasscode);
        const connection = await db.getConnection();

        try {
            await connection.beginTransaction();
            const normalizedRole = role === 'packaging_staff' ? 'packaging_staff' : 'delivery_boy';
            const [result] = await connection.execute(
                `INSERT INTO delivery_boys (
                    name, contact_no, company_id, delivery_passcode_hash,
                    delivery_passcode, role, aadhar_no
                ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [name, contactNo, companyId, passcodeHash, encryptedPasscode, normalizedRole, aadharNo]
            );
            const deliveryLoginId = DeliveryBoyModel.formatLoginId(result.insertId);
            await connection.execute(
                'UPDATE delivery_boys SET delivery_login_id = ? WHERE id = ?',
                [deliveryLoginId, result.insertId]
            );
            await connection.commit();
            return {
                deliveryBoyId: result.insertId,
                deliveryLoginId,
                passcode: deliveryPasscode,
            };
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    static async setCompanies(deliveryBoyId, companyIds = []) {
        await db.execute('DELETE FROM delivery_boy_companies WHERE delivery_boy_id = ?', [
            deliveryBoyId,
        ]);

        const uniqueCompanyIds = [...new Set(companyIds.filter(Boolean))];
        for (const companyId of uniqueCompanyIds) {
            await db.execute(
                'INSERT IGNORE INTO delivery_boy_companies (delivery_boy_id, company_id) VALUES (?, ?)',
                [deliveryBoyId, companyId]
            );
        }
    }

    static async getAll(includeInactive = false) {
        const activeClause = includeInactive ? '' : 'WHERE db.is_active = 1';
        const [rows] = await db.execute(
            `SELECT db.id, db.name, db.contact_no, db.company_id, db.delivery_login_id,
                    db.delivery_passcode, db.delivery_passcode_hash,
                    db.role, db.is_active, db.aadhar_no,
                    COALESCE(dbc.company_names, c.name) AS company_name,
                    dbc.company_ids
             FROM delivery_boys db
             LEFT JOIN companies c ON c.id = db.company_id
             LEFT JOIN (
                 SELECT dbc.delivery_boy_id,
                        GROUP_CONCAT(c2.name ORDER BY c2.name SEPARATOR ', ') AS company_names,
                        GROUP_CONCAT(c2.id ORDER BY c2.name) AS company_ids
                 FROM delivery_boy_companies dbc
                 INNER JOIN companies c2 ON c2.id = dbc.company_id
                 GROUP BY dbc.delivery_boy_id
             ) dbc ON dbc.delivery_boy_id = db.id
             ${activeClause}
             ORDER BY db.name`
        );
        return Promise.all(rows.map(async (row) => {
            const decryptedPasscode = decryptDeliveryPasscode(row.delivery_passcode);
            const credentialsValid = Boolean(
                decryptedPasscode
                && row.delivery_passcode_hash
                && await bcrypt.compare(decryptedPasscode, row.delivery_passcode_hash)
            );
            const { delivery_passcode_hash: _hash, ...safeRow } = row;
            return {
                ...safeRow,
                delivery_passcode: credentialsValid ? decryptedPasscode : null,
                credentials_valid: credentialsValid,
            };
        }));
    }

    static async getById(id) {
        const [rows] = await db.execute(
            `SELECT db.id, db.name, db.contact_no, db.company_id, db.delivery_login_id,
                    db.role, db.is_active, db.aadhar_no,
                    COALESCE(dbc.company_names, c.name) AS company_name,
                    dbc.company_ids
             FROM delivery_boys db
             LEFT JOIN companies c ON c.id = db.company_id
             LEFT JOIN (
                 SELECT dbc.delivery_boy_id,
                        GROUP_CONCAT(c2.name ORDER BY c2.name SEPARATOR ', ') AS company_names,
                        GROUP_CONCAT(c2.id ORDER BY c2.name) AS company_ids
                 FROM delivery_boy_companies dbc
                 INNER JOIN companies c2 ON c2.id = dbc.company_id
                 GROUP BY dbc.delivery_boy_id
             ) dbc ON dbc.delivery_boy_id = db.id
             WHERE db.id = ?`,
            [id]
        );
        return rows[0];
    }

    static async getByLogin(loginId, passcode) {
        const [rows] = await db.execute(
            `SELECT db.id, db.name, db.contact_no, db.company_id, db.delivery_login_id,
                    db.delivery_passcode_hash, db.role, db.is_active,
                    (SELECT GROUP_CONCAT(dbc.company_id ORDER BY dbc.company_id)
                     FROM delivery_boy_companies dbc WHERE dbc.delivery_boy_id = db.id) AS company_ids,
                    ${permissionColumnsSql()}
             FROM delivery_boys db
             LEFT JOIN delivery_user_permissions p ON p.delivery_boy_id = db.id
             WHERE db.delivery_login_id = ?
             LIMIT 1`,
            [loginId]
        );
        const deliveryBoy = rows[0] || null;
        if (!deliveryBoy?.delivery_passcode_hash || Number(deliveryBoy.is_active) !== 1) {
            return null;
        }

        const passcodeMatches = await bcrypt.compare(passcode, deliveryBoy.delivery_passcode_hash);
        if (!passcodeMatches) {
            return null;
        }

        const { delivery_passcode_hash: _hash, ...safeDeliveryBoy } = deliveryBoy;
        return safeDeliveryBoy;
    }

    static async getPermissionUsers() {
        const [rows] = await db.execute(
            `SELECT db.id, db.name, db.role, db.is_active, db.delivery_login_id,
                    db.delivery_passcode, db.delivery_passcode_hash,
                    p.overdue_from_days, p.overdue_to_days,
                    p.approver_from_days, p.approver_to_days, p.approver_max_amount, p.approver_delivery_boy_id,
                    approver.name AS approver_name,
                    ${permissionColumnsSql()}
             FROM delivery_boys db
             LEFT JOIN delivery_user_permissions p ON p.delivery_boy_id = db.id
             LEFT JOIN delivery_boys approver ON approver.id = p.approver_delivery_boy_id
             WHERE db.is_active = 1
             ORDER BY db.role, db.name`
        );
        return Promise.all(rows.map(async (row) => {
            const decryptedPasscode = decryptDeliveryPasscode(row.delivery_passcode);
            const hasCredentials = Boolean(
                decryptedPasscode
                && row.delivery_passcode_hash
                && await bcrypt.compare(decryptedPasscode, row.delivery_passcode_hash)
            );
            const {
                delivery_passcode: _encryptedPasscode,
                delivery_passcode_hash: _passcodeHash,
                ...safeRow
            } = row;
            return { ...safeRow, has_credentials: hasCredentials ? 1 : 0 };
        }));
    }

    // Overdue-on-own-reason range (null = off). Saved after setPermissions (the row exists then).
    static async setOverdueRange(deliveryBoyId, range) {
        await db.execute(
            'UPDATE delivery_user_permissions SET overdue_from_days = ?, overdue_to_days = ? WHERE delivery_boy_id = ?',
            [range ? range.from : null, range ? range.to : null, deliveryBoyId]
        );
    }

    // Overdue approver tier (null = off: everything outside the own range goes to Admin).
    static async setApproverRule(deliveryBoyId, rule) {
        await db.execute(
            `UPDATE delivery_user_permissions
             SET approver_from_days = ?, approver_to_days = ?, approver_max_amount = ?, approver_delivery_boy_id = ?
             WHERE delivery_boy_id = ?`,
            [rule ? rule.from : null, rule ? rule.to : null, rule ? rule.maxAmount : null, rule ? rule.approverId : null, deliveryBoyId]
        );
    }

    static async setPermissions(deliveryBoyId, permissions) {
        const columns = PERMISSION_KEYS.map((key) => `can_${key}`);
        await db.execute(
            `INSERT INTO delivery_user_permissions (delivery_boy_id, ${columns.join(', ')})
             VALUES (?, ${columns.map(() => '?').join(', ')})
             ON DUPLICATE KEY UPDATE ${columns.map((column) => `${column} = VALUES(${column})`).join(', ')}`,
            [deliveryBoyId, ...PERMISSION_KEYS.map((key) => (permissions.includes(key) ? 1 : 0))]
        );
    }

    // Current permissions straight from the database, so a change made in
    // Permissions applies on the user's next request without logging in again.
    static async getCurrentPermissions(deliveryBoyId) {
        const [rows] = await db.execute(
            `SELECT db.is_active, db.company_id,
                    (SELECT GROUP_CONCAT(dbc.company_id ORDER BY dbc.company_id)
                     FROM delivery_boy_companies dbc WHERE dbc.delivery_boy_id = db.id) AS company_ids,
                    p.overdue_from_days, p.overdue_to_days,
                    p.approver_from_days, p.approver_to_days, p.approver_max_amount, p.approver_delivery_boy_id,
                    approver.name AS approver_name,
                    (approver.is_active = 1 AND ap.can_overdue_approval = 1) AS approver_can_review,
                    ${permissionColumnsSql()}
             FROM delivery_boys db
             LEFT JOIN delivery_user_permissions p ON p.delivery_boy_id = db.id
             LEFT JOIN delivery_boys approver ON approver.id = p.approver_delivery_boy_id
             LEFT JOIN delivery_user_permissions ap ON ap.delivery_boy_id = approver.id
             WHERE db.id = ?
             LIMIT 1`,
            [deliveryBoyId]
        );
        if (!rows[0]) return null;
        // Assigned companies are read fresh too, so adding a company to a user
        // shows up on their screens without logging in again.
        const companyIds = String(rows[0].company_ids || rows[0].company_id || '')
            .split(',').map(Number).filter((id) => Number.isInteger(id) && id > 0);
        const overdueRange = rows[0].overdue_from_days
            ? { from: Number(rows[0].overdue_from_days), to: rows[0].overdue_to_days == null ? null : Number(rows[0].overdue_to_days) }
            : null;
        // Approver tiers this user approves for other people (they are the chosen approver).
        // Holding Overdue Approval, they may bill the same tier on their own sales with a reason.
        const [tierRows] = await db.execute(
            `SELECT DISTINCT approver_from_days, approver_to_days, approver_max_amount
             FROM delivery_user_permissions
             JOIN delivery_boys requester ON requester.id = delivery_user_permissions.delivery_boy_id
             WHERE approver_delivery_boy_id = ? AND approver_from_days IS NOT NULL
               AND delivery_boy_id <> ? AND requester.is_active = 1 AND can_add_sales = 1`,
            [deliveryBoyId, deliveryBoyId]
        );
        const approvesTiers = tierRows.map((row) => ({
            from: Number(row.approver_from_days),
            to: row.approver_to_days == null ? null : Number(row.approver_to_days),
            maxAmount: row.approver_max_amount == null ? null : Number(row.approver_max_amount),
            approverId: Number(deliveryBoyId),
        }));
        return {
            isActive: Number(rows[0].is_active) === 1,
            permissions: permissionsFromRow(rows[0]),
            companyIds,
            overdueRange,
            approverRule: Number(rows[0].approver_can_review) === 1 ? approverRuleFromRow(rows[0]) : null,
            approvesTiers,
        };
    }

    static async update(id, name, contactNo, companyId = null, role = 'delivery_boy', aadharNo = null) {
        const normalizedRole = role === 'packaging_staff' ? 'packaging_staff' : 'delivery_boy';
        const [result] = await db.execute(
            'UPDATE delivery_boys SET name = ?, contact_no = ?, company_id = ?, role = ?, aadhar_no = ? WHERE id = ?',
            [name, contactNo, companyId, normalizedRole, aadharNo, id]
        );
        return result.affectedRows > 0;
    }

    static async toggleActive(id) {
        await db.execute(
            'UPDATE delivery_boys SET is_active = NOT is_active WHERE id = ?',
            [id]
        );
        const [rows] = await db.execute(
            'SELECT is_active FROM delivery_boys WHERE id = ?',
            [id]
        );
        return rows[0];
    }

    static async generateCredentials(id) {
        const [rows] = await db.execute(
            `SELECT id, delivery_login_id, delivery_passcode_hash, delivery_passcode
             FROM delivery_boys
             WHERE id = ?
             LIMIT 1`,
            [id]
        );
        const deliveryBoy = rows[0] || null;
        if (!deliveryBoy) {
            return null;
        }

        const storedPasscode = decryptDeliveryPasscode(deliveryBoy.delivery_passcode);
        const existingCredentialsValid = Boolean(
            deliveryBoy.delivery_login_id
            && deliveryBoy.delivery_passcode_hash
            && storedPasscode
            && await bcrypt.compare(storedPasscode, deliveryBoy.delivery_passcode_hash)
        );
        if (existingCredentialsValid) {
            return {
                deliveryBoyId: Number(id),
                deliveryLoginId: deliveryBoy.delivery_login_id,
                alreadyGenerated: true,
            };
        }

        const deliveryLoginId = DeliveryBoyModel.formatLoginId(id);
        const passcode = DeliveryBoyModel.generatePasscode();
        const passcodeHash = await bcrypt.hash(passcode, 10);
        const encryptedPasscode = encryptDeliveryPasscode(passcode);

        await db.execute(
            `UPDATE delivery_boys
             SET delivery_login_id = ?, delivery_passcode_hash = ?, delivery_passcode = ?
             WHERE id = ?`,
            [deliveryLoginId, passcodeHash, encryptedPasscode, id]
        );

        return {
            deliveryBoyId: Number(id),
            deliveryLoginId,
            passcode,
        };
    }

    static async delete(id) {
        const [result] = await db.execute('DELETE FROM delivery_boys WHERE id = ?', [id]);
        return result.affectedRows > 0;
    }

    static async getAssignedSales(deliveryBoyId, { status = '', date = '' } = {}) {
        // First for the material-report subquery, second for the WHERE clause.
        const params = [deliveryBoyId, deliveryBoyId];
        let where = `WHERE ss.delivery_boy_id = ?`;

        if (status) {
            where += ` AND ss.packaging_status = ?`;
            params.push(status);
        } else {
            where += ` AND ss.packaging_status IN ('out_for_delivery', 'delivered', 'cancelled', 'returned')`;
        }

        if (date) {
            where += ` AND ss.delivery_date = ?`;
            params.push(date);
        }

        const [rows] = await db.execute(
            `SELECT ss.id, CONCAT('BP', ss.id) AS bp_sale_id, ss.invoice_number, ss.bill_type,
                    DATE_FORMAT(ss.sale_date, '%Y-%m-%d') AS sale_date,
                    DATE_FORMAT(ss.delivery_date, '%Y-%m-%d') AS delivery_date,
                    ss.item_count, ss.packed_item_count, ss.box_count, ss.packet_count, ss.price,
                    ss.packaging_status, ss.vehicle_no, ss.cancellation_reason,
                    ss.outlet_id, sc.outlet_name, sc.outlet_erp_id, sc.contact_number, sc.location_name,
                    COALESCE(NULLIF(TRIM(sc.google_location), ''),
                             NULLIF(TRIM(sc.delivery_google_location), '')) AS google_location,
                    sc.priority_number, sc.serial_no,
                    CASE WHEN sc.coords_source = COALESCE(NULLIF(TRIM(sc.google_location), ''), NULLIF(TRIM(sc.delivery_google_location), ''))
                         THEN sc.latitude END AS latitude,
                    CASE WHEN sc.coords_source = COALESCE(NULLIF(TRIM(sc.google_location), ''), NULLIF(TRIM(sc.delivery_google_location), ''))
                         THEN sc.longitude END AS longitude,
                    s.name AS staff_name, c.name AS company_name,
                    DATE_FORMAT(ssh.status_updated_at, '%Y-%m-%d %H:%i:%s') AS status_updated_at,
                    CASE WHEN ss.packaging_status = 'delivered'
                         AND ssh.delivered_at > NOW() - INTERVAL 1 DAY
                         AND ssh.delivered_at <= NOW()
                         AND NOT EXISTS (
                             SELECT 1 FROM delivery_boy_collections submitted
                             WHERE submitted.sale_id = ss.id
                         )
                         THEN 1 ELSE 0 END AS can_update_payment,
                    -- Extra / less material can be reported for 24 hours after delivery.
                    CASE WHEN ss.packaging_status = 'delivered'
                         AND ssh.delivered_at > NOW() - INTERVAL 1 DAY
                         AND ssh.delivered_at <= NOW()
                         THEN 1 ELSE 0 END AS can_report_material,
                    COALESCE(dmr.extra_reported, 0) AS extra_reported,
                    dmr.less_amount AS less_reported_amount,
                    dmr.less_status AS less_review_status
             FROM staff_sales ss
             LEFT JOIN staff_counters sc ON ss.outlet_id = sc.id
             LEFT JOIN staff s ON ss.staff_id = s.id
             LEFT JOIN companies c ON s.company_id = c.id
             LEFT JOIN (
                 SELECT sale_id, MAX(changed_at) AS status_updated_at,
                        MAX(CASE WHEN status = 'delivered' THEN changed_at END) AS delivered_at
                 FROM staff_sale_status_history
                 GROUP BY sale_id
             ) ssh ON ssh.sale_id = ss.id
             LEFT JOIN (
                 SELECT sale_id,
                        MAX(report_type = 'extra' AND review_status <> 'rejected') AS extra_reported,
                        MAX(CASE WHEN report_type = 'less' AND review_status <> 'rejected' THEN amount END) AS less_amount,
                        SUBSTRING_INDEX(GROUP_CONCAT(CASE WHEN report_type = 'less' THEN review_status END ORDER BY id DESC), ',', 1) AS less_status
                 FROM delivery_material_reports
                 WHERE delivery_boy_id = ?
                 GROUP BY sale_id
             ) dmr ON dmr.sale_id = ss.id
             ${where}
             ORDER BY ss.delivery_date DESC, ss.id DESC`,
            params
        );
        const sorted = await DeliveryBoyModel.sortByRoutePriority(rows.map((row) => ({
            ...row,
            latitude: row.latitude == null ? null : Number(row.latitude),
            longitude: row.longitude == null ? null : Number(row.longitude),
        })));
        return attachAssignedBy(sorted, { deliveryBoyId });
    }

    /**
     * Makes sure every outlet on this delivery partner's open deliveries has coordinates
     * read from its Google location link (short links are followed once and cached on the
     * outlet). Returns { outletId: { latitude, longitude } | null }.
     */
    static async resolveRouteCoordinates(deliveryBoyId, { date = '' } = {}, resolve = resolveGoogleMapsCoordinates) {
        const params = [deliveryBoyId];
        let dateFilter = '';
        if (date) { dateFilter = ' AND ss.delivery_date = ?'; params.push(date); }
        const [rows] = await db.execute(
            `SELECT DISTINCT sc.id AS outlet_id, sc.latitude, sc.longitude, sc.coords_source,
                    COALESCE(NULLIF(TRIM(sc.google_location), ''), NULLIF(TRIM(sc.delivery_google_location), '')) AS link
             FROM staff_sales ss
             INNER JOIN staff_counters sc ON sc.id = ss.outlet_id
             WHERE ss.delivery_boy_id = ? AND ss.packaging_status = 'out_for_delivery'${dateFilter}`,
            params
        );

        const result = {};
        const pending = [];
        for (const row of rows) {
            if (!row.link) { result[row.outlet_id] = null; continue; }
            if (row.coords_source === row.link) {
                result[row.outlet_id] = row.latitude == null ? null : { latitude: Number(row.latitude), longitude: Number(row.longitude) };
                continue;
            }
            pending.push(row);
        }

        // Follow at most 4 links at a time so a long route doesn't flood Google.
        for (let start = 0; start < pending.length; start += 4) {
            await Promise.all(pending.slice(start, start + 4).map(async (row) => {
                let coords = null;
                try { coords = await resolve(row.link); } catch { coords = null; }
                result[row.outlet_id] = coords;
                // Cache failures too (NULL coords): the link is only read again after it changes.
                await db.execute(
                    'UPDATE staff_counters SET latitude = ?, longitude = ?, coords_source = ? WHERE id = ?',
                    [coords?.latitude ?? null, coords?.longitude ?? null, row.link, row.outlet_id]
                );
            }));
        }
        return result;
    }

    // Within each delivery date, bills in route areas come first, in the
    // area priority set in Create Route (R 1, R 2 ... each in its own order).
    // Bills outside any route keep the previous order after them.
    static async sortByRoutePriority(rows) {
        if (rows.length < 2) return rows;
        let links;
        try {
            [links] = await db.execute(
                `SELECT ra.area_name, ra.priority, r.name AS route_name
                 FROM route_areas ra INNER JOIN routes r ON r.id = ra.route_id`
            );
        } catch (_error) {
            return rows; // Routes not set up yet.
        }
        const normalize = (name) => String(name || '').trim().replace(/\s+/g, ' ').toUpperCase();
        const ordered = [...links].sort((a, b) =>
            String(a.route_name).localeCompare(String(b.route_name), undefined, { numeric: true })
            || Number(a.priority) - Number(b.priority)
            || String(a.area_name).localeCompare(String(b.area_name)));
        const rank = new Map();
        ordered.forEach((link) => { const area = normalize(link.area_name); if (!rank.has(area)) rank.set(area, rank.size); });
        const rankOf = (row) => (rank.has(normalize(row.location_name)) ? rank.get(normalize(row.location_name)) : Number.MAX_SAFE_INTEGER);
        return rows
            .map((row, index) => ({ row, index }))
            .sort((a, b) => String(b.row.delivery_date || '').localeCompare(String(a.row.delivery_date || ''))
                || rankOf(a.row) - rankOf(b.row)
                || a.index - b.index)
            .map(({ row }) => row);
    }

    static async updateAssignedSaleStatus(deliveryBoyId, saleId, status, cancellationReason = null, companyStaff = false) {
        const connection = await db.getConnection();

        try {
            await connection.beginTransaction();
            const [rows] = await connection.execute(
                `SELECT id, packaging_status${companyStaff ? ", (SELECT COALESCE(NULLIF(TRIM(sc.google_location), ''), NULLIF(TRIM(sc.delivery_google_location), '')) FROM staff_counters sc WHERE sc.id = staff_sales.outlet_id) AS google_location" : ''}
                 FROM staff_sales
                 WHERE id = ? AND ${companyStaff ? 'delivery_staff_id' : 'delivery_boy_id'} = ?
                 FOR UPDATE`,
                [saleId, deliveryBoyId]
            );

            const sale = rows[0];
            if (!sale) {
                await connection.rollback();
                return null;
            }

            if (sale.packaging_status !== 'out_for_delivery') {
                await connection.rollback();
                return { locked: true, packaging_status: sale.packaging_status };
            }

            if (companyStaff && status === 'delivered' && !sale.google_location?.trim()) throw new Error('OUTLET_LOCATION_REQUIRED');

            if (status === 'cancelled') {
                await StaffModel.restoreCancelledBillStock(connection, saleId);
                await connection.execute(
                    `INSERT INTO staff_sale_status_history (sale_id, status, changed_at, changed_by_type, changed_by_id)
                     VALUES (?, 'cancelled', NOW(), ?, ?)`,
                    [saleId, ...actorParams()]
                );

                const [itemRows] = await connection.execute(
                    'SELECT item_count FROM staff_sales WHERE id = ?',
                    [saleId]
                );
                const resetPackedCount = itemRows[0]?.item_count ?? null;

                // Keep the assignee and delivery date so cancelled items remain
                // visible in that delivery person's mobile history and date filters.
                await connection.execute(
                    `UPDATE staff_sales
                     SET packaging_status = 'cancelled',
                         balance_amount = 0,
                         cancellation_reason = ?,
                         vehicle_no = NULL,
                         packed_item_count = ?,
                         box_count = NULL,
                         packet_count = NULL
                     WHERE id = ? AND ${companyStaff ? 'delivery_staff_id' : 'delivery_boy_id'} = ?`,
                    [cancellationReason, resetPackedCount, saleId, deliveryBoyId]
                );
            } else {
                await connection.execute(
                    `UPDATE staff_sales
                     SET packaging_status = ?
                     WHERE id = ? AND ${companyStaff ? 'delivery_staff_id' : 'delivery_boy_id'} = ?`,
                    [status, saleId, deliveryBoyId]
                );

                if (sale.packaging_status !== status) {
                    await connection.execute(
                        `INSERT INTO staff_sale_status_history (sale_id, status, changed_at, changed_by_type, changed_by_id)
                         VALUES (?, ?, NOW(), ?, ?)`,
                        [saleId, status, ...actorParams()]
                    );
                }
            }

            await connection.commit();
            if (status === 'cancelled') {
                return { id: saleId, packaging_status: 'cancelled', delivery_cancelled: true };
            }

            if (companyStaff) return { id: saleId, packaging_status: status };
            const updatedRows = await DeliveryBoyModel.getAssignedSales(deliveryBoyId);
            return updatedRows.find((item) => Number(item.id) === Number(saleId)) || null;
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    /** Active delivery boys an invoice can be handed to (everyone except the sender). */
    static async getTransferTargets(deliveryBoyId) {
        const [rows] = await db.execute(
            `SELECT id, name, contact_no
             FROM delivery_boys
             WHERE is_active = 1 AND role = 'delivery_boy' AND id <> ?
             ORDER BY name`,
            [deliveryBoyId]
        );
        return rows;
    }

    /**
     * Moves one out-for-delivery bill from this delivery boy to another and logs it.
     * Returns null (not this boy's bill), { locked } (already delivered/cancelled/returned),
     * { invalidTarget } (target not an active delivery boy) or the transfer.
     */
    static async transferAssignedSale(fromDeliveryBoyId, saleId, toDeliveryBoyId, reason = null) {
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            const [rows] = await connection.execute(
                `SELECT id, packaging_status, DATE_FORMAT(delivery_date, '%Y-%m-%d') AS delivery_date
                 FROM staff_sales WHERE id = ? AND delivery_boy_id = ? FOR UPDATE`,
                [saleId, fromDeliveryBoyId]
            );
            const sale = rows[0];
            if (!sale) { await connection.rollback(); return null; }
            if (sale.packaging_status !== 'out_for_delivery') {
                await connection.rollback();
                return { locked: true, packaging_status: sale.packaging_status };
            }
            const [targets] = await connection.execute(
                `SELECT id, name FROM delivery_boys
                 WHERE id = ? AND is_active = 1 AND role = 'delivery_boy'`,
                [toDeliveryBoyId]
            );
            const target = targets[0];
            if (!target || Number(target.id) === Number(fromDeliveryBoyId)) {
                await connection.rollback();
                return { invalidTarget: true };
            }
            await connection.execute(
                `UPDATE staff_sales SET delivery_boy_id = ?, delivery_staff_id = NULL
                 WHERE id = ? AND delivery_boy_id = ? AND packaging_status = 'out_for_delivery'`,
                [toDeliveryBoyId, saleId, fromDeliveryBoyId]
            );
            await connection.execute(
                `INSERT INTO delivery_transfers (sale_id, from_delivery_boy_id, to_delivery_boy_id, delivery_date, reason)
                 VALUES (?, ?, ?, ?, ?)`,
                [saleId, fromDeliveryBoyId, toDeliveryBoyId, sale.delivery_date || null, reason]
            );
            await connection.commit();
            return { id: saleId, to_delivery_boy_id: target.id, to_delivery_boy_name: target.name };
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    /**
     * Gives one out-for-delivery bill back to the marketing staff who made the order: it
     * moves to their Deliveries screen in the app (delivery_staff_id) and is logged.
     * Returns null (not this boy's bill), { locked } (no longer out for delivery),
     * { noStaff } (the order has no active marketing staff) or the transfer.
     */
    static async assignSaleToMarketingStaff(fromDeliveryBoyId, saleId, reason = null) {
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            const [rows] = await connection.execute(
                `SELECT ss.id, ss.packaging_status, ss.staff_id, DATE_FORMAT(ss.delivery_date, '%Y-%m-%d') AS delivery_date,
                        s.name AS staff_name, s.is_active AS staff_active
                 FROM staff_sales ss
                 LEFT JOIN staff s ON s.id = ss.staff_id
                 WHERE ss.id = ? AND ss.delivery_boy_id = ? FOR UPDATE`,
                [saleId, fromDeliveryBoyId]
            );
            const sale = rows[0];
            if (!sale) { await connection.rollback(); return null; }
            if (sale.packaging_status !== 'out_for_delivery') {
                await connection.rollback();
                return { locked: true, packaging_status: sale.packaging_status };
            }
            if (!sale.staff_id || Number(sale.staff_active) !== 1) {
                await connection.rollback();
                return { noStaff: true };
            }
            await connection.execute(
                `UPDATE staff_sales SET delivery_boy_id = NULL, delivery_staff_id = ?
                 WHERE id = ? AND delivery_boy_id = ? AND packaging_status = 'out_for_delivery'`,
                [sale.staff_id, saleId, fromDeliveryBoyId]
            );
            await connection.execute(
                `INSERT INTO delivery_transfers (sale_id, from_delivery_boy_id, to_delivery_boy_id, to_staff_id, delivery_date, reason)
                 VALUES (?, ?, NULL, ?, ?, ?)`,
                [saleId, fromDeliveryBoyId, sale.staff_id, sale.delivery_date || null, reason]
            );
            await connection.commit();
            return { id: saleId, to_staff_id: sale.staff_id, to_staff_name: sale.staff_name };
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    /** Transfer log for the admin report, filtered on the transfer date. */
    static async getTransfers({ from = null, to = null } = {}) {
        const conditions = [];
        const params = [];
        if (from) { conditions.push('DATE(dt.transferred_at) >= ?'); params.push(from); }
        if (to) { conditions.push('DATE(dt.transferred_at) <= ?'); params.push(to); }
        const [rows] = await db.execute(
            `SELECT dt.id, dt.sale_id, dt.reason,
                    DATE_FORMAT(dt.transferred_at, '%Y-%m-%d %H:%i') AS transferred_at,
                    DATE_FORMAT(dt.delivery_date, '%Y-%m-%d') AS delivery_date,
                    from_boy.name AS from_delivery_boy_name,
                    COALESCE(to_boy.name, CONCAT(to_staff.name, ' (marketing staff)')) AS to_delivery_boy_name,
                    ss.invoice_number, ss.bill_type, ss.price, ss.packaging_status,
                    GREATEST(0, ss.price - COALESCE(cancelled.total_amount, 0)) AS effective_price,
                    sc.outlet_name, sc.location_name,
                    COALESCE(staff_company.company_names, c.name) AS company_name
             FROM delivery_transfers dt
             INNER JOIN staff_sales ss ON ss.id = dt.sale_id
             LEFT JOIN delivery_boys from_boy ON from_boy.id = dt.from_delivery_boy_id
             LEFT JOIN delivery_boys to_boy ON to_boy.id = dt.to_delivery_boy_id
             LEFT JOIN staff to_staff ON to_staff.id = dt.to_staff_id
             LEFT JOIN staff_counters sc ON sc.id = ss.outlet_id
             LEFT JOIN staff s ON s.id = ss.staff_id
             LEFT JOIN companies c ON c.id = s.company_id
             LEFT JOIN (
                 SELECT sc_map.staff_id, GROUP_CONCAT(c2.name ORDER BY c2.name SEPARATOR ', ') AS company_names
                 FROM staff_companies sc_map INNER JOIN companies c2 ON c2.id = sc_map.company_id
                 GROUP BY sc_map.staff_id
             ) staff_company ON staff_company.staff_id = s.id
             LEFT JOIN (
                 SELECT sale_id, SUM(amount) AS total_amount FROM order_cancellations GROUP BY sale_id
             ) cancelled ON cancelled.sale_id = ss.id
             ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
             ORDER BY dt.transferred_at DESC, dt.id DESC`,
            params
        );
        return rows;
    }

    static async updateCredentials(id, deliveryLoginId, passcode) {
        const passcodeHash = await bcrypt.hash(passcode, 10);
        const encryptedPasscode = encryptDeliveryPasscode(passcode);
        const [result] = await db.execute(
            `UPDATE delivery_boys
             SET delivery_login_id = ?, delivery_passcode_hash = ?, delivery_passcode = ?
             WHERE id = ?`,
            [deliveryLoginId, passcodeHash, encryptedPasscode, id]
        );
        return result.affectedRows > 0;
    }

    static async findByLoginId(loginId) {
        const [rows] = await db.execute(
            'SELECT id FROM delivery_boys WHERE LOWER(delivery_login_id) = LOWER(?) LIMIT 1',
            [loginId]
        );
        return rows[0] || null;
    }

    static async updateAssignedSaleContact(deliveryBoyId, saleId, contactNumber) {
        const [result] = await db.execute(
            `UPDATE staff_counters sc
             INNER JOIN staff_sales ss ON ss.outlet_id = sc.id
             SET sc.contact_number = ?
             WHERE ss.id = ?
               AND ss.delivery_boy_id = ?
               AND ss.packaging_status = 'out_for_delivery'`,
            [contactNumber, saleId, deliveryBoyId]
        );

        if (result.affectedRows === 0) {
            return null;
        }

        return { id: saleId, contact_number: contactNumber };
    }

    static async updateAssignedSaleLocation(deliveryBoyId, saleId, googleLocation, companyStaff = false) {
        const [result] = await db.execute(
            `UPDATE staff_counters sc
             INNER JOIN staff_sales ss ON ss.outlet_id = sc.id
             SET sc.google_location = ?, sc.delivery_google_location = ?
             WHERE ss.id = ?
               AND ss.${companyStaff ? 'delivery_staff_id' : 'delivery_boy_id'} = ?
               AND ss.packaging_status = 'out_for_delivery'
               AND (sc.google_location IS NULL OR TRIM(sc.google_location) = '')
               AND (sc.delivery_google_location IS NULL OR TRIM(sc.delivery_google_location) = '')`,
            [googleLocation, googleLocation, saleId, deliveryBoyId]
        );

        if (result.affectedRows === 0) {
            return null;
        }

        return { id: saleId, google_location: googleLocation };
    }
}

export default DeliveryBoyModel;
