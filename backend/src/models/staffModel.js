import db from '../config/db.js';
import { parseStoredPermissions, withRolePermissions } from '../utils/permissionKeys.js';
import { normalizeAreaName, normalizeHolidayDays } from '../migrations/migrateAreas.js';
import { formatStickerNumber } from '../utils/stickerNumber.js';
import { getCompanyBillPrefix, normalizeInvoiceNumber } from '../utils/invoiceNumber.js';
import PhysicalStockModel from './physicalStockModel.js';
import PaymentModel from './paymentModel.js';

export const OVERDUE_CANCEL_REASON = 'Cancelled due to overdue';
const AREA_OPEN_CREDIT_SQL = `
    SELECT COUNT(*) AS bill_count, COALESCE(SUM(LEAST(
        GREATEST(0, ss.price + ss.bounce_charges - COALESCE(cancelled.total, 0) - COALESCE(paid.total, 0)),
        COALESCE(credit.amount, 0)
    )), 0) AS amount
    FROM staff_sales ss
    JOIN staff_counters sc ON sc.id = ss.outlet_id
    LEFT JOIN (SELECT sale_id, SUM(amount) AS total FROM order_cancellations GROUP BY sale_id) cancelled ON cancelled.sale_id = ss.id
    LEFT JOIN (SELECT sale_id, SUM(amount) AS total FROM sale_payments WHERE payment_mode IN ('cash','upi','cheque') GROUP BY sale_id) paid ON paid.sale_id = ss.id
    LEFT JOIN (
        SELECT credit.sale_id, SUM(GREATEST(0, credit.amount - COALESCE(child.paid, 0))) AS amount
        FROM sale_payments credit
        LEFT JOIN (
            SELECT parent_credit_payment_id, SUM(amount) AS paid FROM sale_payments
            WHERE parent_credit_payment_id IS NOT NULL AND payment_mode IN ('cash','upi','cheque')
            GROUP BY parent_credit_payment_id
        ) child ON child.parent_credit_payment_id = credit.id
        WHERE credit.payment_mode = 'credit' GROUP BY credit.sale_id
    ) credit ON credit.sale_id = ss.id
    WHERE sc.staff_id = ? AND UPPER(TRIM(sc.location_name)) = ?
      AND ss.packaging_status = 'delivered' AND COALESCE(credit.amount, 0) > 0
    HAVING amount > 0`;
import { actorNameSql, actorParams } from '../utils/requestContext.js';
import { withCurrentEmployee } from '../utils/currentEmployee.js';

class StaffModel {
    static async isSaleInSuspense(saleId) {
        const [rows] = await db.execute(
            'SELECT in_suspense FROM staff_sales WHERE id = ? LIMIT 1',
            [saleId]
        );
        return Number(rows[0]?.in_suspense) === 1;
    }

    // Park bills from Pending Deliveries in Suspense (inSuspense = true) or
    // return them (false). Only bills still waiting for delivery
    // (packing_done / returned) can be moved into suspense. The reason is kept
    // on the bill while it is in Suspense.
    static async setSalesSuspense(saleIds, inSuspense, reason = null) {
        const placeholders = saleIds.map(() => '?').join(',');
        const [result] = inSuspense
            ? await db.execute(
                `UPDATE staff_sales SET in_suspense = 1, suspense_at = NOW(), suspense_reason = ?
                 WHERE id IN (${placeholders}) AND in_suspense = 0
                   AND packaging_status IN ('packing_done', 'returned')`,
                [reason, ...saleIds]
            )
            : await db.execute(
                `UPDATE staff_sales SET in_suspense = 0, suspense_at = NULL, suspense_reason = NULL
                 WHERE id IN (${placeholders}) AND in_suspense = 1`,
                saleIds
            );
        const [rows] = await db.execute(
            `SELECT id FROM staff_sales WHERE id IN (${placeholders}) AND in_suspense = ?`,
            [...saleIds, inSuspense ? 1 : 0]
        );
        const movedIds = rows.map((row) => Number(row.id));
        return {
            updated: result.affectedRows,
            movedIds,
            skippedIds: saleIds.filter((id) => !movedIds.includes(id)),
        };
    }

    static async moveUnupdatedSalesToDelivery(saleIds) {
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            const placeholders = saleIds.map(() => '?').join(',');
            const [sales] = await connection.execute(
                `SELECT id, packaging_status, paid_amount FROM staff_sales
                 WHERE id IN (${placeholders}) ORDER BY id FOR UPDATE`, saleIds
            );
            const movedIds = [];
            for (const sale of sales) {
                if (sale.packaging_status !== 'delivered' || Number(sale.paid_amount) > 0) continue;
                const [payments] = await connection.execute(
                    'SELECT id FROM sale_payments WHERE sale_id = ? LIMIT 1', [sale.id]
                );
                const [collections] = await connection.execute(
                    'SELECT id FROM delivery_boy_collections WHERE sale_id = ? LIMIT 1', [sale.id]
                );
                if (payments.length || collections.length) continue;
                await connection.execute(
                    `UPDATE staff_sales SET packaging_status = 'packing_done', in_suspense = 0, suspense_at = NULL,
                     delivery_boy_id = NULL, delivery_staff_id = NULL, vehicle_no = NULL, delivery_date = NULL WHERE id = ?`, [sale.id]
                );
                await connection.execute(
                    `INSERT INTO staff_sale_status_history (sale_id, status, changed_at, changed_by_type, changed_by_id)
                     VALUES (?, 'packing_done', NOW(), ?, ?)`, [sale.id, ...actorParams()]
                );
                movedIds.push(Number(sale.id));
            }
            await connection.commit();
            return { movedIds, skippedIds: saleIds.filter((id) => !movedIds.includes(id)) };
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally { connection.release(); }
    }

    static async create(name, contactNo, companyId = null, staffType = 'distributor', profile = {}) {
        const {
            dob = null,
            whatsappNumber = null,
            email = null,
            aadharNo = null,
            aadharDocumentUrl = null,
            pccCertificateUrl = null,
            staffCategory = 'company_staff',
            bawarcheeRole = null,
            permissions = null,
        } = profile;

        const [result] = await db.execute(
            `INSERT INTO staff (
                name, contact_no, company_id, staff_type, staff_category, dob, whatsapp_number,
                email, aadhar_no, aadhar_document_url, pcc_certificate_url, bawarchee_role, permissions
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                name,
                contactNo,
                companyId,
                staffType,
                staffCategory,
                dob,
                whatsappNumber,
                email,
                aadharNo,
                aadharDocumentUrl,
                pccCertificateUrl,
                bawarcheeRole,
                permissions ? JSON.stringify(permissions) : null,
            ]
        );
        return result.insertId;
    }

    static async setLoginCredentials(staffId, loginId, passwordHash, passwordEncrypted = null) {
        await db.execute(
            'UPDATE staff SET login_id = ?, password_hash = ?, password_encrypted = ? WHERE id = ?',
            [loginId, passwordHash, passwordEncrypted, staffId]
        );
    }

    // Bawarchee Staff web login: role and permissions read fresh on every request.
    static async getCurrentWebAccess(staffId) {
        const [rows] = await db.execute(
            'SELECT is_active, staff_category, bawarchee_role, permissions FROM staff WHERE id = ?',
            [staffId]
        );
        const row = rows[0];
        if (!row) return null;
        return {
            isActive: Number(row.is_active) === 1 && row.staff_category === 'bawarchee_staff',
            bawarcheeRole: row.bawarchee_role || null,
            permissions: withRolePermissions(parseStoredPermissions(row.permissions), row.bawarchee_role),
        };
    }

    static async getLoginCredentials(staffId) {
        const [rows] = await db.execute(
            'SELECT id, name, login_id, password_encrypted FROM staff WHERE id = ?',
            [staffId]
        );
        return rows[0] || null;
    }

    static async findByLoginId(loginId) {
        const [rows] = await db.execute(
            `SELECT s.id, s.name, s.contact_no, s.staff_type, s.staff_category,
                    s.login_id, s.password_hash, s.is_active, s.bawarchee_role, s.permissions,
                    GROUP_CONCAT(DISTINCT sc.company_id ORDER BY sc.company_id) AS company_ids,
                    GROUP_CONCAT(DISTINCT c.name ORDER BY sc.company_id SEPARATOR ', ') AS company_names
             FROM staff s
             LEFT JOIN staff_companies sc ON sc.staff_id = s.id
             LEFT JOIN companies c ON c.id = sc.company_id
             WHERE LOWER(s.login_id) = LOWER(?)
                OR CAST(s.id AS CHAR) = ?
             GROUP BY s.id
             LIMIT 1`,
            [loginId, String(loginId).trim()]
        );
        return rows[0] || null;
    }

    static async setCompanies(staffId, companyIds = []) {
        await db.execute('DELETE FROM staff_companies WHERE staff_id = ?', [staffId]);

        const uniqueCompanyIds = [...new Set(companyIds.filter(Boolean))];
        for (const companyId of uniqueCompanyIds) {
            await db.execute(
                'INSERT IGNORE INTO staff_companies (staff_id, company_id) VALUES (?, ?)',
                [staffId, companyId]
            );
        }
    }

    static async addLocation(staffId, day, locationName) {
        await db.execute(
            'INSERT INTO staff_locations (staff_id, day, location_name) VALUES (?, ?, ?)',
            [staffId, day, locationName]
        );
    }

    static async getLocationsByStaffAndDay(staffId, day) {
        const [rows] = await db.execute(
            'SELECT * FROM staff_locations WHERE staff_id = ? AND day = ?',
            [staffId, day]
        );
        return rows;
    }

    static async searchByName(query) {
        const [rows] = await db.execute(
            `SELECT s.id, s.name, s.contact_no, s.staff_type,
                    COALESCE(sc.company_names, c.name) AS company_name
             FROM staff s
             LEFT JOIN companies c ON s.company_id = c.id
             LEFT JOIN (
                 SELECT sc.staff_id, GROUP_CONCAT(c2.name ORDER BY c2.name SEPARATOR ', ') AS company_names
                 FROM staff_companies sc
                 INNER JOIN companies c2 ON c2.id = sc.company_id
                 GROUP BY sc.staff_id
             ) sc ON sc.staff_id = s.id
             WHERE s.name LIKE ? AND s.is_active = 1`,
            [`%${query}%`]
        );
        return rows;
    }

    static async toggleActive(id) {
        await db.execute(
            'UPDATE staff SET is_active = NOT is_active WHERE id = ?',
            [id]
        );
        const [rows] = await db.execute(
            'SELECT is_active FROM staff WHERE id = ?',
            [id]
        );
        return rows[0];
    }

    static async getDetails(id) {
        const [rows] = await db.execute(
            `SELECT s.id, s.name, s.contact_no, s.company_id, s.staff_type, s.staff_category, s.login_id, s.is_active,
                    s.bawarchee_role, s.permissions,
                    s.dob, s.whatsapp_number, s.email, s.aadhar_no, s.aadhar_document_url, s.pcc_certificate_url,
                    COALESCE(sc.company_names, c.name) AS company_name,
                    sc.company_ids
             FROM staff s
             LEFT JOIN companies c ON s.company_id = c.id
             LEFT JOIN (
                 SELECT sc.staff_id,
                        GROUP_CONCAT(c2.name ORDER BY c2.name SEPARATOR ', ') AS company_names,
                        GROUP_CONCAT(c2.id ORDER BY c2.name) AS company_ids
                 FROM staff_companies sc
                 INNER JOIN companies c2 ON c2.id = sc.company_id
                 GROUP BY sc.staff_id
             ) sc ON sc.staff_id = s.id
             WHERE s.id = ?`,
            [id]
        );
        return rows[0];
    }

    static async getMaxSerialNo(staffId, day, locationName, connection = db) {
        const [rows] = await connection.execute(
            `SELECT COALESCE(MAX(serial_no), 0) AS max_serial
             FROM staff_counters
             WHERE staff_id = ? AND day = ? AND COALESCE(location_name, '') = COALESCE(?, '')`,
            [staffId, day, locationName || null]
        );
        return parseInt(rows[0]?.max_serial, 10) || 0;
    }

    static async addCounter(staffId, day, location, counterData, connection = db) {
        const {
            outletErpId,
            outletName,
            contactNumber,
            whatsappNumber,
            address,
            googleLocation,
            hasGst = false,
            gstNumber = null,
            serialNo = null,
            priorityNumber = null,
            operatingHours = null,
        } = counterData;
        const locationName = String(location || '').trim() || null;
        let nextSerial = serialNo;
        if (nextSerial == null || Number.isNaN(Number(nextSerial))) {
            const maxSerial = await StaffModel.getMaxSerialNo(staffId, day, locationName, connection);
            nextSerial = maxSerial + 1;
        }

        const [result] = await connection.execute(
            `INSERT INTO staff_counters (
                staff_id, day, location_name, outlet_erp_id, outlet_name,
                contact_number, whatsapp_number, address, google_location, has_gst, gst_number,
                serial_no, priority_number, operating_hours
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                staffId,
                day,
                locationName,
                outletErpId,
                outletName,
                contactNumber,
                whatsappNumber || null,
                address || null,
                googleLocation || null,
                hasGst ? 1 : 0,
                gstNumber || null,
                nextSerial,
                priorityNumber,
                operatingHours ? JSON.stringify(operatingHours) : null,
            ]
        );
        return result.insertId;
    }

    static async findDuplicateCounter(staffId, outletErpId, excludeCounterId = null) {
        const params = [staffId, outletErpId];
        let excludeClause = '';

        if (excludeCounterId) {
            excludeClause = ' AND id <> ?';
            params.push(excludeCounterId);
        }

        const [rows] = await db.execute(
            `SELECT id, outlet_erp_id, outlet_name
             FROM staff_counters
             WHERE staff_id = ?
               AND LOWER(outlet_erp_id) = LOWER(?)
               ${excludeClause}
             LIMIT 1`,
            params
        );
        return rows[0] || null;
    }

    static async findCounterByErpId(outletErpId) {
        const [rows] = await db.execute(
            `SELECT sc.id, sc.staff_id, sc.outlet_erp_id, sc.outlet_name, s.name AS staff_name
             FROM staff_counters sc
             INNER JOIN staff s ON s.id = sc.staff_id
             WHERE LOWER(TRIM(sc.outlet_erp_id)) = LOWER(TRIM(?))
             LIMIT 1`,
            [outletErpId]
        );
        return rows[0] || null;
    }

    static async findCounterByPriority(staffId, day, location, priorityNumber, excludeCounterId = null) {
        const params = [staffId, day, String(location || '').trim() || null, priorityNumber];
        let excludeClause = '';
        if (excludeCounterId) {
            excludeClause = ' AND id <> ?';
            params.push(excludeCounterId);
        }
        const [rows] = await db.execute(
            `SELECT id FROM staff_counters
             WHERE staff_id = ? AND day = ? AND COALESCE(location_name, '') = COALESCE(?, '')
               AND priority_number = ?${excludeClause} LIMIT 1`,
            params
        );
        return rows[0] || null;
    }

    static async addCounters(staffId, day, location, counters) {
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            const locationName = String(location || '').trim() || null;
            let nextSerial = await StaffModel.getMaxSerialNo(staffId, day, locationName, connection);

            for (const counter of counters) {
                nextSerial += 1;
                await connection.execute(
                    `INSERT INTO staff_counters (
                        staff_id, day, location_name, outlet_erp_id, outlet_name,
                        contact_number, whatsapp_number, address, google_location, has_gst, gst_number,
                        serial_no, priority_number, operating_hours
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        staffId,
                        day,
                        locationName,
                        counter.outletErpId,
                        counter.outletName,
                        counter.contactNumber,
                        counter.whatsappNumber || null,
                        counter.address || null,
                        counter.googleLocation || null,
                        counter.hasGst ? 1 : 0,
                        counter.gstNumber || null,
                        counter.serialNo != null ? counter.serialNo : nextSerial,
                        counter.priorityNumber || null,
                        counter.operatingHours ? JSON.stringify(counter.operatingHours) : null,
                    ]
                );
            }
            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    static async getCounterById(counterId) {
        const [rows] = await db.execute(
            `SELECT id, staff_id, day, outlet_erp_id, outlet_name, contact_number, whatsapp_number,
                    location_name, address, google_location, has_gst, gst_number,
                    serial_no, priority_number, operating_hours
             FROM staff_counters WHERE id = ?`,
            [counterId]
        );
        return rows[0] || null;
    }

    static async editCounter(counterId, counterData) {
        const {
            outletErpId,
            outletName,
            contactNumber,
            whatsappNumber,
            address,
            googleLocation,
            hasGst = false,
            gstNumber = null,
            serialNo = null,
            priorityNumber = null,
            operatingHours = null,
        } = counterData;
        await db.execute(
            `UPDATE staff_counters
             SET outlet_erp_id = ?, outlet_name = ?, contact_number = ?, whatsapp_number = ?,
                 address = ?, google_location = ?, has_gst = ?, gst_number = ?,
                 serial_no = ?, priority_number = ?, operating_hours = ?
             WHERE id = ?`,
            [
                outletErpId,
                outletName,
                contactNumber,
                whatsappNumber || null,
                address || null,
                googleLocation || null,
                hasGst ? 1 : 0,
                gstNumber || null,
                serialNo,
                priorityNumber,
                operatingHours ? JSON.stringify(operatingHours) : null,
                counterId,
            ]
        );
    }

    static async deleteCounter(counterId) {
        await db.execute(
            'DELETE FROM staff_counters WHERE id = ?',
            [counterId]
        );
    }

    static async update(id, name, contactNo, companyId = null, staffType = 'distributor', profile = {}) {
        const {
            dob = null,
            whatsappNumber = null,
            email = null,
            aadharNo = null,
            aadharDocumentUrl = null,
            pccCertificateUrl = null,
            staffCategory = 'company_staff',
            bawarcheeRole = null,
            permissions = null,
        } = profile;

        await db.execute(
            `UPDATE staff
             SET name = ?, contact_no = ?, company_id = ?, staff_type = ?, staff_category = ?,
                 dob = ?, whatsapp_number = ?, email = ?, aadhar_no = ?, aadhar_document_url = ?, pcc_certificate_url = ?,
                 bawarchee_role = ?, permissions = ?
             WHERE id = ?`,
            [
                name,
                contactNo,
                companyId,
                staffType,
                staffCategory,
                dob,
                whatsappNumber,
                email,
                aadharNo,
                aadharDocumentUrl,
                pccCertificateUrl,
                bawarcheeRole,
                permissions ? JSON.stringify(permissions) : null,
                id,
            ]
        );
    }

    static async deleteLocations(staffId) {
        await db.execute(
            'DELETE FROM staff_locations WHERE staff_id = ?',
            [staffId]
        );
    }

    // Saves the day-wise areas and moves each area's outlets to the day the area
    // is now assigned to, so any number of day changes can be saved at once.
    // Outlets are never deleted: an area on several days, or removed from every
    // day, keeps its outlets where they are, and an outlet already present on
    // the target day is left in place rather than duplicated.
    static async replaceLocations(staffId, assignments) {
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            await connection.execute('DELETE FROM staff_locations WHERE staff_id = ?', [staffId]);

            const areaDays = new Map();
            for (const [day, locations] of Object.entries(assignments)) {
                for (const location of locations) {
                    await connection.execute(
                        'INSERT INTO staff_locations (staff_id, day, location_name) VALUES (?, ?, ?)',
                        [staffId, day, location.locationName]
                    );
                    const area = normalizeAreaName(location.locationName);
                    areaDays.set(area, new Set([...(areaDays.get(area) || []), day]));
                }
            }

            let outletsMoved = 0;
            const sharedAreas = [];
            for (const [area, days] of areaDays) {
                if (days.size > 1) {
                    sharedAreas.push(area);
                    continue;
                }
                const [day] = days;
                const [result] = await connection.execute(
                    `UPDATE staff_counters SET day = ?
                     WHERE staff_id = ? AND UPPER(TRIM(location_name)) = ? AND day <> ?
                       AND outlet_erp_id NOT IN (
                           SELECT erp_id FROM (
                               SELECT outlet_erp_id AS erp_id FROM staff_counters WHERE staff_id = ? AND day = ?
                           ) AS target_day
                       )`,
                    [day, staffId, area, day, staffId, day]
                );
                outletsMoved += result.affectedRows;
            }

            await connection.commit();
            return { outletsMoved, sharedAreas };
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    // Transfers one complete area between active staff in the same company.
    // Outlet rows stay in place (so every sale, payment, and credit reference remains valid).
    static async transferArea({ fromStaffId, toStaffId, areaName, day }) {
        const area = normalizeAreaName(areaName);
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            const [staffRows] = await connection.execute(
                `SELECT id, name, staff_type, is_active FROM staff
                 WHERE id IN (?, ?) ORDER BY id FOR UPDATE`,
                [fromStaffId, toStaffId]
            );
            const from = staffRows.find((row) => Number(row.id) === Number(fromStaffId));
            const to = staffRows.find((row) => Number(row.id) === Number(toStaffId));
            if (!from || !to) throw new Error('STAFF_NOT_FOUND');
            if (!to.is_active) throw new Error('TARGET_INACTIVE');
            if (Number(from.id) === Number(to.id)) throw new Error('SAME_STAFF');
            if ((from.staff_type || 'distributor') !== (to.staff_type || 'distributor')) throw new Error('STAFF_TYPE_MISMATCH');
            const [companyRows] = await connection.execute(
                `SELECT staff_id, company_id FROM staff_companies WHERE staff_id IN (?, ?)
                 UNION SELECT id AS staff_id, company_id FROM staff WHERE id IN (?, ?) AND company_id IS NOT NULL`,
                [fromStaffId, toStaffId, fromStaffId, toStaffId]
            );
            const companyIdsFor = (staffId) => new Set(companyRows
                .filter((row) => Number(row.staff_id) === Number(staffId))
                .map((row) => String(row.company_id)));
            const fromCompanies = companyIdsFor(fromStaffId);
            const toCompanies = companyIdsFor(toStaffId);
            if (![...toCompanies].some((id) => fromCompanies.has(id))) throw new Error('COMPANY_MISMATCH');

            const [outlets] = await connection.execute(
                `SELECT id FROM staff_counters WHERE staff_id = ? AND UPPER(TRIM(location_name)) = ? FOR UPDATE`,
                [fromStaffId, area]
            );
            const [assignments] = await connection.execute(
                `SELECT day FROM staff_locations WHERE staff_id = ? AND UPPER(TRIM(location_name)) = ? FOR UPDATE`,
                [fromStaffId, area]
            );
            if (!outlets.length && !assignments.length) throw new Error('AREA_NOT_ASSIGNED');

            const outletIds = outlets.map((outlet) => Number(outlet.id));
            let billsMoved = 0;
            if (outletIds.length) {
                const marks = outletIds.map(() => '?').join(',');
                const [salesResult] = await connection.execute(`UPDATE staff_sales SET staff_id = ? WHERE outlet_id IN (${marks})`, [toStaffId, ...outletIds]);
                billsMoved = salesResult.affectedRows;
                await connection.execute(`UPDATE staff_counters SET staff_id = ?, day = ? WHERE id IN (${marks})`, [toStaffId, day, ...outletIds]);
            }
            await connection.execute(
                `UPDATE staff_counters SET day = ?
                 WHERE staff_id = ? AND UPPER(TRIM(location_name)) = ?`,
                [day, toStaffId, area]
            );
            // Normalize the receiving staff's schedule to the selected day, retaining all outlets.
            await connection.execute(
                'DELETE FROM staff_locations WHERE staff_id IN (?, ?) AND UPPER(TRIM(location_name)) = ?',
                [fromStaffId, toStaffId, area]
            );
            await connection.execute(
                'INSERT INTO staff_locations (staff_id, day, location_name) VALUES (?, ?, ?)',
                [toStaffId, day, area]
            );

            const [creditRows] = await connection.execute(AREA_OPEN_CREDIT_SQL, [toStaffId, area]);
            await connection.commit();
            return { outletsMoved: outlets.length, billsMoved, openCreditBills: Number(creditRows[0]?.bill_count) || 0, openCreditAmount: Number(creditRows[0]?.amount) || 0 };
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    static async previewAreaTransfer({ fromStaffId, areaName }) {
        const area = normalizeAreaName(areaName);
        const [[outlets]] = await db.execute(
            `SELECT COUNT(*) AS outlet_count FROM staff_counters WHERE staff_id = ? AND UPPER(TRIM(location_name)) = ?`,
            [fromStaffId, area]
        );
        const [[bills]] = await db.execute(AREA_OPEN_CREDIT_SQL, [fromStaffId, area]);
        return { outletCount: Number(outlets.outlet_count) || 0, openCreditBills: Number(bills?.bill_count) || 0, openCreditAmount: Number(bills?.amount) || 0 };
    }

    static async getAllLocations(staffId) {
        const [rows] = await db.execute(
            'SELECT * FROM staff_locations WHERE staff_id = ?',
            [staffId]
        );
        return rows;
    }

    static async getAreaDirectory() {
        const [rows] = await db.execute(`
            SELECT location_name, 'outlet' AS source, NULL AS holiday_day FROM staff_counters
            WHERE location_name IS NOT NULL AND TRIM(location_name) <> ''
            UNION ALL
            SELECT location_name, 'assignment' AS source, NULL AS holiday_day FROM staff_locations
            WHERE location_name IS NOT NULL AND TRIM(location_name) <> ''
            UNION ALL
            SELECT name AS location_name, 'area' AS source, holiday_day FROM areas
        `);
        const areas = new Map();
        for (const row of rows) {
            const name = normalizeAreaName(row.location_name);
            if (!areas.has(name)) areas.set(name, { name, outlet_count: 0, assignment_count: 0, holiday_day: null });
            if (row.source === 'area' && row.holiday_day) areas.get(name).holiday_day = row.holiday_day;
            if (row.source !== 'area') areas.get(name)[row.source === 'outlet' ? 'outlet_count' : 'assignment_count'] += 1;
        }
        return [...areas.values()].sort((a, b) => a.name.localeCompare(b.name));
    }

    // Areas used by a company's staff (bit assignments and outlet locations).
    static async getAreasByCompany(companyId) {
        const [rows] = await db.execute(
            `SELECT location_name FROM staff_locations
             WHERE location_name IS NOT NULL AND TRIM(location_name) <> ''
               AND staff_id IN (
                   SELECT s.id FROM staff s WHERE s.company_id = ?
                   UNION SELECT sc.staff_id FROM staff_companies sc WHERE sc.company_id = ?
               )
             UNION
             SELECT location_name FROM staff_counters
             WHERE location_name IS NOT NULL AND TRIM(location_name) <> ''
               AND staff_id IN (
                   SELECT s.id FROM staff s WHERE s.company_id = ?
                   UNION SELECT sc.staff_id FROM staff_companies sc WHERE sc.company_id = ?
               )`,
            [companyId, companyId, companyId, companyId]
        );
        const names = new Set(rows.map(row => normalizeAreaName(row.location_name)).filter(Boolean));
        return [...names].sort((a, b) => a.localeCompare(b));
    }

    // Areas one staff member works in (bit assignments and outlet locations).
    static async getAreasByStaff(staffId) {
        const [rows] = await db.execute(
            `SELECT location_name FROM staff_locations
             WHERE staff_id = ? AND location_name IS NOT NULL AND TRIM(location_name) <> ''
             UNION
             SELECT location_name FROM staff_counters
             WHERE staff_id = ? AND location_name IS NOT NULL AND TRIM(location_name) <> ''`,
            [staffId, staffId]
        );
        const names = new Set(rows.map(row => normalizeAreaName(row.location_name)).filter(Boolean));
        return [...names].sort((a, b) => a.localeCompare(b));
    }

    static async getAllAssignedLocationNames() {
        const [rows] = await db.execute(
            `SELECT DISTINCT location_name
             FROM staff_locations
             WHERE location_name IS NOT NULL AND TRIM(location_name) <> ''
             ORDER BY location_name`
        );
        return rows.map((row) => row.location_name);
    }

    static async createArea(name, holidayDay = null) {
        const normalized = normalizeAreaName(name);
        const existing = await this.getAreaDirectory();
        if (existing.some(area => area.name === normalized)) {
            const error = new Error('This area already exists. Use a different name, such as DUMDUM-1.');
            error.code = 'ER_DUP_ENTRY';
            throw error;
        }
        const holiday = normalizeHolidayDays(holidayDay);
        const [result] = await db.execute('INSERT INTO areas (name, holiday_day) VALUES (?, ?)', [normalized, holiday]);
        return { id: result.insertId, name: normalized, holiday_day: holiday };
    }

    // Sets an area's weekly holiday (null clears it). Areas that so far exist
    // only on outlets or staff assignments are added to the registry.
    static async setAreaHoliday(name, holidayDay) {
        const normalized = normalizeAreaName(name);
        if (!(await this.getAreaDirectory()).some(area => area.name === normalized)) return null;
        const holiday = normalizeHolidayDays(holidayDay);
        await db.execute(
            'INSERT INTO areas (name, holiday_day) VALUES (?, ?) ON DUPLICATE KEY UPDATE holiday_day = VALUES(holiday_day)',
            [normalized, holiday]
        );
        return { name: normalized, holiday_day: holiday };
    }

    static async deleteArea(name) {
        const normalized = normalizeAreaName(name);
        const area = (await this.getAreaDirectory()).find(entry => entry.name === normalized);
        if (!area) return false;
        if (area.outlet_count > 0 || area.assignment_count > 0) {
            const error = new Error('This area is used by outlets or staff assignments. Reassign them before deleting it.');
            error.code = 'AREA_IN_USE';
            throw error;
        }
        await db.execute('DELETE FROM route_areas WHERE area_name = ?', [normalized]);
        const [result] = await db.execute('DELETE FROM areas WHERE name = ?', [normalized]);
        return result.affectedRows > 0;
    }

    static async getAll(includeInactive = false, companyId = null) {
        const filters = [];
        const params = [];
        if (!includeInactive) {
            filters.push('s.is_active = 1');
        }
        if (companyId) {
            filters.push(`(
                s.company_id = ?
                OR EXISTS (
                    SELECT 1 FROM staff_companies sc_filter
                    WHERE sc_filter.staff_id = s.id AND sc_filter.company_id = ?
                )
            )`);
            params.push(companyId, companyId);
        }
        const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
        const [rows] = await db.execute(
            `SELECT s.id, s.name, s.contact_no, s.email, s.company_id, s.staff_type, s.staff_category, s.login_id, s.is_active, s.bawarchee_role,
                    COALESCE(sc.company_names, c.name) AS company_name,
                    sc.company_ids
             FROM staff s
             LEFT JOIN companies c ON s.company_id = c.id
             LEFT JOIN (
                 SELECT sc.staff_id,
                        GROUP_CONCAT(c2.name ORDER BY c2.name SEPARATOR ', ') AS company_names,
                        GROUP_CONCAT(c2.id ORDER BY c2.name) AS company_ids
                 FROM staff_companies sc
                 INNER JOIN companies c2 ON c2.id = sc.company_id
                 GROUP BY sc.staff_id
             ) sc ON sc.staff_id = s.id
             ${whereClause}
             ORDER BY s.name`,
            params
        );
        return rows;
    }

    static async getOutletsForStaffAndDay(staffId, dayName) {
        const [rows] = await db.execute(
            `SELECT id, outlet_erp_id, outlet_name, contact_number, whatsapp_number, location_name,
                    address, google_location, has_gst, gst_number, serial_no, priority_number, operating_hours
             FROM staff_counters
             WHERE staff_id = ? AND day = ?
             ORDER BY COALESCE(location_name, ''), COALESCE(priority_number, 999999), COALESCE(serial_no, 999999), id`,
            [staffId, dayName]
        );
        return rows;
    }

    static async getAllCountersForStaff(staffId) {
        const [rows] = await db.execute(
            `SELECT id, outlet_erp_id, outlet_name, contact_number, whatsapp_number,
                    location_name, address, google_location, has_gst, gst_number, day,
                    serial_no, priority_number, operating_hours
             FROM staff_counters
             WHERE staff_id = ?
             ORDER BY FIELD(day, 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'CNF'),
                      COALESCE(location_name, ''), COALESCE(priority_number, 999999),
                      COALESCE(serial_no, 999999), outlet_name`,
            [staffId]
        );
        return rows;
    }

    static async getAllCounters() {
        const [rows] = await db.execute(
            `SELECT sc.id, sc.outlet_erp_id, sc.outlet_name, sc.contact_number, sc.whatsapp_number,
                    sc.location_name, sc.address, sc.google_location, sc.has_gst, sc.gst_number, sc.day,
                    sc.serial_no, sc.priority_number, sc.operating_hours,
                    s.name AS staff_name
             FROM staff_counters sc
             INNER JOIN staff s ON s.id = sc.staff_id
             ORDER BY s.name, sc.day, COALESCE(sc.location_name, ''), COALESCE(sc.priority_number, 999999), COALESCE(sc.serial_no, 999999), sc.outlet_name`
        );
        return rows;
    }

    static async getMissingSalesOutletsForDate(staffId, dayName, date) {
        const [rows] = await db.execute(
            `SELECT c.id, c.outlet_erp_id, c.outlet_name, c.contact_number, c.whatsapp_number, c.location_name, c.address, c.google_location 
             FROM staff_counters c
             INNER JOIN staff s ON s.id = c.staff_id
             WHERE c.staff_id = ?
               AND (c.day = ? OR (s.staff_type = 'cnf' AND c.day = 'CNF'))
               AND c.id NOT IN (
                   SELECT outlet_id FROM staff_sales 
                   WHERE staff_id = ? AND sale_date = ?
               )`,
            [staffId, dayName, staffId, date]
        );
        return rows;
    }

    static async getNextStickerNumber(connection) {
        await connection.execute(
            'INSERT IGNORE INTO sticker_sequence (id, seq_value) VALUES (1, 0)'
        );
        await connection.execute(
            'UPDATE sticker_sequence SET seq_value = seq_value + 1 WHERE id = 1'
        );
        const [rows] = await connection.execute(
            'SELECT seq_value FROM sticker_sequence WHERE id = 1'
        );
        if (!rows[0]) {
            throw new Error('Sticker sequence not initialized. Run node src/initDB.js on the server.');
        }
        return formatStickerNumber(rows[0].seq_value);
    }

    static async getNextSilInvoiceNumber(connection, reservedNumbers = []) {
        const [rows] = await connection.query(
            `WITH sil_numbers AS (
                 SELECT REGEXP_REPLACE(UPPER(invoice_number), '[^A-Z0-9]', '') AS invoice_number FROM staff_sales
                 UNION ALL
                 SELECT REGEXP_REPLACE(UPPER(invoice_number), '[^A-Z0-9]', '') AS invoice_number FROM dms_sales
             )
             SELECT CAST(COALESCE(MAX(CAST(REGEXP_REPLACE(invoice_number, '^SIL(AUTO)?', '') AS UNSIGNED)), 0) AS CHAR) AS last_number
             FROM sil_numbers WHERE invoice_number REGEXP '^SIL(AUTO)?[0-9]{1,18}$'`
        );
        let nextNumber = BigInt(rows[0].last_number) + 1n;
        const reservedKeys = new Set(reservedNumbers.map(normalizeInvoiceNumber));
        for (;;) {
            const suffix = String(nextNumber).padStart(6, '0');
            const invoiceNumber = `SIL${suffix}`;
            const reserved = [invoiceNumber, `SILAUTO${suffix}`];
            if (reserved.some((value) => reservedKeys.has(normalizeInvoiceNumber(value)))) {
                nextNumber += 1n;
                continue;
            }
            const [used] = await connection.query(
                `SELECT 1 FROM staff_sales
                 WHERE REGEXP_REPLACE(UPPER(invoice_number), '[^A-Z0-9]', '') IN (?)
                 UNION ALL
                 SELECT 1 FROM dms_sales
                 WHERE REGEXP_REPLACE(UPPER(invoice_number), '[^A-Z0-9]', '') IN (?)
                 LIMIT 1`,
                [reserved, reserved]
            );
            if (!used.length) return invoiceNumber;
            nextNumber += 1n;
        }
    }

    static async saveSales(staffId, date, salesData, options = {}) {
        // salesData: [{ outletId, itemCount, invoiceNumber, price, lineItems? }] -> returns sticker print data
        const companyName = String(options.companyName || '').trim();
        const connection = await db.getConnection();

        try {
            await connection.beginTransaction();
            const stickers = [];

            for (const sale of salesData) {
                const item = { ...sale };
                let generatedSticker = null;
                if (companyName.toUpperCase() === 'SIL' && item.requisitionNumber && !item.invoiceNumber) {
                    const lines = Array.isArray(item.lineItems) ? item.lineItems.map(StaffModel.normalizeSaleLineItem) : [];
                    if (!lines.length || lines.some((line) => !line.productErpId || line.productErpId === '__existing_sale__' || !(line.qty > 0))) {
                        throw new Error('An automatic SIL invoice requires valid product quantities for stock deduction.');
                    }
                    // Hold the shared sticker sequence lock through the sale transaction.
                    // Use the invoice series, rather than the sticker number, for the invoice.
                    generatedSticker = await StaffModel.getNextStickerNumber(connection);
                    item.invoiceNumber = await StaffModel.getNextSilInvoiceNumber(connection);
                }
                const [existing] = await connection.execute(
                    `SELECT id, sticker_number FROM staff_sales
                     WHERE staff_id = ? AND outlet_id = ? AND sale_date = ? AND invoice_number = ?`,
                    [staffId, item.outletId, date, item.invoiceNumber]
                );

                if (generatedSticker && existing.length) throw new Error('The generated SIL invoice number already exists.');
                let saleId = existing[0]?.id ?? null;
                let stickerNumber = existing[0]?.sticker_number ?? null;

                if (saleId) {
                    await connection.execute(
                        `UPDATE staff_sales
                         SET item_count = ?,
                             packed_item_count = ?,
                             price = ?,
                             payment_mode = ?,
                             bill_type = COALESCE(?, bill_type),
                             delivery_boy_id = ?,
                             vehicle_no = ?,
                             balance_amount = IF(paid_amount = 0, ? + bounce_charges, balance_amount)
                         WHERE id = ?`,
                        [
                            item.itemCount,
                            item.itemCount,
                            item.price,
                            item.paymentMode,
                            item.billType || null,
                            item.deliveryBoyId,
                            item.vehicleNo,
                            item.price,
                            saleId,
                        ]
                    );
                } else {
                    stickerNumber = generatedSticker || await StaffModel.getNextStickerNumber(connection);
                    const [insertResult] = await connection.execute(
                        `INSERT INTO staff_sales
                         (staff_id, outlet_id, sale_date, item_count, packed_item_count, invoice_number, price, sticker_number, payment_mode, delivery_boy_id, vehicle_no, paid_amount, balance_amount,
                          bill_type, created_by_type, created_by_id)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
                        [
                            staffId,
                            item.outletId,
                            date,
                            item.itemCount,
                            item.itemCount,
                            item.invoiceNumber,
                            item.price,
                            stickerNumber,
                            item.paymentMode,
                            item.deliveryBoyId,
                            item.vehicleNo,
                            item.price,
                            item.billType || null,
                            ...actorParams(),
                        ]
                    );
                    saleId = insertResult.insertId;
                }

                const [outletRows] = await connection.execute(
                    'SELECT outlet_name, outlet_erp_id FROM staff_counters WHERE id = ?',
                    [item.outletId]
                );

                const [deliveryBoyRows] = await connection.execute(
                    'SELECT name FROM delivery_boys WHERE id = ?',
                    [item.deliveryBoyId]
                );

                if (saleId) {
                    await connection.execute(
                        `INSERT INTO staff_sale_status_history (sale_id, status, changed_at, changed_by_type, changed_by_id)
                         SELECT ?, 'not_packing', NOW(), ?, ?
                         WHERE NOT EXISTS (
                             SELECT 1 FROM staff_sale_status_history WHERE sale_id = ?
                         )`,
                        [saleId, ...actorParams(), saleId]
                    );
                }

                if (Array.isArray(item.lineItems) && item.lineItems.length) {
                    await StaffModel.saveSaleItems(connection, saleId, item.lineItems);
                }

                if (item.requisitionNumber) {
                    const [requisitionResult] = await connection.execute(
                        `UPDATE purchase_requisitions
                         SET status = 'invoiced', invoiced_sale_id = ?, invoiced_at = NOW()
                         WHERE UPPER(requisition_number) = UPPER(?)
                           AND staff_id = ?
                           AND outlet_id = ?
                           AND status = 'approved'${generatedSticker ? ' AND DATE(created_at) = ?' : ''}`,
                        [saleId, item.requisitionNumber, staffId, item.outletId, ...(generatedSticker ? [date] : [])]
                    );
                    if (!requisitionResult.affectedRows) {
                        const error = new Error(
                            generatedSticker
                                ? `Requisition ${item.requisitionNumber} must be approved, unbilled, and dated ${date}.`
                                : `Requisition ${item.requisitionNumber} is not approved or has already been invoiced.`
                        );
                        error.code = 'REQUISITION_NOT_APPROVED';
                        throw error;
                    }
                }

                stickers.push({
                    saleId,
                    outletId: item.outletId,
                    stickerNumber,
                    shopName: outletRows[0]?.outlet_name || 'Unknown Shop',
                    outletErpId: outletRows[0]?.outlet_erp_id || '',
                    invoiceNumber: item.invoiceNumber,
                    itemCount: item.itemCount,
                    amount: item.price,
                    paymentMode: item.paymentMode,
                    billType: item.billType || null,
                    deliveryBoyName: deliveryBoyRows[0]?.name || '',
                    vehicleNo: item.vehicleNo || '',
                });
            }

            if (companyName) {
                const detailedLineItems = salesData.flatMap((sale) =>
                    Array.isArray(sale.lineItems) ? sale.lineItems : []
                );
                if (detailedLineItems.length) {
                    const stockSource = companyName.toUpperCase() === 'SIL' && stickers.length === 1
                        ? `SIL sale ${stickers[0].invoiceNumber}` : undefined;
                    await PhysicalStockModel.deductStockForCompany(
                        connection,
                        companyName,
                        detailedLineItems,
                        stockSource
                    );
                }
            }

            await connection.commit();
            return stickers;
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    static async getAllSalesByDate(date, search = '', scope = '', report = {}) {
        const isReport = scope === 'delivery_report';
        // Delivery report: a delivered bill is dated by its delivery, a
        // cancelled bill by its cancellation (cancelling clears delivery_date).
        const reportDateSql = `CASE
                WHEN ss.packaging_status = 'cancelled' THEN COALESCE(DATE(tl.cancelled_at), DATE(ss.sale_date))
                WHEN ss.packaging_status = 'delivered' THEN COALESCE(ss.delivery_date, DATE(tl.delivered_at))
                ELSE COALESCE(ss.delivery_date, DATE(ss.sale_date))
            END`;
        const timelineSelect = isReport ? `
                    DATE_FORMAT(ss.sale_date, '%Y-%m-%d') AS sale_day,
                    DATE_FORMAT(tl.packing_at, '%Y-%m-%d %H:%i') AS packing_at,
                    DATE_FORMAT(tl.packing_done_at, '%Y-%m-%d %H:%i') AS packing_done_at,
                    DATE_FORMAT(tl.delivered_at, '%Y-%m-%d %H:%i') AS delivered_at,
                    DATE_FORMAT(tl.cancelled_at, '%Y-%m-%d %H:%i') AS cancelled_at,
                    DATE_FORMAT(${reportDateSql}, '%Y-%m-%d') AS report_date,` : '';
        const timelineJoin = isReport ? `
             LEFT JOIN (
                 SELECT sale_id,
                        MIN(CASE WHEN status = 'packing' THEN changed_at END) AS packing_at,
                        MIN(CASE WHEN status = 'packing_done' THEN changed_at END) AS packing_done_at,
                        MAX(CASE WHEN status = 'delivered' THEN changed_at END) AS delivered_at,
                        MAX(CASE WHEN status = 'cancelled' THEN changed_at END) AS cancelled_at
                 FROM staff_sale_status_history
                 GROUP BY sale_id
             ) tl ON tl.sale_id = ss.id` : '';
        let query = `
            SELECT ss.id,${timelineSelect}
                    ss.staff_id, ss.outlet_id,
                    -- Plain text: a raw DATE becomes the previous day in UTC when sent as JSON from an India-time server.
                    DATE_FORMAT(ss.sale_date, '%Y-%m-%d') AS sale_date,
                    ss.item_count, ss.packed_item_count, ss.box_count, ss.packet_count, ss.price,
                    COALESCE(cancelled.total_amount, 0) AS cancelled_amount,
                    GREATEST(0, ss.price + ss.bounce_charges - COALESCE(cancelled.total_amount, 0)) AS effective_price,
                    ss.invoice_number,
                    ss.sticker_number, ss.packaging_status, ss.delivery_boy_id, ss.delivery_staff_id, ss.packed_by_id, ss.vehicle_no,
                    ss.in_suspense, DATE_FORMAT(ss.suspense_at, '%Y-%m-%d %H:%i:%s') AS suspense_at, ss.suspense_reason,
                    ${scope === 'assignments' ? 'ssh.dispatched_at IS NOT NULL AS was_dispatched, sp.collector_names,' : ''}
                    DATE_FORMAT(ss.delivery_date, '%Y-%m-%d') AS delivery_date,
                    DATE_FORMAT(ssh.status_updated_at, '%Y-%m-%d %H:%i:%s') AS status_updated_at,
                    DATE_FORMAT(ssh.packing_date, '%Y-%m-%d') AS packing_date,
                    CASE
                        WHEN COALESCE(sp.payment_count, 0) > 0 THEN COALESCE(sp.paid_amount, 0)
                        ELSE ss.paid_amount
                    END AS paid_amount,
                    CASE
                        WHEN COALESCE(sp.payment_count, 0) > 0
                            THEN GREATEST(
                                0,
                                ss.price + ss.bounce_charges - COALESCE(cancelled.total_amount, 0) - COALESCE(sp.paid_amount, 0)
                            )
                        ELSE ss.balance_amount
                    END AS balance_amount,
                    ss.payment_mode, ss.bill_type,
                    COALESCE(sp.payment_count, 0) AS payment_count,
                    COALESCE(sp.credit_count, 0) AS credit_count,
                    sc.outlet_name, sc.outlet_erp_id, sc.location_name, sc.google_location, s.name as staff_name,
                    outlet_staff.id AS outlet_staff_id, outlet_staff.name AS outlet_staff_name,
                    DATE_FORMAT(ss.sale_date, '%d-%m-%Y') as formatted_date,
                    COALESCE(db.name, (SELECT name FROM staff WHERE id = ss.delivery_staff_id)) as delivery_boy_name,
                    packer.name AS packed_by_name,
                    COALESCE(staff_company.company_names, c.name) AS company_name,
                    COALESCE(staff_company.company_ids, s.company_id) AS company_ids
             FROM staff_sales ss
             LEFT JOIN staff_counters sc ON ss.outlet_id = sc.id
             LEFT JOIN staff s ON ss.staff_id = s.id
             LEFT JOIN staff outlet_staff ON outlet_staff.id = sc.staff_id
             LEFT JOIN delivery_boys db ON ss.delivery_boy_id = db.id
             LEFT JOIN delivery_boys packer ON ss.packed_by_id = packer.id
             LEFT JOIN companies c ON s.company_id = c.id
             LEFT JOIN (
                 SELECT sc_map.staff_id,
                        GROUP_CONCAT(c2.name ORDER BY c2.name SEPARATOR ', ') AS company_names,
                        GROUP_CONCAT(c2.id ORDER BY c2.name) AS company_ids
                 FROM staff_companies sc_map
                 INNER JOIN companies c2 ON c2.id = sc_map.company_id
                 GROUP BY sc_map.staff_id
             ) staff_company ON staff_company.staff_id = s.id
             LEFT JOIN (
                 SELECT sale_payments.sale_id,
                        COUNT(*) AS payment_count,
                        ${scope === 'assignments' ? `GROUP_CONCAT(DISTINCT CASE
                            WHEN payment_mode IN ('cash', 'upi', 'cheque') AND amount > 0
                            THEN COALESCE(NULLIF(TRIM(collector.name), ''), NULLIF(TRIM(collector_name), ''))
                        END SEPARATOR ', ') AS collector_names,` : ''}
                        SUM(payment_mode = 'credit') AS credit_count,
                        SUM(CASE
                            WHEN payment_mode IN ('cash', 'upi', 'cheque') THEN amount
                            ELSE 0
                        END) AS paid_amount
                 FROM sale_payments
                 ${scope === 'assignments' ? 'LEFT JOIN staff collector ON collector.id = sale_payments.collector_staff_id' : ''}
                 GROUP BY sale_payments.sale_id
             ) sp ON sp.sale_id = ss.id
             LEFT JOIN (
                 SELECT sale_id, SUM(amount) AS total_amount
                 FROM order_cancellations
                 GROUP BY sale_id
             ) cancelled ON cancelled.sale_id = ss.id
             LEFT JOIN (
                 SELECT sale_id,
                        MAX(changed_at) AS status_updated_at,
                        MAX(CASE WHEN status = 'out_for_delivery' THEN changed_at END) AS dispatched_at,
                        MIN(CASE WHEN status = 'packing_done' THEN changed_at END) AS packing_date
                 FROM staff_sale_status_history
                 GROUP BY sale_id
             ) ssh ON ssh.sale_id = ss.id${timelineJoin}
        `;
        const params = [];
        const conditions = [];

        if (date) {
            conditions.push(scope === 'assignments'
                ? `(ss.delivery_date = ? OR (ss.delivery_date IS NULL AND DATE(ssh.dispatched_at) = ?))`
                : 'ss.sale_date = ?');
            params.push(date);
            if (scope === 'assignments') params.push(date);
        }

        // Delivery report: one company (or one invoice), optional date range
        // on the delivered / cancelled date (none = all time), optional statuses.
        if (isReport) {
            if (report.invoice) {
                conditions.push('ss.invoice_number = ?');
                params.push(String(report.invoice));
            }
            if (report.companyId) {
                conditions.push('FIND_IN_SET(?, COALESCE(staff_company.company_ids, s.company_id)) > 0');
                params.push(String(report.companyId));
            }
            if (report.from) { conditions.push(`${reportDateSql} >= ?`); params.push(report.from); }
            if (report.to) { conditions.push(`${reportDateSql} <= ?`); params.push(report.to); }
            // No status list = all statuses, including bills not yet delivered.
            const statuses = report.statuses || [];
            if (!report.invoice && statuses.length) {
                conditions.push(`ss.packaging_status IN (${statuses.map(() => '?').join(', ')})`);
                params.push(...statuses);
            }
        }

        const normalizedSearch = String(search || '').trim();
        if (normalizedSearch) {
            const searchTerm = `%${normalizedSearch}%`;
            conditions.push(`(
                sc.outlet_name LIKE ?
                OR sc.outlet_erp_id LIKE ?
                OR sc.location_name LIKE ?
                OR s.name LIKE ?
                OR ss.sticker_number LIKE ?
                OR ss.invoice_number LIKE ?
                OR CAST(ss.id AS CHAR) LIKE ?
            )`);
            params.push(searchTerm, searchTerm, searchTerm, searchTerm, searchTerm, searchTerm, searchTerm);
        }

        if (conditions.length) {
            query += ` WHERE ${conditions.join(' AND ')}`;
        }

        query += ` ORDER BY ss.sale_date DESC, ss.id DESC`;

        if (scope !== 'packaging' && scope !== 'assignments' && scope !== 'delivery_report') {
            query += ` LIMIT 10000`;
        }

        const [rows] = await db.execute(query, params);
        // Handed-over outlets: "NEW EMPLOYEE (prev: SELLER)" and current_staff_id.
        return withCurrentEmployee(rows);
    }

    static async getSalesByDate(staffId, date) {
        const [rows] = await db.execute(
            `SELECT ss.id,
                    ss.staff_id, ss.outlet_id, ss.sale_date, ss.item_count, ss.packed_item_count, ss.box_count, ss.packet_count, ss.price, ss.invoice_number, 
                    ss.sticker_number, ss.payment_mode, ss.bill_type, ss.paid_amount, ss.balance_amount, 
                    ss.reference_no, ss.reference_date, ss.credit_days, ss.vehicle_no,
                    DATE_FORMAT(ss.delivery_date, '%Y-%m-%d') AS delivery_date,
                    ss.packaging_status,
                    DATE_FORMAT(ssh.status_updated_at, '%Y-%m-%d %H:%i:%s') AS status_updated_at,
                    sc.outlet_name, sc.outlet_erp_id, sc.location_name, s.name AS staff_name,
                    db.name as delivery_boy_name
             FROM staff_sales ss
             LEFT JOIN staff_counters sc ON ss.outlet_id = sc.id
             LEFT JOIN staff s ON ss.staff_id = s.id
             LEFT JOIN delivery_boys db ON ss.delivery_boy_id = db.id
             LEFT JOIN (
                 SELECT sale_id, MAX(changed_at) AS status_updated_at
                 FROM staff_sale_status_history
                 GROUP BY sale_id
             ) ssh ON ssh.sale_id = ss.id
             WHERE ss.staff_id = ? AND ss.sale_date = ?`,
            [staffId, date]
        );
        return rows;
    }

    static async getSaleById(saleId) {
        const [rows] = await db.execute(
                `SELECT ss.id,
                    ss.staff_id, ss.outlet_id, ss.sale_date, ss.item_count, ss.packed_item_count, ss.box_count, ss.packet_count, ss.price, ss.invoice_number,
                    ss.sticker_number, ss.bill_type, ss.paid_amount, ss.balance_amount, ss.packaging_status, ss.delivery_staff_id, ss.delivery_boy_id,
                    ss.packed_by_id,
                    DATE_FORMAT(ss.delivery_date, '%Y-%m-%d') AS delivery_date,
                    DATE_FORMAT(ssh.status_updated_at, '%Y-%m-%d %H:%i:%s') AS status_updated_at,
                    sc.outlet_name, sc.outlet_erp_id, sc.location_name, s.name AS staff_name,
                    COALESCE(db.name, (SELECT name FROM staff WHERE id = ss.delivery_staff_id)) AS delivery_boy_name, packer.name AS packed_by_name, ss.vehicle_no
             FROM staff_sales ss
             LEFT JOIN staff_counters sc ON ss.outlet_id = sc.id
             LEFT JOIN staff s ON ss.staff_id = s.id
             LEFT JOIN delivery_boys db ON ss.delivery_boy_id = db.id
             LEFT JOIN delivery_boys packer ON ss.packed_by_id = packer.id
             LEFT JOIN (
                 SELECT sale_id, MAX(changed_at) AS status_updated_at
                 FROM staff_sale_status_history
                 GROUP BY sale_id
             ) ssh ON ssh.sale_id = ss.id
             WHERE ss.id = ?`,
            [saleId]
        );
        return rows[0] || null;
    }

    static async generateUniqueBillNumber(staffId, companyName, reserved = []) {
        if (String(companyName || '').trim().toUpperCase() === 'SIL') {
            return StaffModel.getNextSilInvoiceNumber(db, reserved);
        }
        const prefix = getCompanyBillPrefix(companyName);
        const [rows] = await db.execute(
            'SELECT invoice_number FROM staff_sales WHERE staff_id = ?',
            [staffId]
        );

        const used = new Set(
            rows
                .map((row) => normalizeInvoiceNumber(row.invoice_number))
                .filter(Boolean)
        );

        reserved.forEach((value) => {
            const normalized = normalizeInvoiceNumber(value);
            if (normalized) {
                used.add(normalized);
            }
        });

        for (let attempt = 0; attempt < 100; attempt += 1) {
            const randomPart = String(Math.floor(100000 + Math.random() * 900000));
            const billNo = `${prefix}${randomPart}`;
            if (!used.has(normalizeInvoiceNumber(billNo))) {
                return billNo;
            }
        }

        return `${prefix}${Date.now().toString().slice(-6)}`;
    }

    static async findSaleByInvoice(staffId, invoiceNumber, excludeSaleId = null) {
        const normalizedInvoiceNumber = normalizeInvoiceNumber(invoiceNumber);
        if (!normalizedInvoiceNumber) {
            return null;
        }

        const params = [staffId];
        let excludeClause = '';

        if (excludeSaleId) {
            excludeClause = ' AND id <> ?';
            params.push(excludeSaleId);
        }

        const [rows] = await db.execute(
            `SELECT id, invoice_number
             FROM staff_sales
             WHERE staff_id = ?
             ${excludeClause}
             ORDER BY id DESC`,
            params
        );
        return rows.find((row) => normalizeInvoiceNumber(row.invoice_number) === normalizedInvoiceNumber) || null;
    }

    // staffId (optional) limits results to one marketing staff member's own sales.
    static async searchSalesByInvoice(invoiceNumber, staffId = null) {
        const term = String(invoiceNumber || '').trim();
        if (!term) {
            return [];
        }

        const normalizedTerm = normalizeInvoiceNumber(term);
        const likeTerm = `%${term}%`;

        const [rows] = await db.execute(
            `SELECT ss.id,
                    ss.staff_id, ss.outlet_id, ss.sale_date, ss.item_count, ss.packed_item_count,
                    ss.box_count, ss.packet_count, ss.price, ss.invoice_number,
                    ss.sticker_number, ss.packaging_status, ss.delivery_boy_id, ss.delivery_staff_id, ss.packed_by_id, ss.vehicle_no,
                    DATE_FORMAT(ss.delivery_date, '%Y-%m-%d') AS delivery_date,
                    DATE_FORMAT(ssh.status_updated_at, '%Y-%m-%d %H:%i:%s') AS status_updated_at,
                    DATE_FORMAT(ssh.packing_date, '%Y-%m-%d') AS packing_date,
                    ss.paid_amount, ss.balance_amount, ss.payment_mode, ss.bill_type,
                    ss.reference_no, ss.reference_date, ss.credit_days,
                    COALESCE(sp.payment_count, 0) AS payment_count,
                    sc.outlet_name, sc.outlet_erp_id, sc.location_name, sc.google_location, sc.contact_number,
                    s.name AS staff_name,
                    outlet_staff.id AS outlet_staff_id, outlet_staff.name AS outlet_staff_name,
                    DATE_FORMAT(ss.sale_date, '%d-%m-%Y') AS formatted_date,
                    COALESCE(db.name, (SELECT name FROM staff WHERE id = ss.delivery_staff_id)) AS delivery_boy_name,
                    packer.name AS packed_by_name,
                    COALESCE(staff_company.company_names, c.name) AS company_name,
                    COALESCE(staff_company.company_ids, s.company_id) AS company_ids
             FROM staff_sales ss
             LEFT JOIN staff_counters sc ON ss.outlet_id = sc.id
             LEFT JOIN staff s ON ss.staff_id = s.id
             LEFT JOIN staff outlet_staff ON outlet_staff.id = sc.staff_id
             LEFT JOIN delivery_boys db ON ss.delivery_boy_id = db.id
             LEFT JOIN delivery_boys packer ON ss.packed_by_id = packer.id
             LEFT JOIN companies c ON s.company_id = c.id
             LEFT JOIN (
                 SELECT sc_map.staff_id,
                        GROUP_CONCAT(c2.name ORDER BY c2.name SEPARATOR ', ') AS company_names,
                        GROUP_CONCAT(c2.id ORDER BY c2.name) AS company_ids
                 FROM staff_companies sc_map
                 INNER JOIN companies c2 ON c2.id = sc_map.company_id
                 GROUP BY sc_map.staff_id
             ) staff_company ON staff_company.staff_id = s.id
             LEFT JOIN (
                 SELECT sale_id, COUNT(*) AS payment_count
                 FROM sale_payments
                 GROUP BY sale_id
             ) sp ON sp.sale_id = ss.id
             LEFT JOIN (
                 SELECT sale_id,
                        MAX(changed_at) AS status_updated_at,
                        MIN(CASE WHEN status = 'packing_done' THEN changed_at END) AS packing_date
                 FROM staff_sale_status_history
                 GROUP BY sale_id
             ) ssh ON ssh.sale_id = ss.id
             WHERE (ss.invoice_number LIKE ?
                OR ss.sticker_number LIKE ?
                OR CAST(ss.id AS CHAR) LIKE ?
                -- "IN-5784-885" finds IN5784885 (and the other way round): ignore - space / . on both sides.
                OR LOWER(REPLACE(REPLACE(REPLACE(REPLACE(ss.invoice_number, '-', ''), ' ', ''), '/', ''), '.', '')) LIKE ?)
               AND (? IS NULL OR ss.staff_id = ?)
             ORDER BY ss.sale_date DESC, ss.id DESC
             LIMIT 50`,
            [likeTerm, likeTerm, likeTerm, `%${normalizedTerm || term.toLowerCase()}%`, staffId, staffId]
        );

        if (normalizedTerm) {
            rows.sort((a, b) => {
                const aExact = normalizeInvoiceNumber(a.invoice_number) === normalizedTerm ? 0 : 1;
                const bExact = normalizeInvoiceNumber(b.invoice_number) === normalizedTerm ? 0 : 1;
                return aExact - bExact;
            });
        }

        return rows;
    }

    // One outlet = one ERP ID. The same shop has a counter row per staff/day
    // (sometimes with spelling variants), while many different shops share a
    // name, so outlets are grouped by the normalized ERP ID, never by name.
    // With staffId, only that staff member's counters and own sales are included.
    static async searchOutlets(searchTerm, staffId = null) {
        const term = String(searchTerm || '').trim();
        if (!term) {
            return [];
        }
        const likeTerm = `%${term}%`;

        const [rows] = await db.execute(
            `SELECT UPPER(TRIM(sc.outlet_erp_id)) AS outlet_key,
                    MAX(sc.outlet_erp_id) AS outlet_erp_id,
                    GROUP_CONCAT(DISTINCT sc.outlet_name ORDER BY sc.outlet_name SEPARATOR ' | ') AS outlet_names,
                    GROUP_CONCAT(DISTINCT NULLIF(TRIM(sc.location_name), '') ORDER BY sc.location_name SEPARATOR ', ') AS locations,
                    GROUP_CONCAT(DISTINCT s.name ORDER BY s.name SEPARATOR ', ') AS staff_names,
                    GROUP_CONCAT(DISTINCT NULLIF(TRIM(sc.contact_number), '') SEPARATOR ', ') AS contacts,
                    COUNT(ss.id) AS invoice_count,
                    COALESCE(SUM(CASE WHEN ss.packaging_status <> 'cancelled' THEN ss.balance_amount END), 0) AS total_outstanding,
                    DATE_FORMAT(MAX(ss.sale_date), '%Y-%m-%d') AS last_sale_date
             FROM staff_counters sc
             LEFT JOIN staff s ON s.id = sc.staff_id
             LEFT JOIN staff_sales ss ON ss.outlet_id = sc.id AND (? IS NULL OR ss.staff_id = ?)
             WHERE UPPER(TRIM(sc.outlet_erp_id)) IN (
                 SELECT UPPER(TRIM(m.outlet_erp_id))
                 FROM staff_counters m
                 WHERE m.outlet_name LIKE ? OR m.outlet_erp_id LIKE ? OR m.contact_number LIKE ?
             )
               AND (? IS NULL OR sc.staff_id = ? OR sc.id IN (SELECT own.outlet_id FROM staff_sales own WHERE own.staff_id = ?))
             GROUP BY outlet_key
             ORDER BY (COUNT(ss.id) > 0) DESC, MAX(ss.sale_date) DESC, outlet_names
             LIMIT 50`,
            [staffId, staffId, likeTerm, likeTerm, likeTerm, staffId, staffId, staffId]
        );
        return rows;
    }

    static async getOutletInvoices(outletKey, staffId = null) {
        const key = String(outletKey || '').trim().toUpperCase();
        if (!key) {
            return null;
        }

        const [[outlet]] = await db.execute(
            `SELECT UPPER(TRIM(sc.outlet_erp_id)) AS outlet_key,
                    MAX(sc.outlet_erp_id) AS outlet_erp_id,
                    GROUP_CONCAT(DISTINCT sc.outlet_name ORDER BY sc.outlet_name SEPARATOR ' | ') AS outlet_names,
                    GROUP_CONCAT(DISTINCT NULLIF(TRIM(sc.location_name), '') ORDER BY sc.location_name SEPARATOR ', ') AS locations,
                    GROUP_CONCAT(DISTINCT s.name ORDER BY s.name SEPARATOR ', ') AS staff_names,
                    GROUP_CONCAT(DISTINCT NULLIF(TRIM(sc.contact_number), '') SEPARATOR ', ') AS contacts,
                    GROUP_CONCAT(DISTINCT sc.day ORDER BY FIELD(sc.day, 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'CNF') SEPARATOR ', ') AS visit_days
             FROM staff_counters sc
             LEFT JOIN staff s ON s.id = sc.staff_id
             WHERE UPPER(TRIM(sc.outlet_erp_id)) = ?
               AND (? IS NULL OR sc.staff_id = ? OR sc.id IN (SELECT own.outlet_id FROM staff_sales own WHERE own.staff_id = ?))
             GROUP BY outlet_key`,
            [key, staffId, staffId, staffId]
        );
        if (!outlet) {
            return null;
        }

        const [invoices] = await db.execute(
            `SELECT ss.id, ss.invoice_number, ss.sticker_number,
                    DATE_FORMAT(ss.sale_date, '%Y-%m-%d') AS sale_date,
                    ss.price, ss.paid_amount, ss.balance_amount, ss.payment_mode, ss.credit_days,
                    ss.packaging_status, ss.item_count,
                    sc.outlet_name, sc.location_name,
                    s.name AS staff_name,
                    COALESCE(staff_company.company_names, c.name) AS company_name,
                    COALESCE(pay.payment_count, 0) AS payment_count,
                    DATE_FORMAT(pay.last_payment_date, '%Y-%m-%d') AS last_payment_date
             FROM staff_sales ss
             INNER JOIN staff_counters sc ON sc.id = ss.outlet_id
             LEFT JOIN staff s ON s.id = ss.staff_id
             LEFT JOIN companies c ON c.id = s.company_id
             LEFT JOIN (
                 SELECT sc_map.staff_id,
                        GROUP_CONCAT(c2.name ORDER BY c2.name SEPARATOR ', ') AS company_names
                 FROM staff_companies sc_map
                 INNER JOIN companies c2 ON c2.id = sc_map.company_id
                 GROUP BY sc_map.staff_id
             ) staff_company ON staff_company.staff_id = s.id
             LEFT JOIN (
                 SELECT sp.sale_id,
                        COUNT(*) AS payment_count,
                        MAX(CASE WHEN sp.payment_mode <> 'credit' THEN sp.payment_date END) AS last_payment_date
                 FROM sale_payments sp
                 INNER JOIN staff_sales ss2 ON ss2.id = sp.sale_id
                 INNER JOIN staff_counters sc2 ON sc2.id = ss2.outlet_id
                 WHERE UPPER(TRIM(sc2.outlet_erp_id)) = ?
                 GROUP BY sp.sale_id
             ) pay ON pay.sale_id = ss.id
             WHERE UPPER(TRIM(sc.outlet_erp_id)) = ?
               AND (? IS NULL OR ss.staff_id = ?)
             ORDER BY ss.sale_date DESC, ss.id DESC`,
            [key, key, staffId, staffId]
        );

        return { outlet, invoices };
    }

    static async getSaleDetailsById(saleId) {
        const createdBy = actorNameSql('ss', 'created_by');
        // purchase_requisitions stores the reviewer id in `reviewed_by` (not `reviewed_by_id`),
        // so the shared actor helper's join is pointed at that column here.
        const reviewedBy = actorNameSql('pr', 'reviewed_by');
        reviewedBy.joins = reviewedBy.joins.replaceAll('pr.reviewed_by_id', 'pr.reviewed_by');
        const photoBy = actorNameSql('ss', 'credit_photo_by');
        const [rows] = await db.execute(
            `SELECT ss.id,
                    ${createdBy.columns},
                    ss.cancellation_reason,
                    ss.credit_photo_url,
                    DATE_FORMAT(ss.credit_photo_at, '%Y-%m-%d %H:%i:%s') AS credit_photo_at,
                    ${photoBy.columns},
                    pr.requisition_number,
                    DATE_FORMAT(pr.created_at, '%Y-%m-%d %H:%i:%s') AS requisition_created_at,
                    req_staff.name AS requisition_raised_by,
                    DATE_FORMAT(pr.reviewed_at, '%Y-%m-%d %H:%i:%s') AS requisition_approved_at,
                    -- Requisitions approved before reviewer types were saved were approved by an admin.
                    COALESCE(reviewed_by_admin.username, reviewed_by_staff.name, reviewed_by_db.name,
                             IF(pr.reviewed_by_type IS NULL, legacy_reviewer.username, NULL)) AS requisition_approved_by,
                    ss.staff_id, ss.outlet_id, ss.sale_date, ss.item_count, ss.packed_item_count,
                    ss.box_count, ss.packet_count, ss.price, ss.invoice_number,
                    ss.sticker_number, ss.packaging_status, ss.delivery_boy_id, ss.delivery_staff_id, ss.packed_by_id, ss.vehicle_no,
                    DATE_FORMAT(ss.delivery_date, '%Y-%m-%d') AS delivery_date,
                    DATE_FORMAT(ssh.status_updated_at, '%Y-%m-%d %H:%i:%s') AS status_updated_at,
                    DATE_FORMAT(ssh.packing_date, '%Y-%m-%d') AS packing_date,
                    ss.paid_amount, ss.balance_amount, ss.payment_mode, ss.bill_type,
                    ss.reference_no, ss.reference_date, ss.credit_days,
                    COALESCE(sp.payment_count, 0) AS payment_count,
                    sc.outlet_name, sc.outlet_erp_id, sc.location_name, sc.google_location, sc.contact_number,
                    s.name AS staff_name,
                    outlet_staff.id AS outlet_staff_id, outlet_staff.name AS outlet_staff_name,
                    DATE_FORMAT(ss.sale_date, '%d-%m-%Y') AS formatted_date,
                    COALESCE(db.name, (SELECT name FROM staff WHERE id = ss.delivery_staff_id)) AS delivery_boy_name,
                    packer.name AS packed_by_name,
                    COALESCE(staff_company.company_names, c.name) AS company_name,
                    COALESCE(staff_company.company_ids, s.company_id) AS company_ids
             FROM staff_sales ss
             ${createdBy.joins}
             ${photoBy.joins}
             LEFT JOIN purchase_requisitions pr ON pr.invoiced_sale_id = ss.id
             LEFT JOIN staff req_staff ON req_staff.id = pr.staff_id
             ${reviewedBy.joins}
             LEFT JOIN admins legacy_reviewer ON pr.reviewed_by_type IS NULL AND legacy_reviewer.id = pr.reviewed_by
             LEFT JOIN staff_counters sc ON ss.outlet_id = sc.id
             LEFT JOIN staff s ON ss.staff_id = s.id
             LEFT JOIN staff outlet_staff ON outlet_staff.id = sc.staff_id
             LEFT JOIN delivery_boys db ON ss.delivery_boy_id = db.id
             LEFT JOIN delivery_boys packer ON ss.packed_by_id = packer.id
             LEFT JOIN companies c ON s.company_id = c.id
             LEFT JOIN (
                 SELECT sc_map.staff_id,
                        GROUP_CONCAT(c2.name ORDER BY c2.name SEPARATOR ', ') AS company_names,
                        GROUP_CONCAT(c2.id ORDER BY c2.name) AS company_ids
                 FROM staff_companies sc_map
                 INNER JOIN companies c2 ON c2.id = sc_map.company_id
                 GROUP BY sc_map.staff_id
             ) staff_company ON staff_company.staff_id = s.id
             LEFT JOIN (
                 SELECT sale_id, COUNT(*) AS payment_count
                 FROM sale_payments
                 GROUP BY sale_id
             ) sp ON sp.sale_id = ss.id
             LEFT JOIN (
                 SELECT sale_id,
                        MAX(changed_at) AS status_updated_at,
                        MIN(CASE WHEN status = 'packing_done' THEN changed_at END) AS packing_date
                 FROM staff_sale_status_history
                 GROUP BY sale_id
             ) ssh ON ssh.sale_id = ss.id
             WHERE ss.id = ?
             LIMIT 1`,
            [saleId]
        );
        return rows[0] || null;
    }

    static normalizeSaleLineItem(line = {}) {
        const qty = Number(line.qty) || 0;
        const rate = Number(line.rate) || 0;
        const taxable = qty * rate;
        const gst = taxable * 0.05;
        const computedTotal = taxable + gst;
        const lineTotal = Number(line.lineTotal ?? line.line_total);
        return {
            productErpId: String(line.productErpId || line.product_erp_id || '').trim(),
            productName: String(line.productName || line.product_name || line.productErpId || line.product_erp_id || '').trim(),
            productDivision: String(line.productDivision || line.product_division || '').trim(),
            variantName: String(line.variantName || line.variant_name || '').trim(),
            qty,
            rate,
            lineTotal: Number.isFinite(lineTotal) && lineTotal > 0 ? lineTotal : computedTotal,
            // MRP lot the line is sold from (see utils/stockLots.js).
            mrp: Number(line.mrp) > 0 ? Math.round(Number(line.mrp) * 100) / 100 : null,
            batchNumber: String(line.batchNumber || line.batch_number || '').trim().slice(0, 100) || null,
            expiryDate: /^\d{4}-\d{2}-\d{2}$/.test(String(line.expiryDate || line.expiry_date || '').slice(0, 10))
                ? String(line.expiryDate || line.expiry_date).slice(0, 10)
                : null,
        };
    }

    static async saveSaleItems(connection, saleId, lineItems = []) {
        await connection.execute('DELETE FROM staff_sale_items WHERE sale_id = ?', [saleId]);

        const normalized = (Array.isArray(lineItems) ? lineItems : [])
            .map((line) => StaffModel.normalizeSaleLineItem(line))
            .filter((line) => line.productErpId && line.productErpId !== '__existing_sale__' && line.qty > 0);

        for (let index = 0; index < normalized.length; index += 1) {
            const line = normalized[index];
            await connection.execute(
                `INSERT INTO staff_sale_items
                 (sale_id, product_erp_id, product_name, product_division, variant_name, qty, rate, line_total, sort_order,
                  mrp, batch_number, expiry_date)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    saleId,
                    line.productErpId,
                    line.productName,
                    line.productDivision || null,
                    line.variantName || null,
                    line.qty,
                    line.rate,
                    line.lineTotal,
                    index,
                    line.mrp,
                    line.batchNumber,
                    line.expiryDate,
                ]
            );
        }
    }

    static async getSaleItemsBySaleId(saleId) {
        const [rows] = await db.execute(
            `SELECT id, sale_id, product_erp_id, product_name, product_division, variant_name,
                    qty, rate, line_total, mrp, batch_number,
                    DATE_FORMAT(expiry_date, '%Y-%m-%d') AS expiry_date
             FROM staff_sale_items
             WHERE sale_id = ?
             ORDER BY sort_order ASC, id ASC`,
            [saleId]
        );
        return rows;
    }

    static async getTakenBillsForSale(saleId) {
        const [rows] = await db.execute(
            `SELECT tb.id, tb.payment_id, tb.collector_type,
                    DATE_FORMAT(tb.taken_date, '%Y-%m-%d') AS taken_date,
                    DATE_FORMAT(tb.returned_at, '%Y-%m-%d %H:%i:%s') AS returned_at,
                    sp.amount AS credit_amount, sp.payment_mode,
                    ts.name AS staff_name,
                    db.name AS delivery_boy_name
             FROM taken_bills tb
             INNER JOIN sale_payments sp ON sp.id = tb.payment_id
             LEFT JOIN staff ts ON tb.staff_id = ts.id
             LEFT JOIN delivery_boys db ON tb.delivery_boy_id = db.id
             WHERE sp.sale_id = ?
             ORDER BY tb.taken_date DESC, tb.id DESC`,
            [saleId]
        );
        return rows;
    }

    static async updateSale(saleId, invoiceNumber, price, itemCount, billType = null) {
        await db.execute(
            `UPDATE staff_sales
             SET invoice_number = ?, price = ?, item_count = ?, bill_type = COALESCE(?, bill_type),
                 packed_item_count = IF(packed_item_count IS NULL OR packed_item_count > ?, ?, packed_item_count),
                 balance_amount = IF(paid_amount = 0, ? + bounce_charges, balance_amount)
             WHERE id = ?`,
            [invoiceNumber, price, itemCount, billType, itemCount, itemCount, price, saleId]
        );
        return StaffModel.getSaleById(saleId);
    }

    static async deleteSale(saleId) {
        const [result] = await db.execute('DELETE FROM staff_sales WHERE id = ?', [saleId]);
        return result.affectedRows > 0;
    }

    static async updatePayment(saleId, paymentData) {
        const { paymentMode, paidAmount, balanceAmount, referenceNo, referenceDate, creditDays } = paymentData;
        
        await db.execute(
            `UPDATE staff_sales 
             SET payment_mode = ?, paid_amount = ?, balance_amount = ?, 
                 reference_no = ?, reference_date = ?, credit_days = ?
             WHERE id = ?`,
            [paymentMode, paidAmount, balanceAmount, referenceNo, referenceDate, creditDays, saleId]
        );
    }

    static async getSaleStatusById(saleId) {
        const [rows] = await db.execute(
            'SELECT packaging_status FROM staff_sales WHERE id = ?',
            [saleId]
        );
        return rows[0] ? rows[0].packaging_status : null;
    }

    static async getSaleItemsByCompany(connection, saleId, { remainingOnly = false } = {}) {
        const [saleRows] = await connection.execute(
            `SELECT COALESCE(c.name, '') AS company_name
             FROM staff_sales ss
             LEFT JOIN staff s ON s.id = ss.staff_id
             LEFT JOIN companies c ON c.id = s.company_id
             WHERE ss.id = ? LIMIT 1`,
            [saleId]
        );
        const [saleItems] = await connection.execute(
            `SELECT i.product_erp_id, i.product_name, i.product_division, i.variant_name, i.rate,
                    i.mrp, i.batch_number, DATE_FORMAT(i.expiry_date, '%Y-%m-%d') AS expiry_date,
                    ${remainingOnly ? `GREATEST(i.qty - COALESCE((
                        SELECT SUM(oc.product_qty) FROM order_cancellations oc
                        WHERE oc.sale_id = i.sale_id AND oc.sale_item_id = i.id
                    ), 0), 0)` : 'i.qty'} AS qty
             FROM staff_sale_items i WHERE i.sale_id = ? ORDER BY i.sort_order ASC, i.id ASC`,
            [saleId]
        );

        const itemsByCompany = new Map();
        for (const item of saleItems) {
            if (!(Number(item.qty) > 0)) continue;
            const companyName = String(item.product_division || saleRows[0]?.company_name || '').trim();
            if (!companyName) {
                throw new Error(`Company could not be determined for cancelled product ${item.product_erp_id}.`);
            }
            if (!itemsByCompany.has(companyName)) itemsByCompany.set(companyName, []);
            itemsByCompany.get(companyName).push(item);
        }
        return itemsByCompany;
    }

    static async restoreCancelledBillStock(connection, saleId) {
        const itemsByCompany = await this.getSaleItemsByCompany(connection, saleId, { remainingOnly: true });
        for (const [companyName, items] of itemsByCompany) {
            await PhysicalStockModel.restoreStockForCompany(connection, companyName, items, `Full Bill Cancellation #${saleId}`);
        }
    }

    // Reverses a mistaken full-bill cancellation. A bill that had been packed
    // goes to Pending Deliveries; one cancelled before packing goes back to
    // Packaging. Stock is only taken again if that cancellation put it back.
    // Records an invoice that was never billed because the outlet's overdue is too old. It is
    // cancelled from the start, so no stock is deducted and any requisition stays unused.
    static async saveOverdueCancelledSale(staffId, date, sale, { remark = '' } = {}) {
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            const stickerNumber = await StaffModel.getNextStickerNumber(connection);
            const [result] = await connection.execute(
                `INSERT INTO staff_sales
                 (staff_id, outlet_id, sale_date, item_count, packed_item_count, invoice_number, price, sticker_number,
                  payment_mode, paid_amount, balance_amount, packaging_status, cancellation_reason, bill_type, created_by_type, created_by_id)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'cash', 0, ?, 'cancelled', ?, ?, ?, ?)`,
                [
                    staffId, sale.outletId, date, sale.itemCount, sale.itemCount, sale.invoiceNumber, sale.price,
                    stickerNumber, sale.price, OVERDUE_CANCEL_REASON, sale.billType || null, ...actorParams(),
                ]
            );
            const saleId = result.insertId;
            await StaffModel.saveSaleItems(connection, saleId, sale.lineItems);
            await connection.execute(
                `INSERT INTO staff_sale_status_history (sale_id, status, changed_at, changed_by_type, changed_by_id, remarks)
                 VALUES (?, 'cancelled', NOW(), ?, ?, ?)`,
                [saleId, ...actorParams(), `Cancellation reason: ${OVERDUE_CANCEL_REASON}${remark ? ` | ${remark}` : ''}`]
            );
            await connection.commit();
            return { saleId, stickerNumber, invoiceNumber: sale.invoiceNumber };
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    static async undoSaleCancellation(saleId, reason) {
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            const [sales] = await connection.execute(
                'SELECT packaging_status, packed_by_id, cancellation_reason FROM staff_sales WHERE id = ? FOR UPDATE',
                [saleId]
            );
            const sale = sales[0];
            if (!sale) {
                await connection.rollback();
                return null;
            }
            if (sale.packaging_status !== 'cancelled') {
                await connection.rollback();
                return { conflict: true, currentStatus: sale.packaging_status };
            }

            const restoreLabel = `Full Bill Cancellation #${saleId}`;
            const undoLabel = `Cancellation Undo #${saleId}`;
            const [stockRows] = await connection.execute(
                `SELECT COALESCE(SUM(source_label = ?), 0) AS restored, COALESCE(SUM(source_label = ?), 0) AS undone
                 FROM physical_stock_item_history WHERE source_label IN (?, ?)`,
                [restoreLabel, undoLabel, restoreLabel, undoLabel]
            );
            // An invoice cancelled for overdue never took stock, so returning it takes it now. It uses
            // its own label so it doesn't cancel out a later "Full Bill Cancellation" restore.
            const neverDeducted = sale.cancellation_reason === OVERDUE_CANCEL_REASON;
            if (neverDeducted || Number(stockRows[0].restored) > Number(stockRows[0].undone)) {
                const itemsByCompany = await StaffModel.getSaleItemsByCompany(connection, saleId, { remainingOnly: !neverDeducted });
                for (const [companyName, items] of itemsByCompany.entries()) {
                    try {
                        await PhysicalStockModel.deductStockForCompany(
                            connection,
                            companyName,
                            items,
                            neverDeducted ? `Overdue Cancellation Return #${saleId}` : undoLabel
                        );
                    } catch (error) {
                        // Database errors carry a code; the rest are stock messages for the user.
                        if (!error.code) error.code = 'STOCK_UNAVAILABLE';
                        throw error;
                    }
                }
            }

            const [packedRows] = await connection.execute(
                `SELECT id FROM staff_sale_status_history WHERE sale_id = ? AND status = 'packing_done' LIMIT 1`,
                [saleId]
            );
            const status = sale.packed_by_id || packedRows.length ? 'packing_done' : 'not_packing';
            // The invoice's cancellation reason is cleared below, so keep it on the history row.
            if (sale.cancellation_reason) {
                await connection.execute(
                    `UPDATE staff_sale_status_history SET remarks = ?
                     WHERE sale_id = ? AND status = 'cancelled' AND remarks IS NULL
                     ORDER BY changed_at DESC, id DESC LIMIT 1`,
                    [`Cancellation reason: ${sale.cancellation_reason}`, saleId]
                );
            }
            await connection.execute(
                `UPDATE staff_sales
                 SET packaging_status = ?, cancellation_reason = NULL,
                     in_suspense = 0, suspense_at = NULL, suspense_reason = NULL,
                     delivery_boy_id = NULL, delivery_staff_id = NULL, vehicle_no = NULL, delivery_date = NULL
                 WHERE id = ?`,
                [status, saleId]
            );
            await PaymentModel.recalculateSaleTotals(connection, saleId);
            await connection.execute(
                `INSERT INTO staff_sale_status_history (sale_id, status, changed_at, changed_by_type, changed_by_id, remarks)
                 VALUES (?, ?, NOW(), ?, ?, ?)`,
                [saleId, status, ...actorParams(), `Returned after cancellation: ${reason}`]
            );
            await connection.commit();
            return { status };
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    static async updatePackagingStatus(
        saleId,
        status,
        deliveryBoyId,
        vehicleNo,
        deliveryDate = null,
        statusDate = null,
        packedItemCount = null,
        boxCount = null,
        packetCount = null,
        packedById = null,
        cancellationReason = null,
        deliveryStaffId = null
    ) {
        const connection = await db.getConnection();

        try {
            await connection.beginTransaction();
            const [currentRows] = await connection.execute(
                'SELECT packaging_status, item_count FROM staff_sales WHERE id = ? FOR UPDATE',
                [saleId]
            );
            const currentStatus = currentRows[0]?.packaging_status;

            if (status === 'cancelled') {
                if (currentStatus !== 'cancelled') {
                    await StaffModel.restoreCancelledBillStock(connection, saleId);

                    if (statusDate) {
                        await connection.execute(
                            `INSERT INTO staff_sale_status_history (sale_id, status, changed_at, changed_by_type, changed_by_id)
                             VALUES (?, 'cancelled', ?, ?, ?)`,
                            [saleId, `${statusDate} 00:00:00`, ...actorParams()]
                        );
                    } else {
                        await connection.execute(
                            `INSERT INTO staff_sale_status_history (sale_id, status, changed_at, changed_by_type, changed_by_id)
                             VALUES (?, 'cancelled', NOW(), ?, ?)`,
                            [saleId, ...actorParams()]
                        );
                    }
                }

                const resetPackedCount = currentRows[0]?.item_count ?? packedItemCount;
                await connection.execute(
                    `UPDATE staff_sales
                     SET packaging_status = 'cancelled',
                         balance_amount = 0,
                         in_suspense = 0,
                         suspense_at = NULL,
                         cancellation_reason = ?,
                         delivery_boy_id = NULL, delivery_staff_id = NULL,
                         vehicle_no = NULL,
                         delivery_date = NULL,
                         packed_item_count = ?,
                         box_count = NULL,
                         packet_count = NULL
                     WHERE id = ?`,
                    [cancellationReason, resetPackedCount, saleId]
                );
                await connection.commit();
                return;
            }

            if (status === 'out_for_delivery' || status === 'delivered' || status === 'returned') {
                await connection.execute(
                    `UPDATE staff_sales 
                     SET packaging_status = ?, delivery_boy_id = ?, vehicle_no = ?, delivery_date = ?, delivery_staff_id = ?,
                         in_suspense = 0, suspense_at = NULL
                     WHERE id = ?`,
                    [status, deliveryStaffId ? null : deliveryBoyId, vehicleNo, deliveryDate, deliveryStaffId, saleId]
                );
            } else {
                await connection.execute(
                    `UPDATE staff_sales 
                     SET packaging_status = ?, delivery_boy_id = NULL, delivery_staff_id = NULL, vehicle_no = NULL, delivery_date = NULL,
                         in_suspense = 0, suspense_at = NULL,
                         packed_item_count = COALESCE(?, packed_item_count),
                         box_count = COALESCE(?, box_count),
                         packet_count = COALESCE(?, packet_count),
                         packed_by_id = ?
                     WHERE id = ?`,
                    [
                        status,
                        packedItemCount,
                        boxCount,
                        packetCount,
                        status === 'packing_done' ? packedById : null,
                        saleId,
                    ]
                );
            }

            if (currentStatus !== status) {
                if (statusDate) {
                    await connection.execute(
                        `INSERT INTO staff_sale_status_history (sale_id, status, changed_at, changed_by_type, changed_by_id)
                         VALUES (?, ?, ?, ?, ?)`,
                        [saleId, status, `${statusDate} 00:00:00`, ...actorParams()]
                    );
                } else {
                    await connection.execute(
                        `INSERT INTO staff_sale_status_history (sale_id, status, changed_at, changed_by_type, changed_by_id)
                         VALUES (?, ?, NOW(), ?, ?)`,
                        [saleId, status, ...actorParams()]
                    );
                }
            }

            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    static async getCancelledDeliverySales() {
        const [rows] = await db.execute(
            `SELECT ss.id,
                    ss.staff_id, ss.outlet_id, ss.sale_date, ss.item_count, ss.packed_item_count, ss.box_count, ss.packet_count,
                    ss.price, ss.invoice_number, ss.sticker_number, ss.packaging_status, ss.cancellation_reason,
                    DATE_FORMAT(
                        COALESCE(cancel_hist.cancel_date, legacy_cancel.status_updated_at),
                        '%Y-%m-%d %H:%i:%s'
                    ) AS status_updated_at,
                    DATE_FORMAT(
                        COALESCE(cancel_hist.cancel_date, legacy_cancel.status_updated_at),
                        '%Y-%m-%d'
                    ) AS delivery_date,
                    sc.outlet_name, sc.outlet_erp_id, sc.location_name, s.name AS staff_name,
                    COALESCE(staff_company.company_names, c.name) AS company_name,
                    COALESCE(staff_company.company_ids, s.company_id) AS company_ids
             FROM staff_sales ss
             LEFT JOIN (
                 SELECT sale_id, MAX(changed_at) AS cancel_date
                 FROM staff_sale_status_history
                 WHERE status = 'cancelled'
                 GROUP BY sale_id
             ) cancel_hist ON cancel_hist.sale_id = ss.id
             LEFT JOIN (
                 SELECT sale_id, MAX(changed_at) AS status_updated_at
                 FROM staff_sale_status_history
                 GROUP BY sale_id
             ) legacy_cancel ON legacy_cancel.sale_id = ss.id
             LEFT JOIN staff_counters sc ON ss.outlet_id = sc.id
             LEFT JOIN staff s ON ss.staff_id = s.id
             LEFT JOIN companies c ON s.company_id = c.id
             LEFT JOIN (
                 SELECT sc.staff_id,
                        GROUP_CONCAT(c2.name ORDER BY c2.name SEPARATOR ', ') AS company_names,
                        GROUP_CONCAT(c2.id ORDER BY c2.name) AS company_ids
                 FROM staff_companies sc
                 INNER JOIN companies c2 ON c2.id = sc.company_id
                 GROUP BY sc.staff_id
             ) staff_company ON staff_company.staff_id = s.id
             WHERE ss.packaging_status = 'cancelled'
             ORDER BY COALESCE(cancel_hist.cancel_date, legacy_cancel.status_updated_at) DESC, ss.id DESC`
        );
        return rows;
    }

    static async getSaleStatusHistory(saleId) {
        const sale = await StaffModel.getSaleById(saleId);
        if (!sale) {
            return null;
        }

        const changedBy = actorNameSql('h', 'changed_by');
        const [history] = await db.execute(
            `SELECT h.id, h.status, DATE_FORMAT(h.changed_at, '%Y-%m-%d %H:%i:%s') AS changed_at, h.remarks,
                    ${changedBy.columns}
             FROM staff_sale_status_history h
             ${changedBy.joins}
             WHERE h.sale_id = ?
             ORDER BY h.changed_at ASC, h.id ASC`,
            [saleId]
        );

        return { sale, history };
    }

    static async getPendingCredits() {
        const [rows] = await db.execute(
            `SELECT sp.id, sp.sale_id, ss.sticker_number,
                    sp.amount AS credit_amount,
                    LEAST(
                        GREATEST(0, sp.amount - COALESCE(credit_paid.paid_amount, 0)),
                        GREATEST(0, ss.price + ss.bounce_charges - COALESCE(cancelled.total_amount, 0) - COALESCE(sale_paid.paid_amount, 0))
                    ) AS balance_amount,
                    sp.payment_date AS sale_date, sp.credit_days,
                    GREATEST(
                        0,
                        ss.price + ss.bounce_charges - COALESCE(cancelled.total_amount, 0) - COALESCE(sale_paid.paid_amount, 0)
                    ) AS sale_balance_amount,
                    COALESCE(cpr.latest_remarks, sp.remarks) AS remarks,
                    COALESCE(cpr.remarks_count, CASE WHEN sp.remarks IS NULL OR TRIM(sp.remarks) = '' THEN 0 ELSE 1 END) AS remarks_count,
                    DATE_FORMAT(cpr.latest_remark_date, '%Y-%m-%d') AS latest_remark_date,
                    COALESCE((SELECT SUM(cs.amount) FROM cheque_settlements cs
                              WHERE cs.sale_id = ss.id AND cs.status = 'pending'), 0) AS cheque_pending_amount,
                    ss.invoice_number, ss.credit_photo_url, sc.outlet_name, sc.outlet_erp_id, sc.location_name, sc.contact_number,
                    s.id AS staff_id, s.name AS staff_name, ss.outlet_id,
                    COALESCE(staff_company.company_names, c.name) AS company_name,
                    COALESCE(staff_company.company_ids, s.company_id) AS company_ids,
                    CASE WHEN tb.id IS NOT NULL THEN 1 ELSE 0 END AS is_taken,
                    tb.id AS taken_bill_id,
                    DATE_FORMAT(tb.taken_date, '%Y-%m-%d') AS taken_date,
                    tb.collector_type AS taken_collector_type,
                    COALESCE(ts.name, db.name) AS taker_name
             FROM sale_payments sp
             JOIN staff_sales ss ON sp.sale_id = ss.id
             LEFT JOIN staff_counters sc ON ss.outlet_id = sc.id
             LEFT JOIN staff s ON ss.staff_id = s.id
             LEFT JOIN companies c ON s.company_id = c.id
             LEFT JOIN (
                 SELECT parent_credit_payment_id,
                        SUM(amount) AS paid_amount
                 FROM sale_payments
                 WHERE parent_credit_payment_id IS NOT NULL
                   AND payment_mode IN ('cash', 'upi', 'cheque')
                 GROUP BY parent_credit_payment_id
             ) credit_paid ON credit_paid.parent_credit_payment_id = sp.id
             LEFT JOIN (
                 SELECT sale_id, SUM(amount) AS paid_amount
                 FROM sale_payments
                 WHERE payment_mode IN ('cash', 'upi', 'cheque')
                 GROUP BY sale_id
             ) sale_paid ON sale_paid.sale_id = ss.id
             LEFT JOIN (
                 SELECT sale_id, SUM(amount) AS total_amount
                 FROM order_cancellations
                 GROUP BY sale_id
             ) cancelled ON cancelled.sale_id = ss.id
             LEFT JOIN (
                 SELECT sc.staff_id,
                        GROUP_CONCAT(c2.name ORDER BY c2.name SEPARATOR ', ') AS company_names,
                        GROUP_CONCAT(c2.id ORDER BY c2.name) AS company_ids
                 FROM staff_companies sc
                 INNER JOIN companies c2 ON c2.id = sc.company_id
                 GROUP BY sc.staff_id
             ) staff_company ON staff_company.staff_id = s.id
             LEFT JOIN (
                 SELECT r.payment_id,
                        COUNT(*) AS remarks_count,
                        SUBSTRING_INDEX(
                            GROUP_CONCAT(r.remarks ORDER BY r.remark_date DESC, r.id DESC SEPARATOR '\n'),
                            '\n',
                            1
                        ) AS latest_remarks,
                        MAX(r.remark_date) AS latest_remark_date
                 FROM credit_payment_remarks r
                 GROUP BY r.payment_id
             ) cpr ON cpr.payment_id = sp.id
             LEFT JOIN taken_bills tb ON tb.payment_id = sp.id AND tb.returned_at IS NULL
             LEFT JOIN staff ts ON tb.staff_id = ts.id
             LEFT JOIN delivery_boys db ON tb.delivery_boy_id = db.id
             WHERE sp.payment_mode = 'credit'
               AND ss.packaging_status = 'delivered'
             HAVING balance_amount > 0
             ORDER BY sp.payment_date ASC`
        );
        // Handed-over outlets: "NEW EMPLOYEE (prev: SELLER)" and current_staff_id.
        return withCurrentEmployee(rows);
    }

    static async searchDeliveredStores(search = '') {
        const params = [];
        let where = `WHERE ss.packaging_status = 'delivered'`;

        if (String(search || '').trim()) {
            where += ` AND (sc.outlet_name LIKE ? OR sc.outlet_erp_id LIKE ?)`;
            const term = `%${String(search).trim()}%`;
            params.push(term, term);
        }

        const [rows] = await db.execute(
            `SELECT sc.outlet_name AS store_name,
                    sc.outlet_erp_id,
                    MAX(ss.delivery_date) AS latest_delivery_date,
                    COUNT(ss.id) AS delivered_count
             FROM staff_sales ss
             INNER JOIN staff_counters sc ON ss.outlet_id = sc.id
             ${where}
             GROUP BY sc.id, sc.outlet_name, sc.outlet_erp_id
             ORDER BY latest_delivery_date DESC, sc.outlet_name ASC
             LIMIT 50`,
            params
        );
        return rows;
    }

    static async addCreditRemark(paymentId, remarks, remarkDate) {
        const cleanRemarks = remarks?.trim() || null;
        if (!cleanRemarks) {
            return null;
        }

        const connection = await db.getConnection();

        try {
            await connection.beginTransaction();
            const [paymentRows] = await connection.execute(
                `SELECT id FROM sale_payments WHERE id = ? AND payment_mode = 'credit' FOR UPDATE`,
                [paymentId]
            );

            if (!paymentRows[0]) {
                await connection.rollback();
                return null;
            }

            const [insertResult] = await connection.execute(
                `INSERT INTO credit_payment_remarks (payment_id, remark_date, remarks)
                 VALUES (?, ?, ?)`,
                [paymentId, remarkDate, cleanRemarks]
            );

            await connection.execute(
                `UPDATE sale_payments SET remarks = ? WHERE id = ?`,
                [cleanRemarks, paymentId]
            );

            await connection.commit();
            return { id: insertResult.insertId, remark_date: remarkDate, remarks: cleanRemarks };
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    static async getCreditRemarks(paymentId) {
        const [paymentRows] = await db.execute(
            `SELECT id FROM sale_payments WHERE id = ? AND payment_mode = 'credit'`,
            [paymentId]
        );
        if (!paymentRows[0]) {
            return null;
        }

        const [rows] = await db.execute(
            `SELECT id, DATE_FORMAT(remark_date, '%Y-%m-%d') AS remark_date, remarks,
                    DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
             FROM credit_payment_remarks
             WHERE payment_id = ?
             ORDER BY remark_date DESC, id DESC`,
            [paymentId]
        );
        return rows;
    }

    static async recordTakenBills(paymentIds, { collectorType, staffId, deliveryBoyId, takenDate }) {
        const uniqueIds = [...new Set(paymentIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))];
        if (!uniqueIds.length) {
            throw new Error('NO_PAYMENT_IDS');
        }

        const placeholders = uniqueIds.map(() => '?').join(', ');
        const [alreadyTaken] = await db.execute(
            `SELECT payment_id FROM taken_bills
             WHERE payment_id IN (${placeholders}) AND returned_at IS NULL`,
            uniqueIds
        );
        if (alreadyTaken.length > 0) {
            const err = new Error('ALREADY_TAKEN');
            err.paymentIds = alreadyTaken.map((row) => row.payment_id);
            throw err;
        }

        const values = uniqueIds.map((id) => [
            id,
            collectorType === 'company_staff' ? staffId : null,
            takenDate,
            collectorType,
            collectorType === 'bawarchee_staff' ? deliveryBoyId : null,
            'system',
        ]);
        await db.query(
            'INSERT INTO taken_bills (payment_id, staff_id, taken_date, collector_type, delivery_boy_id, taken_source) VALUES ?',
            [values]
        );
        // The office assigned the bill directly, so a staff app request for it no longer applies.
        await db.query(
            `UPDATE taken_bill_requests r
             INNER JOIN sale_payments sp ON sp.sale_id = r.sale_id
             SET r.status = 'rejected', r.review_note = 'Bill was assigned directly from the Out Bill page', r.reviewed_at = NOW()
             WHERE r.request_type = 'take' AND r.status = 'pending' AND sp.id IN (?)`,
            [uniqueIds]
        );
    }

    static async returnTakenBills(takenBillIds) {
        const uniqueIds = [...new Set(takenBillIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))];
        if (!uniqueIds.length) {
            return 0;
        }

        const placeholders = uniqueIds.map(() => '?').join(', ');
        const [result] = await db.execute(
            `UPDATE taken_bills
             SET returned_at = NOW()
             WHERE id IN (${placeholders}) AND returned_at IS NULL`,
            uniqueIds
        );
        // The office returned the bill directly, so a pending staff app return request is finished.
        await db.query(
            `UPDATE taken_bill_requests r
             SET r.status = 'approved', r.review_note = 'Returned directly from the Out Bill page', r.reviewed_at = NOW()
             WHERE r.request_type = 'return' AND r.status = 'pending'
               AND r.sale_id IN (
                   SELECT sp.sale_id FROM taken_bills tb
                   INNER JOIN sale_payments sp ON sp.id = tb.payment_id
                   WHERE tb.id IN (?)
               )
               AND NOT EXISTS (
                   SELECT 1 FROM taken_bills active
                   INNER JOIN sale_payments active_sp ON active_sp.id = active.payment_id
                   WHERE active_sp.sale_id = r.sale_id AND active.staff_id = r.staff_id AND active.returned_at IS NULL
               )`,
            [uniqueIds]
        );
        return result.affectedRows;
    }

    static async getTakenBillsReport(startDate, endDate, staffId = null, { includeReturned = false } = {}) {
        let query = `
            SELECT tb.id, tb.payment_id, DATE_FORMAT(tb.taken_date, '%Y-%m-%d') AS taken_date,
                   ${includeReturned ? "DATE_FORMAT(tb.returned_at, '%Y-%m-%d %H:%i:%s') AS returned_at, tb.taken_source," : ''}
                   tb.collector_type,
                   sp.amount AS credit_amount,
                   GREATEST(0, sp.amount - COALESCE(credit_paid.paid_amount, 0)) AS balance_amount,
                   DATE_FORMAT(sp.payment_date, '%Y-%m-%d') AS sale_date, sp.credit_days,
                   ss.invoice_number, ss.credit_photo_url, ss.sticker_number,
                   sc.outlet_name, sc.outlet_erp_id, sc.location_name, sc.contact_number,
                   COALESCE(s.name, db.name) AS staff_name,
                   COALESCE(tb.staff_id, tb.delivery_boy_id) AS staff_id,
                   COALESCE(staff_company.company_names, sale_company.name) AS company_name,
                   COALESCE(staff_company.company_ids, sale_staff.company_id) AS company_ids
            FROM taken_bills tb
            JOIN sale_payments sp ON tb.payment_id = sp.id
            JOIN staff_sales ss ON sp.sale_id = ss.id
            LEFT JOIN staff_counters sc ON ss.outlet_id = sc.id
            LEFT JOIN staff s ON tb.staff_id = s.id
            LEFT JOIN delivery_boys db ON tb.delivery_boy_id = db.id
            LEFT JOIN staff sale_staff ON ss.staff_id = sale_staff.id
            LEFT JOIN companies sale_company ON sale_staff.company_id = sale_company.id
            LEFT JOIN (
                SELECT sc_map.staff_id,
                       GROUP_CONCAT(c2.id ORDER BY c2.name SEPARATOR ',') AS company_ids,
                       GROUP_CONCAT(c2.name ORDER BY c2.name SEPARATOR ', ') AS company_names
                FROM staff_companies sc_map
                INNER JOIN companies c2 ON c2.id = sc_map.company_id
                GROUP BY sc_map.staff_id
            ) staff_company ON staff_company.staff_id = sale_staff.id
            LEFT JOIN (
                SELECT parent_credit_payment_id,
                       SUM(amount) AS paid_amount
                FROM sale_payments
                WHERE parent_credit_payment_id IS NOT NULL
                  AND payment_mode IN ('cash', 'upi', 'cheque')
                GROUP BY parent_credit_payment_id
            ) credit_paid ON credit_paid.parent_credit_payment_id = sp.id
            WHERE tb.taken_date BETWEEN ? AND ?
              ${includeReturned ? '' : 'AND tb.returned_at IS NULL'}
        `;
        const params = [startDate, endDate];
        if (staffId) {
            query += " AND tb.staff_id = ?";
            params.push(staffId);
        }
        query += " ORDER BY tb.taken_date DESC, tb.id DESC";
        
        const [rows] = await db.execute(query, params);
        return rows;
    }

    static async getCountersByIds(counterIds = []) {
        const ids = [...new Set((counterIds || []).map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))];
        if (ids.length === 0) return [];

        const placeholders = ids.map(() => '?').join(', ');
        const [rows] = await db.execute(
            `SELECT id, outlet_erp_id, outlet_name, contact_number, location_name, day
             FROM staff_counters
             WHERE id IN (${placeholders})`,
            ids
        );
        return rows;
    }

    static async getCreditsOverdueByErp(erpIds = [], minOverdueDays = 3) {
        const normalizedErpIds = [
            ...new Set(
                (erpIds || [])
                    .map((erpId) => String(erpId || '').trim().toLowerCase())
                    .filter(Boolean)
            ),
        ];
        if (normalizedErpIds.length === 0) return [];

        const placeholders = normalizedErpIds.map(() => '?').join(', ');
        const minDays = Number(minOverdueDays);
        const overdueThreshold = Number.isFinite(minDays) && minDays > 0 ? minDays : 3;

        const [rows] = await db.execute(
            `SELECT sp.id AS credit_payment_id,
                    sp.sale_id,
                    sp.amount AS credit_amount,
                    GREATEST(0, sp.amount - COALESCE(credit_paid.paid_amount, 0)) AS balance_amount,
                    DATE_FORMAT(sp.payment_date, '%Y-%m-%d') AS issue_date,
                    sp.credit_days,
                    DATEDIFF(
                        CURDATE(),
                        DATE_ADD(sp.payment_date, INTERVAL COALESCE(sp.credit_days, 0) DAY)
                    ) AS overdue_days,
                    DATE_FORMAT(
                        DATE_ADD(sp.payment_date, INTERVAL COALESCE(sp.credit_days, 0) DAY),
                        '%Y-%m-%d'
                    ) AS due_date,
                    sc.id AS outlet_id,
                    sc.outlet_erp_id,
                    sc.outlet_name,
                    sc.location_name,
                    ss.invoice_number,
                    ss.sticker_number,
                    s.id AS credit_staff_id,
                    s.name AS credit_staff_name
             FROM sale_payments sp
             INNER JOIN staff_sales ss ON sp.sale_id = ss.id
             INNER JOIN staff_counters sc ON ss.outlet_id = sc.id
             LEFT JOIN staff s ON ss.staff_id = s.id
             LEFT JOIN (
                 SELECT parent_credit_payment_id,
                        SUM(amount) AS paid_amount
                 FROM sale_payments
                 WHERE parent_credit_payment_id IS NOT NULL
                   AND payment_mode IN ('cash', 'upi', 'cheque')
                 GROUP BY parent_credit_payment_id
             ) credit_paid ON credit_paid.parent_credit_payment_id = sp.id
             WHERE sp.payment_mode = 'credit'
               AND ss.balance_amount > 0
               AND LOWER(TRIM(sc.outlet_erp_id)) IN (${placeholders})
               AND DATEDIFF(
                    CURDATE(),
                    DATE_ADD(sp.payment_date, INTERVAL COALESCE(sp.credit_days, 0) DAY)
               ) > ?
             HAVING balance_amount > 0
             ORDER BY overdue_days DESC, sp.payment_date ASC`,
            [...normalizedErpIds, overdueThreshold]
        );
        return rows;
    }

    static async createOverdueSalePermission(permissionData) {
        const {
            staffId,
            saleDate,
            outletId,
            outletErpId,
            outletName,
            maxOverdueDays,
            overdueCreditIds,
            overdueDetails,
            permissionNote,
            permittedByAdminId,
            permittedByName,
        } = permissionData;

        const [result] = await db.execute(
            `INSERT INTO overdue_sale_permissions (
                staff_id, sale_date, outlet_id, outlet_erp_id, outlet_name,
                max_overdue_days, overdue_credit_ids, overdue_details,
                permission_note, permitted_by_admin_id, permitted_by_name
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                staffId,
                saleDate,
                outletId,
                outletErpId,
                outletName || null,
                maxOverdueDays || 0,
                overdueCreditIds ? JSON.stringify(overdueCreditIds) : null,
                overdueDetails ? JSON.stringify(overdueDetails) : null,
                permissionNote || null,
                permittedByAdminId || null,
                permittedByName || null,
            ]
        );
        return result.insertId;
    }
}

export default StaffModel;
