import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { NEW_PERMISSION_COLUMNS } from './utils/permissionKeys.js';
import { assignMissingItemCodes } from './utils/itemCode.js';
import { migrateStaffSalesUniqueIndex } from './migrations/migrateStaffSalesUniqueIndex.js';
import { migrateDeliveryOutletLocation } from './migrations/migrateDeliveryOutletLocation.js';
import { migrateAreas } from './migrations/migrateAreas.js';
import { migrateRoutes } from './migrations/migrateRoutes.js';

dotenv.config();

async function tryQuery(connection, sql, label) {
    try {
        await connection.query(sql);
        if (label) {
            console.log(label);
        }
    } catch (err) {
        if (
            err.code === 'ER_DUP_FIELDNAME' ||
            err.code === 'ER_CANT_CREATE_TABLE' ||
            err.code === 'ER_DUP_KEYNAME' ||
            err.code === 'ER_CANT_DROP_FIELD_OR_KEY'
        ) {
            return;
        }
        console.warn(`Schema step skipped (${label || 'query'}):`, err.message);
    }
}

export async function ensureSchema() {
    const connection = await mysql.createConnection({
        host: process.env.DB_HOST,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME,
    });

    try {
        // Site-wide settings, e.g. maintenance_status ('1' = working, '0' = under maintenance).
        await connection.query(`
            CREATE TABLE IF NOT EXISTS app_settings (
                setting_key VARCHAR(64) PRIMARY KEY,
                setting_value VARCHAR(1000) NULL,
                updated_by VARCHAR(255) NULL,
                updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
        `);
        await connection.query(`
            CREATE TABLE IF NOT EXISTS sticker_sequence (
                id INT PRIMARY KEY,
                seq_value INT NOT NULL DEFAULT 0
            );
        `);
        await connection.query(`
            INSERT IGNORE INTO sticker_sequence (id, seq_value) VALUES (1, 0)
        `);

        await tryQuery(connection, `ALTER TABLE staff_sales ADD COLUMN credit_photo_url VARCHAR(1024) NULL`, 'Credit invoice photo');
        // Who uploaded the credit bill photo (web, delivery app or staff app) and when.
        await tryQuery(connection, `ALTER TABLE staff_sales ADD COLUMN credit_photo_by_type VARCHAR(20) NULL`, 'credit photo uploaded by (type)');
        await tryQuery(connection, `ALTER TABLE staff_sales ADD COLUMN credit_photo_by_id INT NULL`, 'credit photo uploaded by (id)');
        await tryQuery(connection, `ALTER TABLE staff_sales ADD COLUMN credit_photo_at DATETIME NULL`, 'credit photo uploaded at');

        await tryQuery(connection, `ALTER TABLE staff_sales ADD COLUMN delivery_staff_id INT NULL`, 'Company staff delivery assignee');
        // Cash or Credit, chosen when the bill is made (utils/billType.js).
        await tryQuery(connection, `ALTER TABLE staff_sales ADD COLUMN bill_type VARCHAR(10) NULL`, 'bill_type on staff_sales');
        // Who entered the sale (Add Sales page or invoicing an approved requisition).
        await tryQuery(connection, `ALTER TABLE staff_sales ADD COLUMN created_by_type VARCHAR(20) NULL`, 'sale created by (type)');
        await tryQuery(connection, `ALTER TABLE staff_sales ADD COLUMN created_by_id INT NULL`, 'sale created by (id)');

        // Session version for admins: bumped by "Logout from all devices"
        await tryQuery(
            connection,
            `ALTER TABLE admins ADD COLUMN token_version INT NOT NULL DEFAULT 0`,
            'token_version on admins'
        );

        await connection.query(`
            CREATE TABLE IF NOT EXISTS companies (
                id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(255) NOT NULL UNIQUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS document_assignments (
                id INT AUTO_INCREMENT PRIMARY KEY,
                work_date DATE NOT NULL,
                assignment_type VARCHAR(30) NOT NULL,
                company_id INT NOT NULL,
                area VARCHAR(255) NOT NULL,
                document_url VARCHAR(1024) NULL,
                document_name VARCHAR(255) NULL,
                assignee_type ENUM('staff','delivery_boy') NOT NULL,
                assignee_id INT NOT NULL,
                status ENUM('assigned','done','cancelled') NOT NULL DEFAULT 'assigned',
                created_by INT NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                completed_at DATETIME NULL,
                INDEX idx_document_assignments_assignee (assignee_type, assignee_id, status),
                INDEX idx_document_assignments_date (work_date)
            )
        `);

        await tryQuery(connection, `ALTER TABLE document_assignments MODIFY COLUMN document_url VARCHAR(1024) NULL`, 'Optional document assignment file URL');
        await tryQuery(connection, `ALTER TABLE document_assignments MODIFY COLUMN document_name VARCHAR(255) NULL`, 'Optional document assignment file name');

        await tryQuery(
            connection,
            `ALTER TABLE document_assignments ADD COLUMN marketing_staff_id INT NULL AFTER company_id`,
            'marketing person on document assignments'
        );

        await tryQuery(
            connection,
            `ALTER TABLE document_assignments ADD COLUMN remarks TEXT NULL`,
            'remarks on document assignments'
        );

        // Report > Invoice Report: invoice numbers read from the assignment's invoice PDF (read once).
        await tryQuery(connection, `ALTER TABLE document_assignments ADD COLUMN invoice_numbers JSON NULL`, 'invoice_numbers on document assignments');
        await tryQuery(connection, `ALTER TABLE document_assignments ADD COLUMN invoice_numbers_error VARCHAR(255) NULL`, 'invoice_numbers_error on document assignments');
        await tryQuery(connection, `ALTER TABLE document_assignments ADD COLUMN invoice_numbers_read_at DATETIME NULL`, 'invoice_numbers_read_at on document assignments');
        // Auto Add Sales: each invoice's outlet / date / amount / no. of items read from the PDF,
        // and what happened when its Add Sales entry was created (created / why not).
        await tryQuery(connection, `ALTER TABLE document_assignments ADD COLUMN invoice_details JSON NULL`, 'invoice_details on document assignments');
        await tryQuery(connection, `ALTER TABLE document_assignments ADD COLUMN auto_sales JSON NULL`, 'auto_sales on document assignments');
        // Cash / Credit chosen for each invoice on Upload Invoice: { IN5784885: 'cash' }.
        await tryQuery(connection, `ALTER TABLE document_assignments ADD COLUMN bill_types JSON NULL`, 'bill_types on document assignments');
        try {
            await connection.query('ALTER TABLE document_assignments ADD COLUMN allow_past_sale_date TINYINT(1) NOT NULL DEFAULT 0');
        } catch (error) {
            if (error.code !== 'ER_DUP_FIELDNAME') throw error;
        }
        try {
            await connection.query('ALTER TABLE document_assignments ADD COLUMN sil_requisition_number VARCHAR(50) NULL');
        } catch (error) {
            if (error.code !== 'ER_DUP_FIELDNAME') throw error;
        }
        try {
            await connection.query('ALTER TABLE document_assignments ADD UNIQUE KEY uq_document_assignments_sil_req (sil_requisition_number)');
        } catch (error) {
            if (error.code !== 'ER_DUP_KEYNAME') throw error;
        }

        await tryQuery(
            connection,
            `ALTER TABLE companies ADD COLUMN type ENUM('distributor', 'cnf') NULL`,
            'type on companies'
        );

        await tryQuery(
            connection,
            `ALTER TABLE companies ADD COLUMN about TEXT NULL`,
            'about on companies'
        );

        // Whether sale bills are made for the company (Add Sales). Existing companies: yes.
        await tryQuery(
            connection,
            `ALTER TABLE companies ADD COLUMN creates_sale_bill TINYINT(1) NOT NULL DEFAULT 1`,
            'creates_sale_bill on companies'
        );

        await connection.query(`
            CREATE TABLE IF NOT EXISTS company_emails (
                id INT AUTO_INCREMENT PRIMARY KEY,
                company_id INT NOT NULL,
                email VARCHAR(255) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY uq_company_email (company_id, email),
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            );
        `);

        // Daily "Today's Bit" mail send log (prevents duplicate mails)
        await connection.query(`
            CREATE TABLE IF NOT EXISTS bit_mail_log (
                id INT AUTO_INCREMENT PRIMARY KEY,
                mail_date DATE NOT NULL,
                staff_id INT NOT NULL,
                bit_name VARCHAR(255) NOT NULL,
                to_email VARCHAR(255) NULL,
                cc_emails TEXT NULL,
                status ENUM('sent', 'failed', 'skipped') NOT NULL,
                message TEXT NULL,
                credits_count INT NOT NULL DEFAULT 0,
                total_balance DECIMAL(14, 2) NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_bit_mail (mail_date, staff_id, bit_name)
            );
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS company_sequence (
                id INT PRIMARY KEY,
                seq_value INT NOT NULL DEFAULT 0
            );
        `);
        await connection.query(`
            INSERT IGNORE INTO company_sequence (id, seq_value) VALUES (1, 0)
        `);

        await tryQuery(
            connection,
            `ALTER TABLE companies ADD COLUMN code VARCHAR(20) NULL UNIQUE`,
            'code on companies'
        );

        const [companiesMissingCode] = await connection.query(`
            SELECT id FROM companies WHERE code IS NULL OR code = '' ORDER BY id
        `);
        for (const row of companiesMissingCode) {
            await connection.query(`
                INSERT IGNORE INTO company_sequence (id, seq_value) VALUES (1, 0)
            `);
            await connection.query(`
                UPDATE company_sequence SET seq_value = seq_value + 1 WHERE id = 1
            `);
            const [seqRows] = await connection.query(`
                SELECT seq_value FROM company_sequence WHERE id = 1
            `);
            const seqValue = seqRows[0]?.seq_value || 1;
            const generatedCode = `BFPCO${String(seqValue).padStart(3, '0')}`;
            await connection.query(
                `UPDATE companies SET code = ? WHERE id = ?`,
                [generatedCode, row.id]
            );
        }

        await connection.query(`
            CREATE TABLE IF NOT EXISTS staff_companies (
                staff_id INT NOT NULL,
                company_id INT NOT NULL,
                PRIMARY KEY (staff_id, company_id),
                FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            );
        `);

        await connection.query(`
            INSERT IGNORE INTO staff_companies (staff_id, company_id)
            SELECT id, company_id FROM staff WHERE company_id IS NOT NULL
        `);

        await tryQuery(
            connection,
            `ALTER TABLE staff ADD COLUMN staff_type ENUM('distributor', 'cnf') NOT NULL DEFAULT 'distributor'`,
            'staff_type on staff'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff ADD COLUMN dob DATE NULL`,
            'dob on staff'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff ADD COLUMN whatsapp_number VARCHAR(20) NULL`,
            'whatsapp_number on staff'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff ADD COLUMN email VARCHAR(255) NULL`,
            'email on staff'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff ADD COLUMN aadhar_no VARCHAR(20) NULL`,
            'aadhar_no on staff'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff ADD COLUMN aadhar_document_url TEXT NULL`,
            'aadhar_document_url on staff'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff ADD COLUMN pcc_certificate_url TEXT NULL`,
            'pcc_certificate_url on staff'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff ADD COLUMN staff_category ENUM('company_staff', 'bawarchee_staff') NOT NULL DEFAULT 'company_staff'`,
            'staff_category on staff'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff MODIFY staff_category ENUM('company_staff', 'bawarchee_staff', 'operator') NOT NULL DEFAULT 'company_staff'`,
            'operator option on staff_category'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1`,
            'is_active on staff'
        );

        await tryQuery(
            connection,
            `ALTER TABLE staff_locations MODIFY COLUMN day ENUM('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'CNF') NOT NULL`,
            'CNF route day on staff_locations'
        );

        await tryQuery(
            connection,
            `ALTER TABLE staff_counters MODIFY COLUMN day ENUM('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'CNF') NOT NULL`,
            'CNF route day on staff_counters'
        );

        await tryQuery(
            connection,
            `ALTER TABLE staff_counters ADD COLUMN google_location TEXT NULL`,
            'google_location on staff_counters'
        );
        await migrateDeliveryOutletLocation(connection);
        await migrateAreas(connection);
        await migrateRoutes(connection);
        await tryQuery(
            connection,
            `ALTER TABLE staff_counters ADD COLUMN whatsapp_number VARCHAR(20) NULL`,
            'whatsapp_number on staff_counters'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff_counters ADD COLUMN location_name VARCHAR(255) NULL`,
            'location_name on staff_counters'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff_counters ADD COLUMN address TEXT NULL`,
            'address on staff_counters'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff_counters ADD COLUMN has_gst TINYINT(1) NOT NULL DEFAULT 0`,
            'has_gst on staff_counters'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff_counters ADD COLUMN gst_number VARCHAR(50) NULL`,
            'gst_number on staff_counters'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff_counters ADD COLUMN serial_no INT NULL`,
            'serial_no on staff_counters'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff_counters ADD COLUMN priority_number INT NULL`,
            'priority_number on staff_counters'
        );
        // Outlet coordinates read from its Google location link, for delivery route planning.
        // coords_source is the link they were read from, so a changed link is read again.
        await tryQuery(
            connection,
            `ALTER TABLE staff_counters ADD COLUMN latitude DECIMAL(10,7) NULL`,
            'latitude on staff_counters'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff_counters ADD COLUMN longitude DECIMAL(10,7) NULL`,
            'longitude on staff_counters'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff_counters ADD COLUMN coords_source TEXT NULL`,
            'coords_source on staff_counters'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff_counters ADD COLUMN operating_hours JSON NULL`,
            'operating_hours on staff_counters'
        );
        await tryQuery(
            connection,
            `UPDATE staff_counters sc
             INNER JOIN (
                 SELECT id,
                        ROW_NUMBER() OVER (
                            PARTITION BY staff_id, day, COALESCE(location_name, '')
                            ORDER BY id
                        ) AS next_serial
                 FROM staff_counters
             ) ranked ON ranked.id = sc.id
             SET sc.serial_no = ranked.next_serial
             WHERE sc.serial_no IS NULL`,
            'backfill serial_no on staff_counters'
        );
        await tryQuery(
            connection,
            `UPDATE staff_counters sc
             INNER JOIN (
                 SELECT staff_id, day, MIN(location_name) AS location_name
                 FROM staff_locations
                 GROUP BY staff_id, day
                 HAVING COUNT(*) = 1
             ) sl ON sl.staff_id = sc.staff_id AND sl.day = sc.day
             SET sc.location_name = sl.location_name
             WHERE sc.location_name IS NULL OR TRIM(sc.location_name) = ''`,
            'backfill location_name on staff_counters'
        );

        await tryQuery(
            connection,
            `
            ALTER TABLE delivery_boys ADD COLUMN company_id INT NULL,
            ADD CONSTRAINT fk_delivery_boys_company
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE SET NULL
        `,
            'company_id on delivery_boys'
        );

        await tryQuery(
            connection,
            `ALTER TABLE delivery_boys ADD COLUMN delivery_login_id VARCHAR(20) NULL UNIQUE`,
            'delivery_login_id on delivery_boys'
        );

        await tryQuery(
            connection,
            `ALTER TABLE delivery_boys ADD COLUMN delivery_passcode VARCHAR(20) NULL`,
            'legacy delivery_passcode on delivery_boys'
        );
        await tryQuery(
            connection,
            `ALTER TABLE delivery_boys MODIFY COLUMN delivery_passcode TEXT NULL`,
            'encrypted delivery_passcode storage'
        );

        await tryQuery(
            connection,
            `ALTER TABLE delivery_boys ADD COLUMN delivery_passcode_hash VARCHAR(255) NULL`,
            'delivery_passcode_hash on delivery_boys'
        );
        await tryQuery(
            connection,
            `ALTER TABLE delivery_boys ADD COLUMN role ENUM('delivery_boy', 'packaging_staff') NOT NULL DEFAULT 'delivery_boy'`,
            'role on delivery_boys'
        );
        await tryQuery(
            connection,
            `ALTER TABLE delivery_boys ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1`,
            'is_active on delivery_boys'
        );
        await tryQuery(
            connection,
            `ALTER TABLE delivery_boys ADD COLUMN aadhar_no VARCHAR(20) NULL`,
            'aadhar_no on delivery_boys'
        );

        await connection.query(`
            CREATE TABLE IF NOT EXISTS delivery_user_permissions (
                delivery_boy_id INT PRIMARY KEY,
                can_dashboard TINYINT(1) NOT NULL DEFAULT 0,
                can_dms TINYINT(1) NOT NULL DEFAULT 0,
                can_add_seller TINYINT(1) NOT NULL DEFAULT 0,
                can_add_item TINYINT(1) NOT NULL DEFAULT 0,
                can_item_list TINYINT(1) NOT NULL DEFAULT 0,
                can_update_payment TINYINT(1) NOT NULL DEFAULT 0,
                can_bank_deposit TINYINT(1) NOT NULL DEFAULT 0,
                can_credits TINYINT(1) NOT NULL DEFAULT 0,
                can_create_staff TINYINT(1) NOT NULL DEFAULT 0,
                can_add_outlet TINYINT(1) NOT NULL DEFAULT 0,
                can_location_assignments TINYINT(1) NOT NULL DEFAULT 0,
                can_invoice_lookup TINYINT(1) NOT NULL DEFAULT 0,
                can_add_sales TINYINT(1) NOT NULL DEFAULT 0,
                can_packaging TINYINT(1) NOT NULL DEFAULT 0,
                can_delivery TINYINT(1) NOT NULL DEFAULT 0,
                can_delivered TINYINT(1) NOT NULL DEFAULT 0,
                can_out_bill TINYINT(1) NOT NULL DEFAULT 0,
                can_requisition_approval TINYINT(1) NOT NULL DEFAULT 0,
                can_chalan_add_sales TINYINT(1) NOT NULL DEFAULT 0,
                can_chalan_packaging TINYINT(1) NOT NULL DEFAULT 0,
                can_chalan_delivery TINYINT(1) NOT NULL DEFAULT 0,
                can_chalan_delivered TINYINT(1) NOT NULL DEFAULT 0,
                can_chalan_return TINYINT(1) NOT NULL DEFAULT 0,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                FOREIGN KEY (delivery_boy_id) REFERENCES delivery_boys(id) ON DELETE CASCADE
            );
        `);
        for (const permissionColumn of [
            'can_update_payment',
            'can_bank_deposit',
            'can_add_outlet',
            'can_create_staff',
            'can_location_assignments',
            'can_invoice_lookup',
            'can_add_sales',
            'can_packaging',
            'can_delivery',
            'can_delivered',
            'can_out_bill',
            'can_requisition_approval',
            'can_chalan_add_sales',
            'can_chalan_packaging',
            'can_chalan_delivery',
            'can_chalan_delivered',
            'can_chalan_return',
        ]) {
            await tryQuery(
                connection,
                `ALTER TABLE delivery_user_permissions ADD COLUMN ${permissionColumn} TINYINT(1) NOT NULL DEFAULT 0`,
                `${permissionColumn} on delivery_user_permissions`
            );
        }
        // Daily requisition target per company (Rs., before GST). A staff member's day
        // below the target needs the Below Target approval. Seeded once for SIL at Rs. 11,250.
        {
            const [targetColumn] = await connection.query(
                `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'companies' AND COLUMN_NAME = 'daily_requisition_target'`
            );
            if (!targetColumn.length) {
                await connection.query('ALTER TABLE companies ADD COLUMN daily_requisition_target DECIMAL(12, 2) NULL');
                await connection.query(
                    "UPDATE companies SET daily_requisition_target = 11250 WHERE UPPER(TRIM(name)) = 'SIL'"
                );
                console.log('daily_requisition_target on companies (SIL = 11250)');
            }
        }

        // Overdue on own reason: a per-user range of overdue days (Permissions page). When the
        // columns are first added, users keep what the old two options gave them.
        {
            const [rangeColumn] = await connection.query(
                `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'delivery_user_permissions' AND COLUMN_NAME = 'overdue_from_days'`
            );
            if (!rangeColumn.length) {
                await connection.query('ALTER TABLE delivery_user_permissions ADD COLUMN overdue_from_days INT NULL, ADD COLUMN overdue_to_days INT NULL');
                const [legacy] = await connection.query(
                    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
                     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'delivery_user_permissions' AND COLUMN_NAME = 'can_overdue_own_permission'`
                );
                if (legacy.length) {
                    await connection.query(
                        `UPDATE delivery_user_permissions
                         SET overdue_from_days = CASE WHEN can_overdue_7_days = 1 THEN 1 ELSE 14 END,
                             overdue_to_days = CASE WHEN can_overdue_own_permission = 1 THEN NULL ELSE 13 END
                         WHERE can_add_sales = 1 AND (can_overdue_7_days = 1 OR can_overdue_own_permission = 1)`
                    );
                }
                console.log('overdue_from_days / overdue_to_days on delivery_user_permissions');
            }
        }

        // Overdue approver tier (Permissions page): outlets overdue inside approver_from-to days whose
        // invoice is below approver_max_amount go to the chosen approver (approver_delivery_boy_id)
        // instead of Admin. Everything else still goes to Admin.
        await tryQuery(connection, 'ALTER TABLE delivery_user_permissions ADD COLUMN approver_from_days INT NULL', 'approver_from_days on delivery_user_permissions');
        await tryQuery(connection, 'ALTER TABLE delivery_user_permissions ADD COLUMN approver_to_days INT NULL', 'approver_to_days on delivery_user_permissions');
        await tryQuery(connection, 'ALTER TABLE delivery_user_permissions ADD COLUMN approver_max_amount DECIMAL(12, 2) NULL', 'approver_max_amount on delivery_user_permissions');
        await tryQuery(connection, 'ALTER TABLE delivery_user_permissions ADD COLUMN approver_delivery_boy_id INT NULL', 'approver_delivery_boy_id on delivery_user_permissions');

        // DMS pages, D.B. Collection and Delivery Report got their own permissions.
        for (const [key, copyFrom] of NEW_PERMISSION_COLUMNS) {
            const [existing] = await connection.query(
                `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'delivery_user_permissions' AND COLUMN_NAME = ?`,
                [`can_${key}`]
            );
            if (existing.length) continue;
            await connection.query(
                `ALTER TABLE delivery_user_permissions ADD COLUMN can_${key} TINYINT(1) NOT NULL DEFAULT 0`
            );
            if (copyFrom) {
                await connection.query(`UPDATE delivery_user_permissions SET can_${key} = can_${copyFrom}`);
            }
            console.log(`can_${key} on delivery_user_permissions`);
            // SUNANDA BISWAS reviews "less material" delivery reports. Seeded once, when the column is added.
            if (key === 'material_report_review') {
                await connection.query(
                    `INSERT INTO delivery_user_permissions (delivery_boy_id, can_material_report_review)
                     SELECT d.id, 1 FROM delivery_boys d
                     WHERE UPPER(TRIM(d.name)) = 'SUNANDA BISWAS' AND d.is_active = 1
                     ON DUPLICATE KEY UPDATE can_material_report_review = 1`
                );
            }
            // Tanushree reviews overdue requests up to Rs. 1,000. Seeded once, when the column is added.
            if (key === 'overdue_approval') {
                await connection.query(
                    `UPDATE delivery_user_permissions p
                     INNER JOIN delivery_boys d ON d.id = p.delivery_boy_id
                     SET p.can_overdue_approval = 1
                     WHERE UPPER(TRIM(d.name)) = 'TANUSHREE' AND d.is_active = 1`
                );
            }
        }

        await connection.query(`
            CREATE TABLE IF NOT EXISTS staff_activity_logs (
                id BIGINT AUTO_INCREMENT PRIMARY KEY,
                actor_id INT NULL,
                actor_role VARCHAR(32) NOT NULL,
                action VARCHAR(32) NOT NULL,
                entity_type VARCHAR(50) NOT NULL,
                entity_id VARCHAR(100) NULL,
                details JSON NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_staff_activity_created (created_at),
                INDEX idx_staff_activity_actor (actor_role, actor_id)
            );
        `);

        await connection.query(`
            UPDATE delivery_boys
            SET delivery_login_id = CONCAT('BFPDBTMP', id)
            WHERE delivery_login_id IS NULL
               OR delivery_login_id = ''
               OR delivery_login_id <> CONCAT('BFPDB', LPAD(id, 3, '0'))
        `);

        await connection.query(`
            UPDATE delivery_boys
            SET delivery_login_id = CONCAT('BFPDB', LPAD(id, 3, '0'))
            WHERE delivery_login_id LIKE 'BFPDBTMP%'
        `);

        const [legacyPasscodeRows] = await connection.query(`
            SELECT id, delivery_passcode
            FROM delivery_boys
            WHERE delivery_passcode_hash IS NULL
              AND delivery_passcode IS NOT NULL
              AND delivery_passcode <> ''
        `);

        for (const row of legacyPasscodeRows) {
            const passcodeHash = await bcrypt.hash(String(row.delivery_passcode), 10);
            await connection.query(
                `UPDATE delivery_boys SET delivery_passcode_hash = ? WHERE id = ?`,
                [passcodeHash, row.id]
            );
        }

        await connection.query(`
            CREATE TABLE IF NOT EXISTS delivery_boy_companies (
                delivery_boy_id INT NOT NULL,
                company_id INT NOT NULL,
                PRIMARY KEY (delivery_boy_id, company_id),
                FOREIGN KEY (delivery_boy_id) REFERENCES delivery_boys(id) ON DELETE CASCADE,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            );
        `);

        await connection.query(`
            INSERT IGNORE INTO delivery_boy_companies (delivery_boy_id, company_id)
            SELECT id, company_id FROM delivery_boys WHERE company_id IS NOT NULL
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS sale_payments (
                id INT AUTO_INCREMENT PRIMARY KEY,
                sale_id INT NOT NULL,
                payment_date DATE NOT NULL,
                payment_mode ENUM('cash', 'upi', 'credit', 'cheque') NOT NULL,
                amount DECIMAL(10, 2) NOT NULL,
                collector_staff_id INT NULL,
                parent_credit_payment_id INT NULL,
                reference_no VARCHAR(100) NULL,
                reference_date DATE NULL,
                credit_days INT NULL,
                remarks TEXT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (sale_id) REFERENCES staff_sales(id) ON DELETE CASCADE
            );
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS delivery_boy_collections (
                id INT AUTO_INCREMENT PRIMARY KEY,
                sale_id INT NOT NULL,
                delivery_boy_id INT NOT NULL,
                payment_mode ENUM('cash', 'upi', 'credit', 'cheque') NOT NULL,
                amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                cash_details JSON NULL,
                reference_no VARCHAR(100) NULL,
                reference_date DATE NULL,
                credit_days INT NULL,
                remarks TEXT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_delivery_boy_collections_sale_delivery (sale_id, delivery_boy_id),
                INDEX idx_delivery_boy_collections_delivery_boy_id (delivery_boy_id),
                FOREIGN KEY (sale_id) REFERENCES staff_sales(id) ON DELETE CASCADE,
                FOREIGN KEY (delivery_boy_id) REFERENCES delivery_boys(id) ON DELETE CASCADE
            );
        `);
        await tryQuery(connection, 'ALTER TABLE sale_payments ADD COLUMN cash_details JSON NULL', 'cash details on sale payments');

        await tryQuery(connection, `ALTER TABLE delivery_boy_collections ADD COLUMN sale_payment_id INT NULL`, 'sale_payment_id on delivery collections');
        await tryQuery(connection, `ALTER TABLE delivery_boy_collections ADD COLUMN settled_at DATETIME NULL`, 'settled_at on delivery collections');
        await tryQuery(connection, `ALTER TABLE delivery_boy_collections ADD COLUMN collection_source VARCHAR(20) NULL`, 'collection source on delivery collections');
        // Set when the collector final-submits a payment from the app; it can no longer be edited after that.
        await tryQuery(connection, `ALTER TABLE delivery_boy_collections ADD COLUMN final_submitted_at DATETIME NULL`, 'final submit time on delivery collections');
        await tryQuery(connection, `ALTER TABLE delivery_boy_collections DROP INDEX uq_delivery_boy_collections_sale_delivery`, 'allow delivery collection history');
        await tryQuery(connection, `ALTER TABLE delivery_boy_collections ADD INDEX idx_delivery_boy_collections_sale_delivery (sale_id, delivery_boy_id)`, 'delivery collection sale lookup');
        // Company staff collect Out Bill payments through the same D.B. Collection settlement queue.
        await tryQuery(connection, `ALTER TABLE delivery_boy_collections MODIFY delivery_boy_id INT NULL`, 'nullable delivery_boy_id on delivery collections');
        await tryQuery(connection, `ALTER TABLE delivery_boy_collections ADD COLUMN staff_id INT NULL`, 'staff_id on delivery collections');
        await tryQuery(
            connection,
            `ALTER TABLE delivery_boy_collections ADD COLUMN collector_type VARCHAR(20) NOT NULL DEFAULT 'delivery_boy'`,
            'collector_type on delivery collections'
        );
        await tryQuery(connection, `ALTER TABLE delivery_boy_collections ADD INDEX idx_delivery_boy_collections_staff (staff_id)`, 'staff lookup on delivery collections');
        const [staffCollectionFk] = await connection.query(
            `SELECT 1 FROM information_schema.TABLE_CONSTRAINTS
             WHERE CONSTRAINT_SCHEMA = DATABASE()
               AND TABLE_NAME = 'delivery_boy_collections'
               AND CONSTRAINT_NAME = 'fk_delivery_boy_collections_staff'
             LIMIT 1`
        );
        if (!staffCollectionFk.length) {
            await tryQuery(
                connection,
                `ALTER TABLE delivery_boy_collections
                 ADD CONSTRAINT fk_delivery_boy_collections_staff FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE`,
                'fk_delivery_boy_collections_staff'
            );
        }

        await tryQuery(
            connection,
            `
            ALTER TABLE staff_sales 
            MODIFY payment_mode ENUM('cash', 'upi', 'credit', 'cheque') NOT NULL DEFAULT 'cash',
            ADD COLUMN paid_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
            ADD COLUMN balance_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
            ADD COLUMN reference_no VARCHAR(100) NULL,
            ADD COLUMN reference_date DATE NULL,
            ADD COLUMN credit_days INT NULL
        `,
            'Payment columns on staff_sales'
        );

        await tryQuery(
            connection,
            `ALTER TABLE staff_sales ADD COLUMN delivery_boy_id INT NULL`,
            'delivery_boy_id on staff_sales'
        );

        await tryQuery(
            connection,
            `ALTER TABLE staff_sales ADD COLUMN vehicle_no VARCHAR(50) NULL`,
            'vehicle_no on staff_sales'
        );

        await tryQuery(
            connection,
            `ALTER TABLE staff_sales ADD COLUMN invoice_number VARCHAR(100) NOT NULL DEFAULT ''`,
            'invoice_number on staff_sales'
        );
        try {
            await connection.query(`ALTER TABLE staff_sales ADD COLUMN auto_sil_invoice_number VARCHAR(100)
                GENERATED ALWAYS AS (CASE WHEN UPPER(LEFT(invoice_number, 7)) = 'SILAUTO' THEN UPPER(invoice_number) ELSE NULL END) STORED`);
        } catch (error) {
            if (error.code !== 'ER_DUP_FIELDNAME') throw error;
        }
        try {
            await connection.query('ALTER TABLE staff_sales ADD UNIQUE KEY uq_staff_sales_auto_sil_invoice (auto_sil_invoice_number)');
        } catch (error) {
            if (error.code !== 'ER_DUP_KEYNAME') throw error;
        }
        try {
            await connection.query(`ALTER TABLE staff_sales ADD COLUMN sil_invoice_number_key VARCHAR(100)
                GENERATED ALWAYS AS (CASE WHEN LEFT(UPPER(TRIM(invoice_number)), 3) = 'SIL'
                    AND SUBSTRING(TRIM(invoice_number), 4, 1) BETWEEN '0' AND '9' THEN UPPER(TRIM(invoice_number)) ELSE NULL END) STORED`);
        } catch (error) {
            if (error.code !== 'ER_DUP_FIELDNAME') throw error;
        }
        try {
            await connection.query('ALTER TABLE staff_sales ADD UNIQUE KEY uq_staff_sales_sil_invoice (sil_invoice_number_key)');
        } catch (error) {
            if (error.code !== 'ER_DUP_KEYNAME') throw error;
        }
        await tryQuery(
            connection,
            `ALTER TABLE staff_sales ADD COLUMN cancellation_reason TEXT NULL`,
            'cancellation_reason on staff_sales'
        );

        await migrateStaffSalesUniqueIndex(connection);

        await tryQuery(
            connection,
            `ALTER TABLE staff_sales ADD COLUMN item_count INT NOT NULL DEFAULT 0`,
            'item_count on staff_sales'
        );

        await tryQuery(
            connection,
            `ALTER TABLE staff_sales ADD COLUMN packed_item_count INT NULL`,
            'packed_item_count on staff_sales'
        );

        await tryQuery(
            connection,
            `ALTER TABLE staff_sales ADD COLUMN box_count INT NULL`,
            'box_count on staff_sales'
        );

        await tryQuery(
            connection,
            `ALTER TABLE staff_sales ADD COLUMN packet_count INT NULL`,
            'packet_count on staff_sales'
        );

        // Delivery "Suspense": bills parked out of Pending Deliveries
        await tryQuery(
            connection,
            `ALTER TABLE staff_sales ADD COLUMN in_suspense TINYINT(1) NOT NULL DEFAULT 0`,
            'in_suspense on staff_sales'
        );
        await tryQuery(
            connection,
            `ALTER TABLE staff_sales ADD COLUMN suspense_at DATETIME NULL`,
            'suspense_at on staff_sales'
        );

        await tryQuery(
            connection,
            `ALTER TABLE staff_sales MODIFY COLUMN box_count INT NULL`,
            'box_count nullable on staff_sales'
        );

        await tryQuery(
            connection,
            `ALTER TABLE staff_sales ADD COLUMN packed_by_id INT NULL`,
            'packed_by_id on staff_sales'
        );

        await tryQuery(
            connection,
            `ALTER TABLE staff_sales ADD CONSTRAINT fk_staff_sales_packed_by
             FOREIGN KEY (packed_by_id) REFERENCES delivery_boys(id) ON DELETE SET NULL`,
            'packed_by_id foreign key on staff_sales'
        );

        await tryQuery(
            connection,
            `ALTER TABLE staff_sales MODIFY COLUMN packet_count INT NULL`,
            'packet_count nullable on staff_sales'
        );

        await tryQuery(
            connection,
            `ALTER TABLE sale_payments ADD COLUMN remarks TEXT NULL`,
            'remarks on sale_payments'
        );

        await tryQuery(
            connection,
            `ALTER TABLE sale_payments ADD COLUMN parent_credit_payment_id INT NULL`,
            'parent_credit_payment_id on sale_payments'
        );

        await tryQuery(
            connection,
            `ALTER TABLE sale_payments ADD COLUMN collector_staff_id INT NULL`,
            'collector_staff_id on sale_payments'
        );

        await tryQuery(
            connection,
            `ALTER TABLE sale_payments ADD COLUMN collector_name VARCHAR(255) NULL`,
            'collector_name on sale_payments'
        );

        await tryQuery(
            connection,
            `ALTER TABLE sale_payments ADD COLUMN updated_by_id INT NULL`,
            'updated_by_id on sale_payments'
        );

        await tryQuery(
            connection,
            `ALTER TABLE sale_payments ADD COLUMN updated_by_role VARCHAR(32) NULL`,
            'updated_by_role on sale_payments'
        );

        await tryQuery(
            connection,
            `ALTER TABLE sale_payments ADD COLUMN updated_by_name VARCHAR(255) NULL`,
            'updated_by_name on sale_payments'
        );

        await tryQuery(
            connection,
            `ALTER TABLE sale_payments ADD COLUMN updated_by_employee_code VARCHAR(100) NULL`,
            'updated_by_employee_code on sale_payments'
        );
        // Who settled a delivery / Out Bill collection into a payment (Today Collection report).
        await tryQuery(connection, 'ALTER TABLE sale_payments ADD COLUMN settled_by_type VARCHAR(20) NULL', 'settled_by_type on sale_payments');
        await tryQuery(connection, 'ALTER TABLE sale_payments ADD COLUMN settled_by_id INT NULL', 'settled_by_id on sale_payments');
        // Cheque Settlement: a collected cheque waits here (still on the outlet's credit) until the bank
        // clears it (it becomes a sale_payments cheque) or bounces it. See utils/chequeLedger.js.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS cheque_settlements (
                id INT AUTO_INCREMENT PRIMARY KEY,
                sale_id INT NOT NULL,
                collection_id INT NULL,
                amount DECIMAL(10, 2) NOT NULL,
                cheque_no VARCHAR(100) NULL,
                cheque_date DATE NULL,
                collected_date DATE NOT NULL,
                collector_staff_id INT NULL,
                collector_name VARCHAR(255) NULL,
                status ENUM('pending', 'settled', 'bounced') NOT NULL DEFAULT 'pending',
                settled_date DATE NULL,
                settled_by_name VARCHAR(255) NULL,
                bounced_date DATE NULL,
                bounced_by_name VARCHAR(255) NULL,
                bounce_reason VARCHAR(255) NULL,
                bounce_charge DECIMAL(10, 2) NOT NULL DEFAULT 0,
                created_by_name VARCHAR(255) NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                FOREIGN KEY (sale_id) REFERENCES staff_sales(id) ON DELETE CASCADE,
                INDEX idx_cheque_settlements_sale_status (sale_id, status),
                INDEX idx_cheque_settlements_status_date (status, collected_date),
                INDEX idx_cheque_settlements_collection (collection_id)
            );
        `);
        await tryQuery(connection, 'ALTER TABLE sale_payments ADD COLUMN collected_date DATE NULL', 'collected_date on sale_payments');
        await tryQuery(connection, 'ALTER TABLE sale_payments ADD COLUMN cheque_settlement_id INT NULL', 'cheque_settlement_id on sale_payments');
        await tryQuery(connection, 'ALTER TABLE sale_payments ADD INDEX idx_sale_payments_cheque_settlement (cheque_settlement_id)', 'cheque settlement lookup on sale_payments');
        // Bank charges for bounced cheques: owed on top of the bill, but not part of the sale value.
        await tryQuery(connection, 'ALTER TABLE staff_sales ADD COLUMN bounce_charges DECIMAL(10, 2) NOT NULL DEFAULT 0', 'bounce_charges on staff_sales');

        await connection.query(`
            UPDATE sale_payments sp
            JOIN staff_sales ss ON ss.id = sp.sale_id
            SET sp.collector_staff_id = ss.staff_id
            WHERE sp.collector_staff_id IS NULL
              AND NULLIF(TRIM(sp.collector_name), '') IS NULL -- a name without an id is a delivery boy
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS credit_payment_remarks (
                id INT AUTO_INCREMENT PRIMARY KEY,
                payment_id INT NOT NULL,
                remark_date DATE NOT NULL,
                remarks TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (payment_id) REFERENCES sale_payments(id) ON DELETE CASCADE,
                INDEX idx_credit_payment_remarks_payment_id (payment_id)
            );
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS bank_deposits (
                id INT AUTO_INCREMENT PRIMARY KEY,
                company_id INT NULL,
                deposit_ref_no VARCHAR(20) NULL UNIQUE,
                deposit_date DATE NOT NULL,
                bank_name VARCHAR(255) NOT NULL,
                account_name VARCHAR(255) NULL,
                branch_name VARCHAR(255) NOT NULL,
                bank_account_no VARCHAR(100) NOT NULL,
                ifsc_code VARCHAR(50) NULL,
                depositor_name VARCHAR(255) NULL,
                store_name VARCHAR(255) NOT NULL,
                deposit_mode ENUM('cash', 'cheque') NOT NULL,
                amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                cheque_no VARCHAR(100) NULL,
                cheque_date DATE NULL,
                cash_details TEXT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);
        await tryQuery(connection, 'ALTER TABLE bank_deposits ADD COLUMN company_id INT NULL', 'company on bank deposits');

        await connection.query(`
            CREATE TABLE IF NOT EXISTS purchase_sellers (
                id INT AUTO_INCREMENT PRIMARY KEY,
                seller_name VARCHAR(255) NOT NULL UNIQUE,
                address TEXT NULL,
                city VARCHAR(100) NULL,
                state VARCHAR(100) NULL,
                gstin VARCHAR(50) NULL,
                pan_no VARCHAR(50) NULL,
                in_code VARCHAR(50) NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await tryQuery(
            connection,
            `ALTER TABLE purchase_sellers ADD COLUMN state VARCHAR(100) NULL`,
            'state on purchase_sellers'
        );

        await tryQuery(
            connection,
            `ALTER TABLE purchase_sellers ADD COLUMN pan_no VARCHAR(50) NULL`,
            'pan_no on purchase_sellers'
        );

        await tryQuery(
            connection,
            `ALTER TABLE purchase_sellers ADD COLUMN in_code VARCHAR(50) NULL`,
            'in_code on purchase_sellers'
        );

        await tryQuery(
            connection,
            `ALTER TABLE purchase_sellers ADD COLUMN company_id INT NULL`,
            'company_id on purchase_sellers'
        );

        await tryQuery(
            connection,
            `ALTER TABLE purchase_sellers ADD COLUMN contact VARCHAR(20) NULL`,
            'contact on purchase_sellers'
        );

        await tryQuery(
            connection,
            `ALTER TABLE purchase_sellers ADD COLUMN district VARCHAR(100) NULL`,
            'district on purchase_sellers'
        );

        await tryQuery(
            connection,
            `ALTER TABLE purchase_sellers ADD COLUMN has_gst TINYINT(1) NOT NULL DEFAULT 0`,
            'has_gst on purchase_sellers'
        );

        await tryQuery(
            connection,
            `ALTER TABLE purchase_sellers ADD CONSTRAINT fk_purchase_sellers_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE SET NULL`,
            'fk_purchase_sellers_company'
        );

        await tryQuery(
            connection,
            `ALTER TABLE purchase_sellers DROP INDEX seller_name`,
            'drop seller_name unique on purchase_sellers'
        );

        await tryQuery(
            connection,
            `ALTER TABLE purchase_sellers ADD UNIQUE INDEX uq_company_seller (company_id, seller_name)`,
            'uq_company_seller on purchase_sellers'
        );

        await connection.query(`
            CREATE TABLE IF NOT EXISTS seller_sequence (
                id INT PRIMARY KEY,
                seq_value INT NOT NULL DEFAULT 0
            );
        `);
        await connection.query(`
            INSERT IGNORE INTO seller_sequence (id, seq_value) VALUES (1, 0)
        `);

        await tryQuery(
            connection,
            `ALTER TABLE purchase_sellers ADD COLUMN seller_code VARCHAR(20) NULL UNIQUE`,
            'seller_code on purchase_sellers'
        );

        const [sellersMissingCode] = await connection.query(`
            SELECT id FROM purchase_sellers WHERE seller_code IS NULL OR seller_code = '' ORDER BY id
        `);
        for (const row of sellersMissingCode) {
            await connection.query(`
                INSERT IGNORE INTO seller_sequence (id, seq_value) VALUES (1, 0)
            `);
            await connection.query(`
                UPDATE seller_sequence SET seq_value = seq_value + 1 WHERE id = 1
            `);
            const [seqRows] = await connection.query(`
                SELECT seq_value FROM seller_sequence WHERE id = 1
            `);
            const seqValue = seqRows[0]?.seq_value || 1;
            const generatedCode = `BFPSL${String(seqValue).padStart(4, '0')}`;
            await connection.query(
                `UPDATE purchase_sellers SET seller_code = ? WHERE id = ?`,
                [generatedCode, row.id]
            );
        }

        await connection.query(`
            CREATE TABLE IF NOT EXISTS seller_items (
                id INT AUTO_INCREMENT PRIMARY KEY,
                company_id INT NOT NULL,
                seller_id INT NOT NULL,
                product_erp_id VARCHAR(100) NOT NULL,
                sku_name VARCHAR(255) NOT NULL,
                variant_name VARCHAR(255) NULL,
                hsn_code VARCHAR(50) NULL,
                gst_percent DECIMAL(5, 2) NOT NULL DEFAULT 5.00,
                cgst_percent DECIMAL(5, 2) NOT NULL DEFAULT 2.50,
                sgst_percent DECIMAL(5, 2) NOT NULL DEFAULT 2.50,
                pcs_per_box DECIMAL(14, 4) NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
                FOREIGN KEY (seller_id) REFERENCES purchase_sellers(id) ON DELETE CASCADE,
                UNIQUE KEY uq_seller_product (seller_id, product_erp_id),
                INDEX idx_seller_items_company_id (company_id),
                INDEX idx_seller_items_seller_id (seller_id)
            );
        `);

        await tryQuery(
            connection,
            `ALTER TABLE seller_items ADD COLUMN gst_percent DECIMAL(5, 2) NOT NULL DEFAULT 5.00`,
            'gst_percent on seller_items'
        );
        await tryQuery(
            connection,
            `ALTER TABLE seller_items ADD COLUMN cgst_percent DECIMAL(5, 2) NOT NULL DEFAULT 2.50`,
            'cgst_percent on seller_items'
        );
        await tryQuery(
            connection,
            `ALTER TABLE seller_items ADD COLUMN sgst_percent DECIMAL(5, 2) NOT NULL DEFAULT 2.50`,
            'sgst_percent on seller_items'
        );
        await tryQuery(connection, `ALTER TABLE seller_items ADD COLUMN pcs_per_box DECIMAL(14, 4) NULL`, 'pcs_per_box on seller_items');

        // Seller ledger: payments, debit notes, credit adjustments and opening balances.
        // Purchases come from dms_stock_imports; see models/sellerLedgerModel.js.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS seller_ledger_entries (
                id INT AUTO_INCREMENT PRIMARY KEY,
                seller_id INT NOT NULL,
                company_id INT NULL,
                entry_type ENUM('payment', 'debit_note', 'credit_note', 'opening') NOT NULL,
                entry_date DATE NOT NULL,
                amount DECIMAL(14, 2) NOT NULL,
                payment_mode VARCHAR(20) NULL,
                reference VARCHAR(100) NULL,
                note VARCHAR(500) NULL,
                created_by INT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                FOREIGN KEY (seller_id) REFERENCES purchase_sellers(id) ON DELETE CASCADE,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE SET NULL,
                INDEX idx_seller_ledger_seller_date (seller_id, entry_date)
            );
        `);

        // DMS item code (BFPDI000001...). Existing items get codes here once, ordered
        // EVEREST, EVEREST (NEEVAN), L'OREAL, SIL, SALONI, ASSAM TEA, then the rest.
        await tryQuery(
            connection,
            `ALTER TABLE seller_items ADD COLUMN item_code VARCHAR(20) NULL UNIQUE AFTER seller_id`,
            'item_code on seller_items'
        );
        await connection.query(`
            CREATE TABLE IF NOT EXISTS item_code_sequence (
                id INT PRIMARY KEY,
                seq_value INT NOT NULL DEFAULT 0
            );
        `);
        try {
            await connection.beginTransaction();
            const assigned = await assignMissingItemCodes(connection);
            await connection.commit();
            if (assigned) console.log(`Assigned item codes to ${assigned} seller item(s)`);
        } catch (err) {
            await connection.rollback();
            console.warn('Schema step skipped (item codes):', err.message);
        }

        await connection.query(`
            CREATE TABLE IF NOT EXISTS company_item_sequence (
                company_id INT PRIMARY KEY,
                seq_value INT NOT NULL DEFAULT 0,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            );
        `);

        const [itemSeqRows] = await connection.query(`
            SELECT si.company_id, MAX(CAST(SUBSTRING(si.product_erp_id, 6) AS UNSIGNED)) AS max_seq
            FROM seller_items si
            WHERE si.product_erp_id REGEXP '^BFP[A-Z]{2}[0-9]+$'
            GROUP BY si.company_id
        `);
        for (const row of itemSeqRows) {
            await connection.query(
                `INSERT INTO company_item_sequence (company_id, seq_value)
                 VALUES (?, ?)
                 ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value))`,
                [row.company_id, row.max_seq || 0]
            );
        }

        await connection.query(`
            CREATE TABLE IF NOT EXISTS purchase_entries (
                id INT AUTO_INCREMENT PRIMARY KEY,
                seller_id INT NOT NULL,
                company_id INT NULL,
                invoice_number VARCHAR(100) NOT NULL,
                eway_bill_no VARCHAR(100) NULL,
                eway_bill_date DATE NULL,
                invoice_date DATE NULL,
                sales_order_number VARCHAR(100) NULL,
                fssai_number VARCHAR(100) NULL,
                gross_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                trader_discount_value DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                primary_discount_value DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                secondary_discount_value DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                cash_discount_value DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                taxable_value DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                cgst_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                sgst_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                total_gst_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                round_off DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                rounded_total DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (seller_id) REFERENCES purchase_sellers(id) ON DELETE RESTRICT,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE SET NULL,
                INDEX idx_purchase_entries_seller_id (seller_id)
            );
        `);

        await tryQuery(
            connection,
            `ALTER TABLE purchase_entries ADD COLUMN company_id INT NULL AFTER seller_id`,
            'company_id on purchase_entries'
        );

        await connection.query(`
            CREATE TABLE IF NOT EXISTS dms_stock_imports (
                id INT AUTO_INCREMENT PRIMARY KEY,
                file_name VARCHAR(255) NOT NULL,
                upload_date DATE NULL,
                row_count INT NOT NULL DEFAULT 0,
                total_purchase_units DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_purchase_value DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
                total_invoiced_units DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_invoiced_value DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
                total_closing_units DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_closing_value DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
                total_in_transit_units DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_in_transit_value DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
                total_stock_cases DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_stock_pcs DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_pieces DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_value DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS dms_stock_items (
                id INT AUTO_INCREMENT PRIMARY KEY,
                import_id INT NOT NULL,
                product_erp_id VARCHAR(100) NULL,
                product_name VARCHAR(255) NULL,
                product_division VARCHAR(100) NULL,
                variant_name VARCHAR(100) NULL,
                pcs_per_box DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                current_stock_in_case DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                current_stock_in_pcs DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_current_stock_in_pcs DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                price_per_piece DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                mrp DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_purchases_in_stock_unit DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                purchases_in_stock_value DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
                dp_per_unit_stock DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_invoiced_stock_unit DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                invoiced_stock_value DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
                total_closing_stock_unit DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                closing_stock_value DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
                total_in_transit_stock_quantity_unit DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                in_transit_stock_value DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
                total_pieces DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_value DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
                purchase_price DECIMAL(14, 4) NULL,
                expiry_date DATE NULL,
                raw_data JSON NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (import_id) REFERENCES dms_stock_imports(id) ON DELETE CASCADE,
                INDEX idx_dms_stock_items_import_id (import_id),
                INDEX idx_dms_stock_items_product_erp_id (product_erp_id)
            );
        `);

        await tryQuery(connection, `ALTER TABLE dms_stock_items ADD COLUMN expiry_date DATE NULL`, 'expiry_date on dms_stock_items');

        await tryQuery(
            connection,
            `ALTER TABLE dms_stock_imports ADD COLUMN upload_date DATE NULL`,
            'upload_date on dms_stock_imports'
        );

        for (const [column, definition] of Object.entries({
            total_stock_cases: 'DECIMAL(14, 4) NOT NULL DEFAULT 0.0000',
            total_stock_pcs: 'DECIMAL(14, 4) NOT NULL DEFAULT 0.0000',
        })) {
            await tryQuery(connection, `ALTER TABLE dms_stock_imports ADD COLUMN ${column} ${definition}`, `${column} on dms_stock_imports`);
        }

        await tryQuery(
            connection,
            `ALTER TABLE dms_stock_imports ADD COLUMN company_id INT NULL AFTER file_name`,
            'company_id on dms_stock_imports'
        );
        await tryQuery(
            connection,
            `ALTER TABLE dms_stock_imports ADD COLUMN entry_code VARCHAR(40) NULL AFTER id`,
            'entry_code on dms_stock_imports'
        );
        await tryQuery(
            connection,
            `ALTER TABLE dms_stock_imports ADD COLUMN invoice_number VARCHAR(100) NULL AFTER entry_code`,
            'invoice_number on dms_stock_imports'
        );
        await tryQuery(
            connection,
            `ALTER TABLE dms_stock_imports ADD COLUMN seller_id INT NULL AFTER company_id`,
            'seller_id on dms_stock_imports'
        );
        await tryQuery(
            connection,
            `ALTER TABLE dms_stock_imports MODIFY COLUMN total_value DECIMAL(14, 4) NOT NULL DEFAULT 0.0000`,
            'four-decimal total_value on dms_stock_imports'
        );
        await tryQuery(
            connection,
            `ALTER TABLE dms_stock_items MODIFY COLUMN total_value DECIMAL(14, 4) NOT NULL DEFAULT 0.0000`,
            'four-decimal total_value on dms_stock_items'
        );

        await connection.query(`
            CREATE TABLE IF NOT EXISTS purchase_requisitions (
                id INT AUTO_INCREMENT PRIMARY KEY,
                requisition_number VARCHAR(30) NOT NULL UNIQUE,
                seller_type ENUM('distributor', 'cnf') NOT NULL DEFAULT 'distributor',
                company_id INT NOT NULL,
                seller_id INT NOT NULL,
                staff_id INT NOT NULL,
                outlet_id INT NOT NULL,
                outlet_day VARCHAR(20) NULL,
                items JSON NOT NULL,
                item_count INT NOT NULL DEFAULT 0,
                total_quantity DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_amount DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                status ENUM('draft', 'pending', 'approved', 'invoiced', 'cancelled') NOT NULL DEFAULT 'pending',
                reviewed_by INT NULL,
                reviewed_at DATETIME NULL,
                review_note VARCHAR(500) NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_purchase_requisitions_company (company_id),
                INDEX idx_purchase_requisitions_staff (staff_id),
                INDEX idx_purchase_requisitions_outlet (outlet_id)
            )
        `);
        await tryQuery(connection, `ALTER TABLE staff ADD COLUMN login_id VARCHAR(100) NULL`, 'login_id on staff');
        await tryQuery(connection, `ALTER TABLE staff ADD COLUMN password_hash VARCHAR(255) NULL`, 'password_hash on staff');
        await tryQuery(connection, `CREATE UNIQUE INDEX uq_staff_login_id ON staff(login_id)`, 'unique staff login_id');
        await tryQuery(connection, `ALTER TABLE staff ADD COLUMN password_encrypted VARCHAR(512) NULL`, 'password_encrypted on staff');
        await tryQuery(connection, `ALTER TABLE staff ADD COLUMN bawarchee_role VARCHAR(20) NULL`, 'bawarchee_role on staff');
        await tryQuery(connection, `ALTER TABLE staff ADD COLUMN permissions TEXT NULL`, 'permissions on staff');
        await tryQuery(connection, `ALTER TABLE staff MODIFY COLUMN staff_type ENUM('distributor', 'cnf') NULL DEFAULT NULL`, 'staff_type nullable on staff');
        await tryQuery(connection, `ALTER TABLE staff MODIFY COLUMN contact_no VARCHAR(20) NULL`, 'contact_no optional on staff');
        await tryQuery(connection, `UPDATE staff SET staff_type = NULL WHERE staff_category = 'bawarchee_staff'`, 'clear staff_type for Bawarchee staff');
        await tryQuery(
            connection,
            // 'draft': saved by staff of a company with a daily target, not yet Final Submitted.
            `ALTER TABLE purchase_requisitions MODIFY COLUMN status ENUM('draft', 'open', 'pending', 'approved', 'invoiced', 'cancelled') NOT NULL DEFAULT 'pending'`,
            'purchase requisition approval statuses'
        );
        await tryQuery(connection, `ALTER TABLE purchase_requisitions ADD COLUMN reviewed_by INT NULL`, 'reviewed_by on purchase requisitions');
        await tryQuery(connection, `ALTER TABLE purchase_requisitions ADD COLUMN reviewed_by_type VARCHAR(20) NULL`, 'reviewer type on purchase requisitions');
        // Requisitions are created without a seller; strict SQL mode rejects the insert unless this is nullable.
        await tryQuery(connection, `ALTER TABLE purchase_requisitions MODIFY seller_id INT NULL`, 'nullable seller_id on purchase requisitions');
        await tryQuery(connection, `ALTER TABLE purchase_requisitions ADD COLUMN reviewed_at DATETIME NULL`, 'reviewed_at on purchase requisitions');
        await tryQuery(connection, `ALTER TABLE purchase_requisitions ADD COLUMN review_note VARCHAR(500) NULL`, 'review_note on purchase requisitions');
        await tryQuery(connection, `ALTER TABLE purchase_requisitions ADD COLUMN bill_type VARCHAR(10) NULL`, 'bill_type on purchase requisitions');
        await tryQuery(connection, `ALTER TABLE purchase_requisitions ADD COLUMN invoiced_sale_id INT NULL`, 'invoiced_sale_id on purchase requisitions');
        await tryQuery(connection, `ALTER TABLE purchase_requisitions ADD COLUMN invoiced_at DATETIME NULL`, 'invoiced_at on purchase requisitions');
        // Billed from Sales & Purchase > Create Sales (a dms_sales bill) instead of Add Sales.
        await tryQuery(connection, `ALTER TABLE purchase_requisitions ADD COLUMN invoiced_dms_sale_id INT NULL`, 'invoiced_dms_sale_id on purchase requisitions');
        await tryQuery(
            connection,
            `UPDATE purchase_requisitions SET status = 'pending' WHERE status = 'open'`,
            'migrate open requisitions to pending'
        );
        await tryQuery(
            connection,
            `CREATE UNIQUE INDEX uq_dms_stock_imports_entry_code ON dms_stock_imports(entry_code)`,
            'unique entry_code on dms_stock_imports'
        );

        for (const [column, definition] of Object.entries({
            pcs_per_box: 'DECIMAL(14, 4) NOT NULL DEFAULT 0.0000',
            current_stock_in_case: 'DECIMAL(14, 4) NOT NULL DEFAULT 0.0000',
            current_stock_in_pcs: 'DECIMAL(14, 4) NOT NULL DEFAULT 0.0000',
            total_current_stock_in_pcs: 'DECIMAL(14, 4) NOT NULL DEFAULT 0.0000',
            price_per_piece: 'DECIMAL(14, 4) NOT NULL DEFAULT 0.0000',
            mrp: 'DECIMAL(14, 4) NOT NULL DEFAULT 0.0000',
            batch_number: 'VARCHAR(100) NULL',
            mfg_date: 'DATE NULL',
            dp_price: 'DECIMAL(14, 4) NOT NULL DEFAULT 0.0000',
            discount_percent: 'DECIMAL(7, 4) NOT NULL DEFAULT 0.0000',
            gst_percent: 'DECIMAL(7, 4) NOT NULL DEFAULT 5.0000',
            cgst_amount: 'DECIMAL(14, 2) NOT NULL DEFAULT 0.00',
            sgst_amount: 'DECIMAL(14, 2) NOT NULL DEFAULT 0.00',
            retail_price: 'DECIMAL(14, 4) NOT NULL DEFAULT 0.0000',
            wholesale_price: 'DECIMAL(14, 4) NOT NULL DEFAULT 0.0000',
            retail_margin: 'DECIMAL(14, 4) NOT NULL DEFAULT 0.0000',
            wholesale_margin: 'DECIMAL(14, 4) NOT NULL DEFAULT 0.0000',
        })) {
            await tryQuery(connection, `ALTER TABLE dms_stock_items ADD COLUMN ${column} ${definition}`, `${column} on dms_stock_items`);
        }

        await connection.query(`
            CREATE TABLE IF NOT EXISTS current_stock_imports (
                id INT AUTO_INCREMENT PRIMARY KEY,
                dms_import_id INT NOT NULL,
                file_name VARCHAR(255) NOT NULL,
                row_count INT NOT NULL DEFAULT 0,
                total_cases DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_loose_pcs DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_pieces DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_value DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (dms_import_id) REFERENCES dms_stock_imports(id) ON DELETE CASCADE,
                INDEX idx_current_stock_imports_dms_import_id (dms_import_id)
            );
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS current_stock_items (
                id INT AUTO_INCREMENT PRIMARY KEY,
                import_id INT NOT NULL,
                product_erp_id VARCHAR(100) NULL,
                product_name VARCHAR(255) NULL,
                product_division VARCHAR(100) NULL,
                variant_name VARCHAR(100) NULL,
                pcs_per_box DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                current_stock_in_case DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                current_stock_in_pcs DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_current_stock_in_pcs DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                price_per_piece DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                mrp DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_value DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
                raw_data JSON NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (import_id) REFERENCES current_stock_imports(id) ON DELETE CASCADE,
                INDEX idx_current_stock_items_import_id (import_id),
                INDEX idx_current_stock_items_product_erp_id (product_erp_id)
            );
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS physical_stock_imports (
                id INT AUTO_INCREMENT PRIMARY KEY,
                dms_import_id INT NOT NULL,
                file_name VARCHAR(255) NOT NULL,
                row_count INT NOT NULL DEFAULT 0,
                total_cases DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_loose_pcs DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_pieces DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_value DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (dms_import_id) REFERENCES dms_stock_imports(id) ON DELETE CASCADE,
                INDEX idx_physical_stock_imports_dms_import_id (dms_import_id)
            );
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS physical_stock_items (
                id INT AUTO_INCREMENT PRIMARY KEY,
                import_id INT NOT NULL,
                product_erp_id VARCHAR(100) NULL,
                product_name VARCHAR(255) NULL,
                product_division VARCHAR(100) NULL,
                variant_name VARCHAR(100) NULL,
                pcs_per_box DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                physical_stock_in_case DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                physical_stock_in_pcs DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_physical_stock_in_pcs DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                price_per_piece DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                mrp DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_value DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
                stock_update_date DATE NULL,
                raw_data JSON NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (import_id) REFERENCES physical_stock_imports(id) ON DELETE CASCADE,
                INDEX idx_physical_stock_items_import_id (import_id),
                INDEX idx_physical_stock_items_product_erp_id (product_erp_id)
            );
        `);

        await tryQuery(
            connection,
            `ALTER TABLE physical_stock_items ADD COLUMN stock_update_date DATE NULL`,
            'stock_update_date on physical_stock_items'
        );

        await connection.query(`
            CREATE TABLE IF NOT EXISTS physical_stock_item_edit_locks (
                id INT AUTO_INCREMENT PRIMARY KEY,
                company_id INT NOT NULL,
                dms_import_id INT NOT NULL,
                product_erp_id VARCHAR(100) NOT NULL,
                locked_at DATETIME NOT NULL,
                editable_after DATETIME NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_physical_stock_item_edit_lock (company_id, product_erp_id),
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
                FOREIGN KEY (dms_import_id) REFERENCES dms_stock_imports(id) ON DELETE CASCADE
            );
        `);
        await tryQuery(
            connection,
            `UPDATE physical_stock_items SET stock_update_date = expired_stock_date WHERE stock_update_date IS NULL AND expired_stock_date IS NOT NULL`,
            'backfill stock_update_date on physical_stock_items'
        );

        // DMS Sales > Add Distributor. Each distributor gets a login ID (BFPDD001, ...) and a
        // password made for them: stored as a bcrypt hash (for login) and AES-256-GCM encrypted
        // (utils/passwordCipher.js) so the admin can view it again.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS distributors (
                id INT AUTO_INCREMENT PRIMARY KEY,
                login_id VARCHAR(30) NULL,
                distributor_name VARCHAR(255) NOT NULL,
                contact_person VARCHAR(255) NULL,
                contact_no VARCHAR(20) NOT NULL,
                email VARCHAR(255) NULL,
                company_id INT NULL,
                address TEXT NULL,
                city VARCHAR(100) NULL,
                district VARCHAR(100) NULL,
                state VARCHAR(100) NULL,
                pin_code VARCHAR(10) NULL,
                has_gst TINYINT(1) NOT NULL DEFAULT 0,
                gstin VARCHAR(20) NULL,
                password_hash VARCHAR(255) NULL,
                password_encrypted TEXT NULL,
                is_active TINYINT(1) NOT NULL DEFAULT 1,
                created_by_name VARCHAR(255) NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_distributor_login_id (login_id),
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE SET NULL
            );
        `);

        for (const definition of [
            'has_godown TINYINT(1) NULL',
            'godown_same_as_office TINYINT(1) NOT NULL DEFAULT 0',
            'godown_address TEXT NULL',
            'godown_city VARCHAR(100) NULL',
            'godown_district VARCHAR(100) NULL',
            'godown_state VARCHAR(100) NULL',
            'godown_pin_code VARCHAR(10) NULL',
            'godown_contact_person VARCHAR(255) NULL',
            'godown_contact_no VARCHAR(20) NULL',
            'fssai_number VARCHAR(14) NULL',
        ]) {
            try {
                await connection.query(`ALTER TABLE distributors ADD COLUMN ${definition}`);
            } catch (error) {
                if (error.code !== 'ER_DUP_FIELDNAME') throw error;
            }
        }

        // DMS Sales > Create Sales: a bill to a distributor / CNF (made on Add Distributor) or to an
        // outlet. Prices are GST-inclusive (as entered on purchases); stock comes off lot by lot.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS dms_sales (
                id INT AUTO_INCREMENT PRIMARY KEY,
                invoice_number VARCHAR(50) NOT NULL,
                sale_date DATE NOT NULL,
                company_id INT NOT NULL,
                buyer_type ENUM('distributor', 'outlet') NOT NULL,
                distributor_id INT NULL,
                outlet_id INT NULL,
                buyer_name VARCHAR(255) NOT NULL,
                buyer_code VARCHAR(50) NULL,
                buyer_contact VARCHAR(30) NULL,
                buyer_address TEXT NULL,
                buyer_gstin VARCHAR(20) NULL,
                item_count INT NOT NULL DEFAULT 0,
                total_qty DECIMAL(14, 2) NOT NULL DEFAULT 0,
                taxable_amount DECIMAL(14, 2) NOT NULL DEFAULT 0,
                gst_amount DECIMAL(14, 2) NOT NULL DEFAULT 0,
                round_off DECIMAL(8, 2) NOT NULL DEFAULT 0,
                total_amount DECIMAL(14, 2) NOT NULL DEFAULT 0,
                paid_amount DECIMAL(14, 2) NOT NULL DEFAULT 0,
                balance_amount DECIMAL(14, 2) NOT NULL DEFAULT 0,
                remarks VARCHAR(1000) NULL,
                status ENUM('active', 'cancelled') NOT NULL DEFAULT 'active',
                cancel_reason VARCHAR(500) NULL,
                created_by_name VARCHAR(255) NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_dms_sales_invoice (company_id, invoice_number),
                INDEX idx_dms_sales_buyer (buyer_type, distributor_id, outlet_id),
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            );
        `);
        await tryQuery(connection, `ALTER TABLE dms_sales ADD COLUMN bill_type VARCHAR(10) NULL`, 'bill_type on dms_sales');
        try {
            await connection.query('ALTER TABLE dms_sales ADD COLUMN edit_revision INT NOT NULL DEFAULT 0');
        } catch (error) {
            if (error.code !== 'ER_DUP_FIELDNAME') throw error;
        }

        for (const column of ['delivery_terms_html', 'declaration_html']) {
            try {
                await connection.query(`ALTER TABLE dms_sales ADD COLUMN ${column} TEXT NULL`);
            } catch (error) {
                if (error.code !== 'ER_DUP_FIELDNAME') throw error;
            }
            try {
                await connection.query(`ALTER TABLE companies ADD COLUMN ${column} TEXT NULL`);
            } catch (error) {
                if (error.code !== 'ER_DUP_FIELDNAME') throw error;
            }
        }

        await connection.query(`
            CREATE TABLE IF NOT EXISTS dms_sale_items (
                id INT AUTO_INCREMENT PRIMARY KEY,
                sale_id INT NOT NULL,
                product_erp_id VARCHAR(100) NOT NULL,
                item_code VARCHAR(30) NULL,
                product_name VARCHAR(255) NULL,
                variant_name VARCHAR(255) NULL,
                hsn_code VARCHAR(20) NULL,
                mrp DECIMAL(10, 2) NULL,
                batch_number VARCHAR(100) NULL,
                expiry_date DATE NULL,
                qty DECIMAL(14, 2) NOT NULL DEFAULT 0,
                rate DECIMAL(12, 2) NOT NULL DEFAULT 0,
                rate_before_gst DECIMAL(14, 4) NULL,
                gst_percent DECIMAL(5, 2) NOT NULL DEFAULT 5,
                taxable_amount DECIMAL(14, 2) NOT NULL DEFAULT 0,
                gst_amount DECIMAL(14, 2) NOT NULL DEFAULT 0,
                amount DECIMAL(14, 2) NOT NULL DEFAULT 0,
                is_free TINYINT(1) NOT NULL DEFAULT 0,
                free_note VARCHAR(255) NULL,
                sort_order INT NOT NULL DEFAULT 0,
                FOREIGN KEY (sale_id) REFERENCES dms_sales(id) ON DELETE CASCADE,
                INDEX idx_dms_sale_items_sale (sale_id)
            );
        `);
        try {
            await connection.query('ALTER TABLE dms_sale_items ADD COLUMN rate_before_gst DECIMAL(14, 4) NULL');
        } catch (error) {
            if (error.code !== 'ER_DUP_FIELDNAME') throw error;
        }
        await connection.query(`
            CREATE TABLE IF NOT EXISTS dms_sale_drafts (
                id INT AUTO_INCREMENT PRIMARY KEY,
                owner_role VARCHAR(32) NOT NULL,
                owner_id INT NOT NULL,
                company_id INT NOT NULL,
                buyer_name VARCHAR(255) NOT NULL,
                invoice_number VARCHAR(50) NULL,
                sale_date DATE NOT NULL,
                payload JSON NOT NULL,
                revision INT NOT NULL DEFAULT 1,
                client_key CHAR(32) NULL,
                updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_dms_sale_draft_client (owner_role, owner_id, client_key),
                INDEX idx_dms_sale_drafts_owner (owner_role, owner_id, updated_at)
            );
        `);
        for (const [sql, duplicateCode] of [
            ['ALTER TABLE dms_sale_drafts ADD COLUMN client_key CHAR(32) NULL', 'ER_DUP_FIELDNAME'],
            ['ALTER TABLE dms_sale_drafts ADD UNIQUE KEY uq_dms_sale_draft_client (owner_role, owner_id, client_key)', 'ER_DUP_KEYNAME'],
        ]) {
            try {
                await connection.query(sql);
            } catch (error) {
                if (error.code !== duplicateCode) throw error;
            }
        }
        await connection.query(`
            CREATE TABLE IF NOT EXISTS dms_sale_payments (
                id INT AUTO_INCREMENT PRIMARY KEY,
                sale_id INT NOT NULL,
                payment_date DATE NOT NULL,
                amount DECIMAL(14, 2) NOT NULL,
                payment_mode VARCHAR(20) NOT NULL DEFAULT 'cash',
                reference VARCHAR(255) NULL,
                created_by_name VARCHAR(255) NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (sale_id) REFERENCES dms_sales(id) ON DELETE CASCADE,
                INDEX idx_dms_sale_payments_sale (sale_id)
            );
        `);

        // Distributor Portal: a distributor's own delivery boys (added by the distributor).
        await connection.query(`
            CREATE TABLE IF NOT EXISTS distributor_delivery_boys (
                id INT AUTO_INCREMENT PRIMARY KEY,
                distributor_id INT NOT NULL,
                name VARCHAR(120) NOT NULL,
                phone VARCHAR(15) NOT NULL,
                vehicle_no VARCHAR(30) NULL,
                area VARCHAR(120) NULL,
                is_active TINYINT(1) NOT NULL DEFAULT 1,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_distributor_delivery_boy_phone (distributor_id, phone),
                FOREIGN KEY (distributor_id) REFERENCES distributors(id) ON DELETE CASCADE
            );
        `);

        // Distributor Portal / Bawarchee app: outlets (shops) a distributor sells to, added by the
        // distributor. Code DOT000001... from the id.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS distributor_outlets (
                id INT AUTO_INCREMENT PRIMARY KEY,
                distributor_id INT NOT NULL,
                outlet_code VARCHAR(20) NULL,
                outlet_name VARCHAR(255) NOT NULL,
                owner_name VARCHAR(120) NULL,
                contact_number VARCHAR(15) NOT NULL,
                whatsapp_number VARCHAR(15) NULL,
                area VARCHAR(120) NULL,
                address VARCHAR(500) NULL,
                pin_code VARCHAR(10) NULL,
                gstin VARCHAR(20) NULL,
                google_location VARCHAR(500) NULL,
                is_active TINYINT(1) NOT NULL DEFAULT 1,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_distributor_outlet_code (outlet_code),
                UNIQUE KEY uq_distributor_outlet_phone (distributor_id, contact_number),
                INDEX idx_distributor_outlets_distributor (distributor_id, is_active),
                FOREIGN KEY (distributor_id) REFERENCES distributors(id) ON DELETE CASCADE
            );
        `);

        // Areas a distributor groups its outlets by (created first, then picked on each outlet).
        // One name per distributor: name_key is the name lower-cased with single spaces.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS distributor_areas (
                id INT AUTO_INCREMENT PRIMARY KEY,
                distributor_id INT NOT NULL,
                name VARCHAR(120) NOT NULL,
                name_key VARCHAR(120) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY uq_distributor_area_name (distributor_id, name_key),
                FOREIGN KEY (distributor_id) REFERENCES distributors(id) ON DELETE CASCADE
            );
        `);
        await tryQuery(connection, `ALTER TABLE distributor_outlets ADD COLUMN area_id INT NULL AFTER whatsapp_number`, 'area_id on distributor_outlets');
        await tryQuery(connection, `ALTER TABLE distributor_outlets ADD INDEX idx_distributor_outlets_area (area_id)`, null);
        // District / state (pin code lookup fills them; state defaults to West Bengal) and GST yes/no.
        await tryQuery(connection, `ALTER TABLE distributor_outlets ADD COLUMN district VARCHAR(120) NULL AFTER pin_code`, 'district on distributor_outlets');
        await tryQuery(connection, `ALTER TABLE distributor_outlets ADD COLUMN state VARCHAR(80) NULL DEFAULT 'West Bengal' AFTER district`, 'state on distributor_outlets');
        await tryQuery(connection, `ALTER TABLE distributor_outlets ADD COLUMN has_gst TINYINT(1) NOT NULL DEFAULT 0 AFTER state`, 'has_gst on distributor_outlets');
        await connection.query(`UPDATE distributor_outlets SET has_gst = 1 WHERE has_gst = 0 AND gstin IS NOT NULL AND gstin <> ''`);

        // Outlets saved before areas existed: make an area from each typed area name and link it.
        await connection.query(`
            INSERT IGNORE INTO distributor_areas (distributor_id, name, name_key)
            SELECT distributor_id, MIN(TRIM(area)), LOWER(TRIM(area))
            FROM distributor_outlets
            WHERE area_id IS NULL AND area IS NOT NULL AND TRIM(area) <> ''
            GROUP BY distributor_id, LOWER(TRIM(area))
        `);
        await connection.query(`
            UPDATE distributor_outlets o
            JOIN distributor_areas a ON a.distributor_id = o.distributor_id AND a.name_key = LOWER(TRIM(o.area))
            SET o.area_id = a.id
            WHERE o.area_id IS NULL AND o.area IS NOT NULL AND TRIM(o.area) <> ''
        `);

        // DMS Sales > Free Goods: buy X pcs of an item, get Y pcs (same or another item) free.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS free_goods_schemes (
                id INT AUTO_INCREMENT PRIMARY KEY,
                company_id INT NOT NULL,
                product_erp_id VARCHAR(100) NOT NULL,
                item_name VARCHAR(255) NULL,
                buy_qty INT NOT NULL,
                free_qty INT NOT NULL,
                free_product_erp_id VARCHAR(100) NULL,
                free_item_name VARCHAR(255) NULL,
                valid_from DATE NULL,
                valid_to DATE NULL,
                note VARCHAR(500) NULL,
                is_active TINYINT(1) NOT NULL DEFAULT 1,
                created_by_name VARCHAR(255) NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX idx_free_goods_company (company_id, is_active),
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            );
        `);

        // Distributor Portal > Orders: a distributor orders items from its (CNF) company. DMS
        // Sales > Distributor Orders approves it (gives the requisition number DRQ000001...) or
        // rejects it; the number is loaded on Create Sales > Create Bill, and the bill marks it billed.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS distributor_orders (
                id INT AUTO_INCREMENT PRIMARY KEY,
                distributor_id INT NOT NULL,
                company_id INT NOT NULL,
                status ENUM('pending', 'approved', 'rejected', 'cancelled', 'billed') NOT NULL DEFAULT 'pending',
                requisition_number VARCHAR(20) NULL,
                item_count INT NOT NULL DEFAULT 0,
                total_qty DECIMAL(14, 2) NOT NULL DEFAULT 0,
                remarks VARCHAR(1000) NULL,
                reject_reason VARCHAR(500) NULL,
                reviewed_by_name VARCHAR(255) NULL,
                reviewed_at DATETIME NULL,
                dms_sale_id INT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_distributor_orders_requisition (requisition_number),
                INDEX idx_distributor_orders_status (status, company_id),
                INDEX idx_distributor_orders_distributor (distributor_id),
                FOREIGN KEY (distributor_id) REFERENCES distributors(id) ON DELETE CASCADE,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            );
        `);
        await connection.query(`
            CREATE TABLE IF NOT EXISTS distributor_order_items (
                id INT AUTO_INCREMENT PRIMARY KEY,
                order_id INT NOT NULL,
                product_erp_id VARCHAR(100) NOT NULL,
                product_name VARCHAR(255) NULL,
                variant_name VARCHAR(255) NULL,
                qty DECIMAL(14, 2) NOT NULL DEFAULT 0,
                is_free TINYINT(1) NOT NULL DEFAULT 0,
                free_for_erp_id VARCHAR(100) NULL,
                free_note VARCHAR(255) NULL,
                scheme_buy_qty INT NULL,
                scheme_free_qty INT NULL,
                rate_before_gst DECIMAL(14, 4) NULL,
                gst_percent DECIMAL(5, 2) NULL,
                sort_order INT NOT NULL DEFAULT 0,
                FOREIGN KEY (order_id) REFERENCES distributor_orders(id) ON DELETE CASCADE,
                INDEX idx_distributor_order_items_order (order_id)
            );
        `);
        // Order number ORD000001... (from the id), saved on every order; old orders get theirs here.
        await tryQuery(connection, `ALTER TABLE distributor_orders ADD COLUMN order_number VARCHAR(20) NULL AFTER id`, 'order_number on distributor_orders');
        await tryQuery(connection, `ALTER TABLE distributor_orders ADD UNIQUE KEY uq_distributor_orders_number (order_number)`, null);
        await connection.query(`UPDATE distributor_orders SET order_number = CONCAT('ORD', LPAD(id, 6, '0')) WHERE order_number IS NULL`);
        // Price the distributor chose for the order; Create Bill loads it at that price.
        await tryQuery(connection, `ALTER TABLE distributor_orders ADD COLUMN price_type ENUM('retail', 'wholesale') NOT NULL DEFAULT 'wholesale' AFTER status`, 'price_type on distributor_orders');
        // CNF distributors order at the product MRP (no Retail / Wholesale choice).
        await tryQuery(connection, `ALTER TABLE distributor_orders MODIFY COLUMN price_type ENUM('retail', 'wholesale', 'mrp') NOT NULL DEFAULT 'wholesale'`, 'mrp price_type on distributor_orders');
        // Free goods earned on the order, with the terms used when it was placed.
        await tryQuery(connection, `ALTER TABLE distributor_order_items ADD COLUMN is_free TINYINT(1) NOT NULL DEFAULT 0 AFTER qty`, 'is_free on distributor_order_items');
        await tryQuery(connection, `ALTER TABLE distributor_order_items ADD COLUMN free_for_erp_id VARCHAR(100) NULL AFTER is_free`, 'free_for_erp_id on distributor_order_items');
        await tryQuery(connection, `ALTER TABLE distributor_order_items ADD COLUMN free_note VARCHAR(255) NULL AFTER free_for_erp_id`, 'free_note on distributor_order_items');
        for (const column of ['scheme_buy_qty', 'scheme_free_qty']) {
            try {
                await connection.query(`ALTER TABLE distributor_order_items ADD COLUMN ${column} INT NULL`);
            } catch (error) {
                if (error.code !== 'ER_DUP_FIELDNAME') throw error;
            }
        }
        for (const [column, type] of [['rate_before_gst', 'DECIMAL(14, 4)'], ['gst_percent', 'DECIMAL(5, 2)']]) {
            try {
                await connection.query(`ALTER TABLE distributor_order_items ADD COLUMN ${column} ${type} NULL`);
            } catch (error) {
                if (error.code !== 'ER_DUP_FIELDNAME') throw error;
            }
        }

        // Sales Portal: logins made on DMS Sales > Sales Persons, the distributors each may work
        // for, and their sales to the distributor's outlets (these lower the distributor's stock).
        await connection.query(`
            CREATE TABLE IF NOT EXISTS sales_persons (
                id INT AUTO_INCREMENT PRIMARY KEY,
                login_id VARCHAR(30) NULL,
                name VARCHAR(255) NOT NULL,
                contact_no VARCHAR(15) NOT NULL,
                company_id INT NOT NULL,
                password_hash VARCHAR(255) NULL,
                password_encrypted TEXT NULL,
                is_active TINYINT(1) NOT NULL DEFAULT 1,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_sales_persons_login (login_id),
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            );
        `);
        await connection.query(`
            CREATE TABLE IF NOT EXISTS sales_person_distributors (
                sales_person_id INT NOT NULL,
                distributor_id INT NOT NULL,
                PRIMARY KEY (sales_person_id, distributor_id),
                FOREIGN KEY (sales_person_id) REFERENCES sales_persons(id) ON DELETE CASCADE,
                FOREIGN KEY (distributor_id) REFERENCES distributors(id) ON DELETE CASCADE
            );
        `);
        await connection.query(`
            CREATE TABLE IF NOT EXISTS distributor_outlet_sales (
                id INT AUTO_INCREMENT PRIMARY KEY,
                sale_number VARCHAR(20) NULL,
                distributor_id INT NOT NULL,
                outlet_id INT NOT NULL,
                outlet_code VARCHAR(20) NULL,
                outlet_name VARCHAR(255) NOT NULL,
                outlet_area VARCHAR(120) NULL,
                sale_date DATE NOT NULL,
                item_count INT NOT NULL DEFAULT 0,
                total_qty DECIMAL(14, 2) NOT NULL DEFAULT 0,
                taxable_amount DECIMAL(14, 2) NOT NULL DEFAULT 0,
                gst_amount DECIMAL(14, 2) NOT NULL DEFAULT 0,
                total_amount DECIMAL(14, 2) NOT NULL DEFAULT 0,
                remarks VARCHAR(1000) NULL,
                status ENUM('active', 'cancelled') NOT NULL DEFAULT 'active',
                cancel_reason VARCHAR(500) NULL,
                sales_person_id INT NOT NULL,
                created_by_name VARCHAR(255) NULL,
                client_key VARCHAR(64) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_outlet_sales_number (sale_number),
                UNIQUE KEY uq_outlet_sales_client (sales_person_id, client_key),
                INDEX idx_outlet_sales_distributor (distributor_id, status, sale_date),
                FOREIGN KEY (distributor_id) REFERENCES distributors(id) ON DELETE CASCADE
            );
        `);
        await connection.query(`
            CREATE TABLE IF NOT EXISTS distributor_outlet_sale_items (
                id INT AUTO_INCREMENT PRIMARY KEY,
                sale_id INT NOT NULL,
                product_erp_id VARCHAR(100) NOT NULL,
                product_name VARCHAR(255) NULL,
                variant_name VARCHAR(255) NULL,
                mrp DECIMAL(14, 2) NULL,
                batch_number VARCHAR(100) NULL,
                expiry_date DATE NULL,
                qty DECIMAL(14, 2) NOT NULL,
                rate_before_gst DECIMAL(14, 4) NOT NULL,
                gst_percent DECIMAL(5, 2) NOT NULL DEFAULT 0,
                amount DECIMAL(14, 2) NOT NULL DEFAULT 0,
                FOREIGN KEY (sale_id) REFERENCES distributor_outlet_sales(id) ON DELETE CASCADE
            );
        `);
        // Who placed the order when it wasn't the distributor (sales person's name).
        await tryQuery(connection, `ALTER TABLE distributor_orders ADD COLUMN sales_person_id INT NULL`, 'sales_person_id on distributor_orders');
        await tryQuery(connection, `ALTER TABLE distributor_orders ADD COLUMN bill_type VARCHAR(10) NULL`, 'bill_type on distributor_orders');
        await tryQuery(connection, `ALTER TABLE distributor_orders ADD COLUMN created_by_name VARCHAR(255) NULL`, 'created_by_name on distributor_orders');

        // A distributor login is made under one company, as a Distributor or a CNF.
        await tryQuery(
            connection,
            `ALTER TABLE distributors ADD COLUMN seller_type ENUM('distributor', 'cnf') NOT NULL DEFAULT 'distributor' AFTER id`,
            'seller_type on distributors'
        );

        // DMS Physical Stock: a company's count assigned to one person (admin, delivery /
        // packaging user or Bawarchee staff). Items saved while it is open are logged in
        // physical_stock_assignment_items, so the page can show updated (green) vs not (red).
        await connection.query(`
            CREATE TABLE IF NOT EXISTS physical_stock_assignments (
                id INT AUTO_INCREMENT PRIMARY KEY,
                company_id INT NOT NULL,
                assignee_type VARCHAR(20) NOT NULL,
                assignee_id INT NOT NULL,
                assignee_name VARCHAR(255) NULL,
                due_date DATE NULL,
                note VARCHAR(500) NULL,
                status ENUM('open', 'done', 'cancelled') NOT NULL DEFAULT 'open',
                assigned_by_type VARCHAR(20) NULL,
                assigned_by_id INT NULL,
                assigned_by_name VARCHAR(255) NULL,
                closed_by_name VARCHAR(255) NULL,
                closed_at DATETIME NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
                INDEX idx_psa_company_status (company_id, status),
                INDEX idx_psa_assignee (assignee_type, assignee_id, status)
            );
        `);
        // The days the assignee may fill entries (a single day is start = end).
        await tryQuery(connection, `ALTER TABLE physical_stock_assignments ADD COLUMN start_date DATE NULL`, 'start_date on physical_stock_assignments');
        await tryQuery(connection, `ALTER TABLE physical_stock_assignments ADD COLUMN end_date DATE NULL`, 'end_date on physical_stock_assignments');
        await tryQuery(
            connection,
            `UPDATE physical_stock_assignments
             SET start_date = DATE(created_at), end_date = COALESCE(due_date, DATE(created_at))
             WHERE start_date IS NULL`,
            'backfill dates on physical_stock_assignments'
        );
        // Assign ID: one per company + assigned dates (PSA000001, ...). Staff on the same company
        // for the same From–To share it. Older assignments get theirs here, in the order made.
        await tryQuery(connection, `ALTER TABLE physical_stock_assignments ADD COLUMN assign_code VARCHAR(20) NULL`, 'assign_code on physical_stock_assignments');
        await tryQuery(connection, `ALTER TABLE physical_stock_assignments ADD INDEX idx_psa_assign_code (assign_code)`, 'assign_code index on physical_stock_assignments');
        // An earlier version made assign_code unique; staff of one company + dates share it.
        await tryQuery(connection, `ALTER TABLE physical_stock_assignments DROP INDEX uq_psa_assign_code`, 'drop unique assign_code on physical_stock_assignments');
        {
            const [missing] = await connection.query(
                `SELECT id, company_id, DATE_FORMAT(start_date, '%Y-%m-%d') AS s, DATE_FORMAT(end_date, '%Y-%m-%d') AS e
                 FROM physical_stock_assignments WHERE assign_code IS NULL ORDER BY id`
            );
            if (missing.length) {
                const [[{ last }]] = await connection.query(
                    `SELECT COALESCE(MAX(CAST(SUBSTRING(assign_code, 4) AS UNSIGNED)), 0) AS last
                     FROM physical_stock_assignments WHERE assign_code LIKE 'PSA%'`
                );
                let next = Number(last) || 0;
                const byGroup = new Map();
                for (const row of missing) {
                    const key = `${row.company_id}|${row.s}|${row.e}`;
                    if (!byGroup.has(key)) byGroup.set(key, `PSA${String(++next).padStart(6, '0')}`);
                    await connection.query('UPDATE physical_stock_assignments SET assign_code = ? WHERE id = ?', [byGroup.get(key), row.id]);
                }
                console.log(`assign_code backfilled on ${missing.length} physical_stock_assignments`);
            }
        }
        // Admin names on assignments show as "Admin", not the admin's login username.
        await tryQuery(
            connection,
            `UPDATE physical_stock_assignments
             SET assigned_by_name = CASE WHEN assigned_by_type = 'admin' OR assigned_by_name IN (SELECT username FROM admins)
                                         THEN 'Admin' ELSE assigned_by_name END,
                 closed_by_name = CASE WHEN closed_by_name IN (SELECT username FROM admins) THEN 'Admin' ELSE closed_by_name END,
                 assignee_name = CASE WHEN assignee_type = 'admin' THEN 'Admin' ELSE assignee_name END`,
            'admin names on physical_stock_assignments'
        );
        await connection.query(`
            CREATE TABLE IF NOT EXISTS physical_stock_assignment_items (
                id INT AUTO_INCREMENT PRIMARY KEY,
                assignment_id INT NOT NULL,
                product_erp_id VARCHAR(100) NOT NULL,
                counted_by_name VARCHAR(255) NULL,
                counted_at DATETIME NOT NULL,
                UNIQUE KEY uq_psa_item (assignment_id, product_erp_id),
                FOREIGN KEY (assignment_id) REFERENCES physical_stock_assignments(id) ON DELETE CASCADE
            );
        `);

        await tryQuery(
            connection,
            `UPDATE physical_stock_assignment_items SET counted_by_name = 'Admin'
             WHERE counted_by_name IN (SELECT username FROM admins)`,
            'admin names on physical_stock_assignment_items'
        );

        await connection.query(`
            CREATE TABLE IF NOT EXISTS physical_stock_item_history (
                id INT AUTO_INCREMENT PRIMARY KEY,
                dms_import_id INT NOT NULL,
                import_id INT NULL,
                item_id INT NULL,
                product_erp_id VARCHAR(50) NOT NULL,
                product_name VARCHAR(255) NULL,
                product_division VARCHAR(255) NULL,
                variant_name VARCHAR(255) NULL,
                pcs_per_box DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                physical_stock_in_case DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                physical_stock_in_pcs DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_physical_stock_in_pcs DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                price_per_piece DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                mrp DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                total_value DECIMAL(14, 4) NOT NULL DEFAULT 0.0000,
                stock_update_date DATE NULL,
                source_type ENUM('upload', 'manual', 'sale') NOT NULL DEFAULT 'manual',
                source_label VARCHAR(255) NULL,
                change_type ENUM('create', 'update', 'deduct') NOT NULL DEFAULT 'update',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_physical_stock_history_dms_erp (dms_import_id, product_erp_id),
                INDEX idx_physical_stock_history_created (created_at)
            )
        `);
        await tryQuery(
            connection,
            `ALTER TABLE physical_stock_item_history ADD COLUMN stock_update_date DATE NULL`,
            'stock_update_date on physical_stock_item_history'
        );
        await tryQuery(
            connection,
            `UPDATE physical_stock_item_history SET stock_update_date = expired_stock_date WHERE stock_update_date IS NULL AND expired_stock_date IS NOT NULL`,
            'backfill stock_update_date on physical_stock_item_history'
        );

        await tryQuery(
            connection,
            `ALTER TABLE physical_stock_item_history ADD COLUMN import_id INT NULL`,
            'import_id on physical_stock_item_history'
        );
        await tryQuery(
            connection,
            `ALTER TABLE physical_stock_item_history ADD COLUMN item_id INT NULL`,
            'item_id on physical_stock_item_history'
        );
        await tryQuery(
            connection,
            `ALTER TABLE physical_stock_item_history ADD COLUMN product_division VARCHAR(255) NULL`,
            'product_division on physical_stock_item_history'
        );
        await tryQuery(
            connection,
            `ALTER TABLE physical_stock_item_history ADD COLUMN pcs_per_box DECIMAL(14, 4) NOT NULL DEFAULT 0.0000`,
            'pcs_per_box on physical_stock_item_history'
        );
        await tryQuery(
            connection,
            `ALTER TABLE physical_stock_item_history ADD COLUMN source_type ENUM('upload', 'manual', 'sale') NOT NULL DEFAULT 'manual'`,
            'source_type on physical_stock_item_history'
        );
        await tryQuery(
            connection,
            `ALTER TABLE physical_stock_item_history ADD COLUMN source_label VARCHAR(255) NULL`,
            'source_label on physical_stock_item_history'
        );
        await tryQuery(
            connection,
            `UPDATE physical_stock_item_history
             SET item_id = physical_stock_item_id
             WHERE item_id IS NULL AND physical_stock_item_id IS NOT NULL`,
            'backfill item_id on physical_stock_item_history'
        );
        await tryQuery(
            connection,
            `UPDATE physical_stock_item_history
             SET source_label = source_name
             WHERE source_label IS NULL AND source_name IS NOT NULL`,
            'backfill source_label on physical_stock_item_history'
        );
        await tryQuery(
            connection,
            `UPDATE physical_stock_item_history
             SET source_type = CASE
                 WHEN source_name = 'Sales Deduction' THEN 'sale'
                 WHEN source_name = 'Manual Entry' THEN 'manual'
                 ELSE 'upload'
             END
             WHERE source_name IS NOT NULL`,
            'backfill source_type on physical_stock_item_history'
        );

        await tryQuery(
            connection,
            `UPDATE dms_stock_imports SET upload_date = DATE(created_at) WHERE upload_date IS NULL`,
            'backfill upload_date on dms_stock_imports'
        );

        await tryQuery(
            connection,
            `UPDATE physical_stock_items psi
             INNER JOIN physical_stock_imports pi ON pi.id = psi.import_id
             INNER JOIN dms_stock_items dsi
                ON dsi.import_id = pi.dms_import_id
               AND LOWER(TRIM(dsi.product_erp_id)) = LOWER(TRIM(psi.product_erp_id))
             SET psi.price_per_piece = COALESCE(
                     NULLIF(dsi.price_per_piece, 0),
                     NULLIF(dsi.dp_price, 0),
                     psi.price_per_piece,
                     0
                 ),
                 psi.mrp = CASE
                     WHEN COALESCE(dsi.mrp, 0) > 0 THEN dsi.mrp
                     ELSE psi.mrp
                 END,
                 psi.total_value = ROUND(
                     COALESCE(psi.total_physical_stock_in_pcs, 0) *
                     COALESCE(
                         NULLIF(dsi.price_per_piece, 0),
                         NULLIF(dsi.dp_price, 0),
                         psi.price_per_piece,
                         0
                     ),
                     2
                 )`,
            'sync physical stock prices and values from DMS items'
        );
        await tryQuery(
            connection,
            `UPDATE physical_stock_imports pi
             LEFT JOIN (
                 SELECT import_id, COALESCE(SUM(total_value), 0) AS total_value
                 FROM physical_stock_items
                 GROUP BY import_id
             ) totals ON totals.import_id = pi.id
             SET pi.total_value = COALESCE(totals.total_value, 0)`,
            'recalculate physical stock import values'
        );

        await tryQuery(
            connection,
            `ALTER TABLE bank_deposits ADD COLUMN deposit_ref_no VARCHAR(20) NULL UNIQUE`,
            'deposit_ref_no on bank_deposits'
        );

        await connection.query(`
            UPDATE bank_deposits bd
            JOIN (
                SELECT missing.id,
                       CONCAT('BFPCA', LPAD(existing.max_ref + ROW_NUMBER() OVER (ORDER BY missing.id), 3, '0')) AS generated_ref
                FROM (
                    SELECT id
                    FROM bank_deposits
                    WHERE deposit_mode = 'cash'
                      AND (deposit_ref_no IS NULL OR deposit_ref_no = '')
                ) missing
                CROSS JOIN (
                    SELECT COALESCE(MAX(CAST(SUBSTRING(deposit_ref_no, 6) AS UNSIGNED)), 0) AS max_ref
                    FROM bank_deposits
                    WHERE deposit_mode = 'cash'
                      AND deposit_ref_no LIKE 'BFPCA%'
                ) existing
            ) seq ON seq.id = bd.id
            SET bd.deposit_ref_no = seq.generated_ref
        `);

        await connection.query(`
            UPDATE bank_deposits bd
            JOIN (
                SELECT missing.id,
                       CONCAT('BFPCQ', LPAD(existing.max_ref + ROW_NUMBER() OVER (ORDER BY missing.id), 3, '0')) AS generated_ref
                FROM (
                    SELECT id
                    FROM bank_deposits
                    WHERE deposit_mode = 'cheque'
                      AND (deposit_ref_no IS NULL OR deposit_ref_no = '')
                ) missing
                CROSS JOIN (
                    SELECT COALESCE(MAX(CAST(SUBSTRING(deposit_ref_no, 6) AS UNSIGNED)), 0) AS max_ref
                    FROM bank_deposits
                    WHERE deposit_mode = 'cheque'
                      AND deposit_ref_no LIKE 'BFPCQ%'
                ) existing
            ) seq ON seq.id = bd.id
            SET bd.deposit_ref_no = seq.generated_ref
        `);

        await tryQuery(
            connection,
            `ALTER TABLE bank_deposits ADD COLUMN account_name VARCHAR(255) NULL`,
            'account_name on bank_deposits'
        );

        await tryQuery(
            connection,
            `ALTER TABLE bank_deposits ADD COLUMN ifsc_code VARCHAR(50) NULL`,
            'ifsc_code on bank_deposits'
        );

        await tryQuery(
            connection,
            `ALTER TABLE bank_deposits ADD COLUMN cheque_date DATE NULL`,
            'cheque_date on bank_deposits'
        );

        await tryQuery(
            connection,
            `ALTER TABLE bank_deposits ADD COLUMN depositor_name VARCHAR(255) NULL`,
            'depositor_name on bank_deposits'
        );

        await tryQuery(
            connection,
            `ALTER TABLE bank_deposits MODIFY COLUMN deposit_mode ENUM('cash', 'cheque', 'upi') NOT NULL`,
            'upi deposit_mode on bank_deposits'
        );

        await connection.query(`
            INSERT INTO credit_payment_remarks (payment_id, remark_date, remarks, created_at)
            SELECT id, payment_date, remarks, COALESCE(created_at, CURRENT_TIMESTAMP)
            FROM sale_payments
            WHERE payment_mode = 'credit'
              AND remarks IS NOT NULL
              AND TRIM(remarks) <> ''
              AND NOT EXISTS (
                  SELECT 1 FROM credit_payment_remarks cpr WHERE cpr.payment_id = sale_payments.id
              )
        `);

        await tryQuery(
            connection,
            `ALTER TABLE staff_sales ADD COLUMN delivery_date DATE NULL`,
            'delivery_date on staff_sales'
        );
        await tryQuery(
            connection,
            `
            ALTER TABLE staff_sales ADD COLUMN packaging_status
            ENUM('not_packing', 'packing', 'packing_done', 'out_for_delivery')
            NOT NULL DEFAULT 'not_packing'
        `,
            'packaging_status on staff_sales'
        );

        await tryQuery(
            connection,
            `
            ALTER TABLE staff_sales MODIFY COLUMN packaging_status
            ENUM('not_packing', 'packing', 'packing_done', 'out_for_delivery', 'delivered', 'cancelled', 'returned')
            NOT NULL DEFAULT 'not_packing'
        `,
            'packaging_status enum values'
        );

        await connection.query(`
            CREATE TABLE IF NOT EXISTS staff_sale_status_history (
                id INT AUTO_INCREMENT PRIMARY KEY,
                sale_id INT NOT NULL,
                status ENUM('not_packing', 'packing', 'packing_done', 'out_for_delivery', 'delivered', 'cancelled', 'returned') NOT NULL,
                changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (sale_id) REFERENCES staff_sales(id) ON DELETE CASCADE,
                INDEX idx_sale_status_history_sale_id (sale_id)
            );
        `);

        await tryQuery(connection, 'ALTER TABLE staff_sale_status_history ADD COLUMN changed_by_type VARCHAR(20) NULL', 'who changed invoice status (type)');
        await tryQuery(connection, 'ALTER TABLE staff_sale_status_history ADD COLUMN changed_by_id INT NULL', 'who changed invoice status (id)');
        await tryQuery(connection, 'ALTER TABLE staff_sale_status_history ADD COLUMN remarks TEXT NULL', 'invoice status change remarks');

        await tryQuery(
            connection,
            `
            ALTER TABLE staff_sale_status_history MODIFY COLUMN status
            ENUM('not_packing', 'packing', 'packing_done', 'out_for_delivery', 'delivered', 'cancelled', 'returned')
            NOT NULL
        `,
            'staff_sale_status_history status enum values'
        );

        await connection.query(`
            INSERT INTO staff_sale_status_history (sale_id, status, changed_at)
            SELECT ss.id, ss.packaging_status, COALESCE(ss.created_at, CURRENT_TIMESTAMP)
            FROM staff_sales ss
            WHERE NOT EXISTS (
                SELECT 1 FROM staff_sale_status_history ssh WHERE ssh.sale_id = ss.id
            )
        `);

        await connection.query(`
            UPDATE staff_sales SET paid_amount = 0 WHERE paid_amount IS NULL
        `);

        await connection.query(`
            UPDATE staff_sales ss
            SET balance_amount = ss.price
            WHERE ss.balance_amount IS NULL
              AND ss.price > 0
              AND NOT EXISTS (SELECT 1 FROM sale_payments sp WHERE sp.sale_id = ss.id)
        `);

        await connection.query(`
            UPDATE staff_sales ss
            SET paid_amount = COALESCE((
                    SELECT SUM(sp.amount) FROM sale_payments sp
                    WHERE sp.sale_id = ss.id AND sp.payment_mode IN ('cash', 'upi', 'cheque')
                ), 0),
                balance_amount = GREATEST(0, ss.price + ss.bounce_charges - COALESCE((
                    SELECT SUM(sp.amount) FROM sale_payments sp
                    WHERE sp.sale_id = ss.id AND sp.payment_mode IN ('cash', 'upi', 'cheque')
                ), 0))
            WHERE EXISTS (SELECT 1 FROM sale_payments sp WHERE sp.sale_id = ss.id)
        `);

        // Older cancel flow reset delivery cancels to not_packing. Only restore the cancelled
        // state when cancellation is still the latest recorded status; a later Return entry
        // must not be overwritten every time the API starts.
        await connection.query(`
            UPDATE staff_sales ss
            SET packaging_status = 'cancelled',
                delivery_boy_id = NULL,
                vehicle_no = NULL,
                delivery_date = NULL
            WHERE ss.packaging_status IN ('not_packing', 'packing', 'packing_done')
              AND EXISTS (
                  SELECT 1 FROM staff_sale_status_history h
                  WHERE h.sale_id = ss.id
                    AND h.status = 'cancelled'
                    AND NOT EXISTS (
                        SELECT 1 FROM staff_sale_status_history newer
                        WHERE newer.sale_id = h.sale_id
                          AND (newer.changed_at > h.changed_at
                               OR (newer.changed_at = h.changed_at AND newer.id > h.id))
                    )
              )
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS order_cancellations (
                id INT AUTO_INCREMENT PRIMARY KEY,
                sale_id INT NULL,
                sale_item_id INT NULL,
                product_erp_id VARCHAR(100) NULL,
                outlet_name VARCHAR(255) NOT NULL,
                invoice_number VARCHAR(255) NOT NULL,
                product_name VARCHAR(255) NOT NULL,
                invoice_number VARCHAR(100) NOT NULL,
                batch_number VARCHAR(100) NOT NULL,
                product_size VARCHAR(100) NOT NULL,
                amount DECIMAL(10, 2) NOT NULL,
                reason VARCHAR(255) NULL,
                remarks TEXT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (sale_id) REFERENCES staff_sales(id) ON DELETE SET NULL
            );
        `);
        await tryQuery(connection, 'ALTER TABLE order_cancellations ADD COLUMN sale_item_id INT NULL', 'sale item on order cancellation');
        await tryQuery(connection, 'ALTER TABLE order_cancellations ADD COLUMN product_erp_id VARCHAR(100) NULL', 'product ERP on order cancellation');
        await tryQuery(connection, 'ALTER TABLE order_cancellations ADD COLUMN reason VARCHAR(255) NULL', 'order cancellation reason');
        await tryQuery(connection, 'ALTER TABLE order_cancellations ADD COLUMN remarks TEXT NULL', 'order cancellation remarks');
        await tryQuery(connection, 'ALTER TABLE order_cancellations ADD COLUMN product_qty DECIMAL(10, 2) NULL', 'order cancellation product qty');
        await tryQuery(connection, 'ALTER TABLE order_cancellations ADD COLUMN cancelled_by_type VARCHAR(20) NULL', 'who cancelled items (type)');
        await tryQuery(connection, 'ALTER TABLE order_cancellations ADD COLUMN cancelled_by_id INT NULL', 'who cancelled items (id)');
        await tryQuery(connection, 'ALTER TABLE order_cancellations ADD COLUMN cancellation_request_id INT NULL', 'approved cancellation request');

        // A Requisition Approval user asks for a below-target day (e.g. SIL under
        // Rs. 11,250) to be approved by Admin / a Below Target Approval user.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS requisition_target_requests (
                id INT AUTO_INCREMENT PRIMARY KEY,
                staff_id INT NOT NULL,
                company_id INT NOT NULL,
                request_date DATE NOT NULL,
                target_amount DECIMAL(12, 2) NOT NULL DEFAULT 0,
                achieved_amount DECIMAL(12, 2) NOT NULL DEFAULT 0,
                note TEXT NULL,
                status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
                requested_by_type VARCHAR(20) NULL,
                requested_by_id INT NULL,
                reviewed_by_type VARCHAR(20) NULL,
                reviewed_by_id INT NULL,
                review_note TEXT NULL,
                reviewed_at DATETIME NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_requisition_target_requests_day (staff_id, company_id, request_date),
                INDEX idx_requisition_target_requests_status (status, created_at)
            )
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS order_cancellation_requests (
                id INT AUTO_INCREMENT PRIMARY KEY,
                sale_id INT NOT NULL,
                sale_item_id INT NULL,
                product_erp_id VARCHAR(100) NULL,
                outlet_name VARCHAR(255) NOT NULL,
                invoice_number VARCHAR(255) NOT NULL,
                product_name VARCHAR(255) NOT NULL,
                product_qty DECIMAL(10,2) NOT NULL,
                amount DECIMAL(10,2) NOT NULL,
                reason VARCHAR(255) NOT NULL,
                remarks TEXT NULL,
                invoice_image_url TEXT NOT NULL,
                status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
                requested_by_id INT NULL,
                requested_by_name VARCHAR(255) NULL,
                reviewed_by_id INT NULL,
                reviewed_by_name VARCHAR(255) NULL,
                review_note TEXT NULL,
                reviewed_at TIMESTAMP NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (sale_id) REFERENCES staff_sales(id) ON DELETE CASCADE,
                INDEX idx_cancellation_requests_status (status, created_at)
            );
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS backdated_payment_requests (
                id INT AUTO_INCREMENT PRIMARY KEY,
                sale_id INT NOT NULL,
                payment_id INT NULL,
                action ENUM('add','edit') NOT NULL DEFAULT 'add',
                payment_date DATE NOT NULL,
                payment_mode VARCHAR(20) NOT NULL,
                amount DECIMAL(10,2) NOT NULL,
                invoice_number VARCHAR(255) NOT NULL,
                outlet_name VARCHAR(255) NULL,
                request_body TEXT NOT NULL,
                requester_user TEXT NULL,
                status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
                requested_by_id INT NULL,
                requested_by_name VARCHAR(255) NULL,
                reviewed_by_id INT NULL,
                reviewed_by_name VARCHAR(255) NULL,
                review_note TEXT NULL,
                reviewed_at TIMESTAMP NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (sale_id) REFERENCES staff_sales(id) ON DELETE CASCADE,
                INDEX idx_backdated_payment_requests_status (status, created_at)
            );
        `);
        console.log('backdated_payment_requests table verified');

        await connection.query(`
            CREATE TABLE IF NOT EXISTS packaging_sale_remarks (
                id INT AUTO_INCREMENT PRIMARY KEY,
                sale_id INT NOT NULL,
                remark_category VARCHAR(50) NOT NULL DEFAULT 'pending_item',
                issue_type VARCHAR(50) NOT NULL,
                item_name VARCHAR(255) NOT NULL,
                wrong_item VARCHAR(255) NULL,
                original_item VARCHAR(255) NULL,
                qty DECIMAL(10, 2) NOT NULL,
                amount DECIMAL(10, 2) NOT NULL,
                remarks TEXT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (sale_id) REFERENCES staff_sales(id) ON DELETE CASCADE,
                INDEX idx_packaging_sale_remarks_sale_id (sale_id)
            );
        `);
        await tryQuery(connection, 'ALTER TABLE packaging_sale_remarks ADD COLUMN wrong_item VARCHAR(255) NULL', 'packaging remark wrong item');
        await tryQuery(connection, 'ALTER TABLE packaging_sale_remarks ADD COLUMN original_item VARCHAR(255) NULL', 'packaging remark original item');

        await connection.query(`
            UPDATE staff_sales ss
            SET paid_amount = COALESCE((
                    SELECT SUM(sp.amount) FROM sale_payments sp
                    WHERE sp.sale_id = ss.id AND sp.payment_mode IN ('cash', 'upi', 'cheque')
                ), 0),
                balance_amount = GREATEST(0, ss.price + ss.bounce_charges - COALESCE((
                    SELECT SUM(oc.amount) FROM order_cancellations oc WHERE oc.sale_id = ss.id
                ), 0) - COALESCE((
                    SELECT SUM(sp.amount) FROM sale_payments sp
                    WHERE sp.sale_id = ss.id AND sp.payment_mode IN ('cash', 'upi', 'cheque')
                ), 0))
            WHERE EXISTS (SELECT 1 FROM order_cancellations oc WHERE oc.sale_id = ss.id)
        `);

        await connection.query(`
            UPDATE staff_sales
            SET balance_amount = 0
            WHERE packaging_status = 'cancelled' AND balance_amount <> 0
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS staff_sale_items (
                id INT AUTO_INCREMENT PRIMARY KEY,
                sale_id INT NOT NULL,
                product_erp_id VARCHAR(100) NOT NULL,
                product_name VARCHAR(255) NOT NULL,
                product_division VARCHAR(255) NULL,
                variant_name VARCHAR(255) NULL,
                qty DECIMAL(10, 2) NOT NULL DEFAULT 0,
                rate DECIMAL(10, 2) NOT NULL DEFAULT 0,
                line_total DECIMAL(12, 2) NOT NULL DEFAULT 0,
                sort_order INT NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (sale_id) REFERENCES staff_sales(id) ON DELETE CASCADE,
                INDEX idx_staff_sale_items_sale_id (sale_id)
            );
        `);

        // What each purchase invoice has added to stock, per item and MRP lot (MRP + batch +
        // expiry). Saving or editing the invoice changes stock only by the difference.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS purchase_stock_lots (
                id INT AUTO_INCREMENT PRIMARY KEY,
                dms_import_id INT NOT NULL,
                product_erp_id VARCHAR(100) NOT NULL,
                lot_key VARCHAR(255) NOT NULL,
                mrp DECIMAL(10, 2) NOT NULL DEFAULT 0,
                batch_number VARCHAR(100) NULL,
                mfg_date DATE NULL,
                expiry_date DATE NULL,
                received_date DATE NULL,
                pcs DECIMAL(14, 4) NOT NULL DEFAULT 0,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_purchase_stock_lot (dms_import_id, product_erp_id, lot_key),
                FOREIGN KEY (dms_import_id) REFERENCES dms_stock_imports(id) ON DELETE CASCADE
            );
        `);

        // The MRP lot a sale line was taken from (same item at several MRPs / batches).
        await tryQuery(connection, `ALTER TABLE staff_sale_items ADD COLUMN mrp DECIMAL(10, 2) NULL`, 'mrp on staff_sale_items');
        await tryQuery(connection, `ALTER TABLE staff_sale_items ADD COLUMN batch_number VARCHAR(100) NULL`, 'batch_number on staff_sale_items');
        await tryQuery(connection, `ALTER TABLE staff_sale_items ADD COLUMN expiry_date DATE NULL`, 'expiry_date on staff_sale_items');

        await connection.query(`
            CREATE TABLE IF NOT EXISTS taken_bills (
                id INT AUTO_INCREMENT PRIMARY KEY,
                payment_id INT NOT NULL,
                staff_id INT NOT NULL,
                taken_date DATE NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (payment_id) REFERENCES sale_payments(id) ON DELETE CASCADE,
                FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE
            );
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS chalan_sequence (
                id INT PRIMARY KEY,
                seq_value INT NOT NULL DEFAULT 0
            );
        `);
        await connection.query(`
            INSERT IGNORE INTO chalan_sequence (id, seq_value) VALUES (1, 0)
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS chalan_sales (
                id INT AUTO_INCREMENT PRIMARY KEY,
                chalan_code VARCHAR(20) NOT NULL UNIQUE,
                sale_date DATE NOT NULL,
                assignee_type ENUM('company_staff', 'delivery_boy') NOT NULL,
                staff_id INT NULL,
                delivery_boy_id INT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE SET NULL,
                FOREIGN KEY (delivery_boy_id) REFERENCES delivery_boys(id) ON DELETE SET NULL
            );
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS chalan_sale_items (
                id INT AUTO_INCREMENT PRIMARY KEY,
                chalan_sale_id INT NOT NULL,
                sr_no INT NOT NULL,
                item_name VARCHAR(255) NOT NULL,
                qty DECIMAL(10, 2) NOT NULL,
                mrp DECIMAL(10, 2) NOT NULL,
                FOREIGN KEY (chalan_sale_id) REFERENCES chalan_sales(id) ON DELETE CASCADE
            );
        `);

        await tryQuery(
            connection,
            `ALTER TABLE chalan_sale_items ADD COLUMN returned_qty DECIMAL(10, 2) NOT NULL DEFAULT 0`,
            'returned_qty on chalan_sale_items'
        );

        await tryQuery(
            connection,
            `ALTER TABLE chalan_sales ADD COLUMN packaging_status
             ENUM('not_packing', 'packing', 'packing_done', 'out_for_delivery', 'delivered', 'cancelled', 'returned')
             NOT NULL DEFAULT 'not_packing'`,
            'packaging_status on chalan_sales'
        );
        await tryQuery(
            connection,
            `ALTER TABLE chalan_sales ADD COLUMN packed_item_count INT NULL`,
            'packed_item_count on chalan_sales'
        );
        await tryQuery(
            connection,
            `ALTER TABLE chalan_sales ADD COLUMN box_count INT NULL`,
            'box_count on chalan_sales'
        );
        await tryQuery(
            connection,
            `ALTER TABLE chalan_sales ADD COLUMN packet_count INT NULL`,
            'packet_count on chalan_sales'
        );
        await tryQuery(
            connection,
            `ALTER TABLE chalan_sales ADD COLUMN vehicle_no VARCHAR(50) NULL`,
            'vehicle_no on chalan_sales'
        );
        await tryQuery(
            connection,
            `ALTER TABLE chalan_sales ADD COLUMN delivery_date DATE NULL`,
            'delivery_date on chalan_sales'
        );

        await connection.query(`
            CREATE TABLE IF NOT EXISTS chalan_sale_status_history (
                id INT AUTO_INCREMENT PRIMARY KEY,
                chalan_sale_id INT NOT NULL,
                status VARCHAR(32) NOT NULL,
                changed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (chalan_sale_id) REFERENCES chalan_sales(id) ON DELETE CASCADE
            );
        `);

        await tryQuery(
            connection,
            `ALTER TABLE taken_bills ADD COLUMN collector_type VARCHAR(32) NOT NULL DEFAULT 'company_staff'`,
            'collector_type on taken_bills'
        );
        await tryQuery(
            connection,
            `ALTER TABLE taken_bills ADD COLUMN delivery_boy_id INT NULL`,
            'delivery_boy_id on taken_bills'
        );
        await tryQuery(
            connection,
            `ALTER TABLE taken_bills MODIFY staff_id INT NULL`,
            'nullable staff_id on taken_bills'
        );
        await tryQuery(
            connection,
            `ALTER TABLE taken_bills
             ADD CONSTRAINT fk_taken_bills_delivery_boy
             FOREIGN KEY (delivery_boy_id) REFERENCES delivery_boys(id) ON DELETE SET NULL`,
            'fk_taken_bills_delivery_boy'
        );
        await tryQuery(
            connection,
            `ALTER TABLE taken_bills ADD COLUMN returned_at DATETIME NULL`,
            'returned_at on taken_bills'
        );
        await tryQuery(connection, `ALTER TABLE taken_bills ADD COLUMN taken_source ENUM('app', 'system') NULL`, 'source on taken_bills');
        // Staff app requests to take or return an Out Bill, waiting for office approval.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS taken_bill_requests (
                id INT AUTO_INCREMENT PRIMARY KEY,
                request_type VARCHAR(10) NOT NULL,
                sale_id INT NOT NULL,
                staff_id INT NOT NULL,
                status VARCHAR(20) NOT NULL DEFAULT 'pending',
                review_note VARCHAR(500) NULL,
                reviewed_by VARCHAR(255) NULL,
                reviewed_at DATETIME NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (sale_id) REFERENCES staff_sales(id) ON DELETE CASCADE,
                FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE,
                INDEX idx_taken_bill_requests_status (status),
                INDEX idx_taken_bill_requests_sale (sale_id, request_type, status),
                INDEX idx_taken_bill_requests_staff (staff_id, request_type, status)
            );
        `);
        await tryQuery(
            connection,
            `ALTER TABLE taken_bill_requests ADD COLUMN remarks VARCHAR(500) NULL`,
            'remarks on taken_bill_requests'
        );

        await tryQuery(
            connection,
            `ALTER TABLE chalan_sales ADD COLUMN returned_item_count INT NOT NULL DEFAULT 0`,
            'returned_item_count on chalan_sales'
        );
        await tryQuery(
            connection,
            `ALTER TABLE chalan_sales ADD COLUMN returned_packed_item_count INT NOT NULL DEFAULT 0`,
            'returned_packed_item_count on chalan_sales'
        );
        await tryQuery(
            connection,
            `ALTER TABLE chalan_sales ADD COLUMN returned_amount DECIMAL(12, 2) NOT NULL DEFAULT 0`,
            'returned_amount on chalan_sales'
        );

        await connection.query(`
            CREATE TABLE IF NOT EXISTS chalan_sale_returns (
                id INT AUTO_INCREMENT PRIMARY KEY,
                chalan_sale_id INT NOT NULL,
                return_type ENUM('full', 'partial') NOT NULL,
                return_item_count INT NOT NULL,
                return_packed_item_count INT NOT NULL,
                return_amount DECIMAL(12, 2) NOT NULL,
                return_date DATE NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (chalan_sale_id) REFERENCES chalan_sales(id) ON DELETE CASCADE
            );
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS chalan_sale_return_items (
                id INT AUTO_INCREMENT PRIMARY KEY,
                chalan_sale_return_id INT NOT NULL,
                chalan_sale_item_id INT NOT NULL,
                return_qty DECIMAL(10, 2) NOT NULL,
                FOREIGN KEY (chalan_sale_return_id) REFERENCES chalan_sale_returns(id) ON DELETE CASCADE,
                FOREIGN KEY (chalan_sale_item_id) REFERENCES chalan_sale_items(id) ON DELETE CASCADE
            );
        `);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS overdue_sale_permissions (
                id INT AUTO_INCREMENT PRIMARY KEY,
                staff_id INT NOT NULL,
                sale_date DATE NOT NULL,
                outlet_id INT NOT NULL,
                outlet_erp_id VARCHAR(50) NOT NULL,
                outlet_name VARCHAR(255) NULL,
                max_overdue_days INT NOT NULL,
                overdue_credit_ids TEXT NULL,
                overdue_details TEXT NULL,
                permission_note TEXT NULL,
                permitted_by_admin_id INT NULL,
                permitted_by_name VARCHAR(255) NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_overdue_sale_permissions_erp (outlet_erp_id),
                INDEX idx_overdue_sale_permissions_staff_date (staff_id, sale_date),
                FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE,
                FOREIGN KEY (outlet_id) REFERENCES staff_counters(id) ON DELETE CASCADE
            );
        `);
        console.log('overdue_sale_permissions table verified');

        await connection.query(`
            CREATE TABLE IF NOT EXISTS overdue_sale_requests (
                id INT AUTO_INCREMENT PRIMARY KEY,
                staff_id INT NOT NULL,
                sale_date DATE NOT NULL,
                outlet_id INT NOT NULL,
                outlet_erp_id VARCHAR(50) NOT NULL,
                outlet_name VARCHAR(255) NULL,
                max_overdue_days INT NOT NULL DEFAULT 0,
                overdue_details TEXT NULL,
                sales_summary TEXT NULL,
                sales_payload LONGTEXT NULL,
                request_note TEXT NOT NULL,
                requested_by_role VARCHAR(30) NOT NULL,
                requested_by_id INT NULL,
                requested_by_name VARCHAR(255) NULL,
                status ENUM('pending', 'approved', 'rejected', 'used') NOT NULL DEFAULT 'pending',
                reviewed_by_admin_id INT NULL,
                reviewed_by_name VARCHAR(255) NULL,
                review_note TEXT NULL,
                reviewed_at DATETIME NULL,
                used_at DATETIME NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX idx_overdue_sale_requests_status (status, created_at),
                INDEX idx_overdue_sale_requests_sale (staff_id, sale_date, outlet_id, status),
                FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE,
                FOREIGN KEY (outlet_id) REFERENCES staff_counters(id) ON DELETE CASCADE
            );
        `);
        await tryQuery(connection, `ALTER TABLE overdue_sale_requests ADD COLUMN sales_payload LONGTEXT NULL AFTER sales_summary`, 'Overdue request invoice details');
        // 1 = added by staff with the "7 days overdue" permission (reason given, no admin approval needed).
        await tryQuery(connection, `ALTER TABLE overdue_sale_requests ADD COLUMN self_approved TINYINT(1) NOT NULL DEFAULT 0`, 'Overdue sales allowed by 7-day permission');
        // 14+ days overdue: the outlet's marketing staff gives the reason and days to pay, then the
        // overdue amount decides who approves.
        await tryQuery(connection, `ALTER TABLE overdue_sale_requests MODIFY COLUMN status ENUM('awaiting_staff', 'pending', 'approved', 'rejected', 'used') NOT NULL DEFAULT 'pending'`, 'Overdue requests waiting for marketing staff');
        await tryQuery(connection, `ALTER TABLE overdue_sale_requests ADD COLUMN marketing_staff_id INT NULL`, 'Overdue request marketing staff');
        await tryQuery(connection, `ALTER TABLE overdue_sale_requests ADD COLUMN overdue_amount DECIMAL(12, 2) NULL`, 'Overdue request amount');
        await tryQuery(connection, `ALTER TABLE overdue_sale_requests ADD COLUMN approval_level VARCHAR(20) NULL`, 'Overdue request approval level');
        await tryQuery(connection, `ALTER TABLE overdue_sale_requests ADD COLUMN payment_days INT NULL`, 'Overdue request days to pay');
        await tryQuery(connection, `ALTER TABLE overdue_sale_requests ADD COLUMN staff_responded_at DATETIME NULL`, 'Overdue request staff response time');
        await tryQuery(connection, `ALTER TABLE overdue_sale_requests ADD INDEX idx_overdue_sale_requests_marketing (marketing_staff_id, status)`, 'Overdue request marketing staff index');
        // approval_level 'assigned' / 'assigned_add': reviewed by this Packaging Staff / Delivery Boy login instead of Admin.
        await tryQuery(connection, `ALTER TABLE overdue_sale_requests ADD COLUMN assigned_approver_id INT NULL`, 'Overdue request assigned approver');
        await tryQuery(connection, `ALTER TABLE overdue_sale_requests ADD COLUMN assigned_approver_name VARCHAR(150) NULL`, 'Overdue request assigned approver name');
        await tryQuery(connection, `ALTER TABLE overdue_sale_requests ADD INDEX idx_overdue_sale_requests_approver (assigned_approver_id, status)`, 'Overdue request assigned approver index');
        console.log('overdue_sale_requests table verified');

        // Add Sales users can bill only today's bit (outlets whose route day is today's weekday).
        // Billing an outlet from another day's bit needs admin approval for that staff + date + outlet.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS other_day_sale_requests (
                id INT AUTO_INCREMENT PRIMARY KEY,
                staff_id INT NOT NULL,
                sale_date DATE NOT NULL,
                outlet_id INT NOT NULL,
                outlet_erp_id VARCHAR(50) NULL,
                outlet_name VARCHAR(255) NULL,
                outlet_day VARCHAR(20) NULL,
                request_day VARCHAR(20) NULL,
                request_note TEXT NOT NULL,
                requested_by_role VARCHAR(30) NOT NULL,
                requested_by_id INT NULL,
                requested_by_name VARCHAR(255) NULL,
                status ENUM('pending', 'approved', 'rejected', 'used') NOT NULL DEFAULT 'pending',
                reviewed_by_admin_id INT NULL,
                reviewed_by_name VARCHAR(255) NULL,
                review_note TEXT NULL,
                reviewed_at DATETIME NULL,
                used_at DATETIME NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX idx_other_day_requests_status (status, created_at),
                INDEX idx_other_day_requests_sale (staff_id, sale_date, outlet_id, status),
                FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE,
                FOREIGN KEY (outlet_id) REFERENCES staff_counters(id) ON DELETE CASCADE
            );
        `);
        // 1 = billed on the user's own permission (other_day_own_permission): no admin approval,
        // saved straight as 'used' so admin can see it.
        await tryQuery(connection, `ALTER TABLE other_day_sale_requests ADD COLUMN own_permission TINYINT(1) NOT NULL DEFAULT 0 AFTER status`, 'own_permission on other_day_sale_requests');
        console.log('other_day_sale_requests table verified');

        // Moving bills to Suspense needs a reason and, for non-admin users, admin approval.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS suspense_requests (
                id INT AUTO_INCREMENT PRIMARY KEY,
                sale_ids TEXT NOT NULL,
                bills_summary LONGTEXT NULL,
                reason TEXT NOT NULL,
                status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
                requested_by_role VARCHAR(30) NOT NULL,
                requested_by_id INT NULL,
                requested_by_name VARCHAR(255) NULL,
                reviewed_by_admin_id INT NULL,
                reviewed_by_name VARCHAR(255) NULL,
                review_note TEXT NULL,
                reviewed_at DATETIME NULL,
                moved_ids TEXT NULL,
                skipped_ids TEXT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX idx_suspense_requests_status (status, created_at)
            );
        `);
        await tryQuery(connection, `ALTER TABLE staff_sales ADD COLUMN suspense_reason TEXT NULL`, 'suspense_reason on staff_sales');
        console.log('suspense_requests table verified');

        await connection.query(`
            CREATE TABLE IF NOT EXISTS outlet_expiry_list (
                id INT AUTO_INCREMENT PRIMARY KEY,
                company_id INT NOT NULL,
                staff_id INT NOT NULL,
                outlet_id INT NOT NULL,
                product_source ENUM('manual', 'fetched') NOT NULL DEFAULT 'manual',
                product_erp_id VARCHAR(100) NULL,
                product_name VARCHAR(255) NOT NULL,
                expiry_date DATE NOT NULL,
                qty DECIMAL(12, 2) NOT NULL DEFAULT 1.00,
                amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_outlet_expiry_date (expiry_date),
                INDEX idx_outlet_expiry_outlet (outlet_id),
                FOREIGN KEY (company_id) REFERENCES companies(id),
                FOREIGN KEY (seller_id) REFERENCES purchase_sellers(id),
                FOREIGN KEY (staff_id) REFERENCES staff(id),
                FOREIGN KEY (outlet_id) REFERENCES staff_counters(id) ON DELETE CASCADE
            );
        `);
        await tryQuery(connection, 'ALTER TABLE outlet_expiry_list ADD COLUMN seller_id INT NULL AFTER company_id', 'seller on outlet expiry list');
        await tryQuery(connection, 'ALTER TABLE outlet_expiry_list ADD COLUMN invoice_number VARCHAR(100) NULL', 'invoice on outlet expiry list');
        await tryQuery(connection, 'ALTER TABLE outlet_expiry_list ADD COLUMN batch_number VARCHAR(100) NULL', 'batch on outlet expiry list');
        await connection.query(`
            CREATE TABLE IF NOT EXISTS outlet_damage_list (
                id INT AUTO_INCREMENT PRIMARY KEY, company_id INT NOT NULL, seller_id INT NOT NULL,
                staff_id INT NOT NULL, outlet_id INT NOT NULL,
                product_source ENUM('manual','fetched') NOT NULL DEFAULT 'manual', product_erp_id VARCHAR(100) NULL,
                product_name VARCHAR(255) NOT NULL, invoice_number VARCHAR(100) NOT NULL,
                batch_number VARCHAR(100) NOT NULL, damage_description TEXT NOT NULL,
                qty DECIMAL(12,2) NOT NULL DEFAULT 1.00, amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, INDEX idx_damage_outlet (outlet_id),
                FOREIGN KEY (company_id) REFERENCES companies(id), FOREIGN KEY (seller_id) REFERENCES purchase_sellers(id),
                FOREIGN KEY (staff_id) REFERENCES staff(id), FOREIGN KEY (outlet_id) REFERENCES staff_counters(id) ON DELETE CASCADE
            );
        `);
        await tryQuery(connection, 'ALTER TABLE outlet_expiry_list ADD COLUMN qty DECIMAL(12, 2) NOT NULL DEFAULT 1.00', 'quantity on outlet expiry list');

        // Delivery boys can hand an out-for-delivery bill to another delivery boy from the app.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS delivery_transfers (
                id INT AUTO_INCREMENT PRIMARY KEY,
                sale_id INT NOT NULL,
                from_delivery_boy_id INT NOT NULL,
                to_delivery_boy_id INT NOT NULL,
                delivery_date DATE NULL,
                reason TEXT NULL,
                transferred_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_delivery_transfers_date (transferred_at),
                INDEX idx_delivery_transfers_sale (sale_id)
            );
        `);
        console.log('delivery_transfers table verified');
        // A delivery boy can also hand the bill to the order's own marketing staff (their
        // Deliveries screen in the app): to_staff_id is set and to_delivery_boy_id is empty.
        await tryQuery(connection, `ALTER TABLE delivery_transfers MODIFY to_delivery_boy_id INT NULL`, 'to_delivery_boy_id nullable on delivery_transfers');
        await tryQuery(connection, `ALTER TABLE delivery_transfers ADD COLUMN to_staff_id INT NULL AFTER to_delivery_boy_id`, 'to_staff_id on delivery_transfers');

        // After delivery a delivery boy can report extra material (photo, earns 1 star) or
        // less material (amount is taken off the bill at once and reviewed by the reviewer).
        // The packaging staff who packed the invoice gives the reason for every report.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS delivery_material_reports (
                id INT AUTO_INCREMENT PRIMARY KEY,
                sale_id INT NOT NULL,
                delivery_boy_id INT NOT NULL,
                report_type ENUM('extra', 'less') NOT NULL,
                photo_url VARCHAR(1024) NULL,
                amount DECIMAL(10, 2) NULL,
                remarks TEXT NULL,
                star_awarded TINYINT(1) NOT NULL DEFAULT 0,
                packed_by_id INT NULL,
                packer_reason TEXT NULL,
                packer_reason_at DATETIME NULL,
                cancellation_id INT NULL,
                review_status ENUM('not_required', 'pending', 'approved', 'rejected') NOT NULL DEFAULT 'not_required',
                review_remarks TEXT NULL,
                reviewed_by_type VARCHAR(20) NULL,
                reviewed_by_id INT NULL,
                reviewed_at DATETIME NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_material_reports_sale (sale_id),
                INDEX idx_material_reports_delivery_boy (delivery_boy_id),
                INDEX idx_material_reports_packer (packed_by_id),
                INDEX idx_material_reports_review (report_type, review_status),
                FOREIGN KEY (sale_id) REFERENCES staff_sales(id) ON DELETE CASCADE
            );
        `);
        console.log('delivery_material_reports table verified');
        // Extra material is reported as product name + quantity and is reviewed like less material.
        {
            const [productColumn] = await connection.query(
                `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'delivery_material_reports' AND COLUMN_NAME = 'product_name'`
            );
            if (!productColumn.length) {
                await connection.query('ALTER TABLE delivery_material_reports ADD COLUMN product_name VARCHAR(255) NULL');
                await connection.query('ALTER TABLE delivery_material_reports ADD COLUMN product_qty DECIMAL(10, 2) NULL');
                console.log('product_name / product_qty on delivery_material_reports');
            }
            // Extra / less reports carry the bill's front side and the signed back side.
            const [billPhotoColumn] = await connection.query(
                `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'delivery_material_reports' AND COLUMN_NAME = 'bill_front_photo_url'`
            );
            if (!billPhotoColumn.length) {
                await connection.query('ALTER TABLE delivery_material_reports ADD COLUMN bill_front_photo_url VARCHAR(1024) NULL');
                await connection.query('ALTER TABLE delivery_material_reports ADD COLUMN bill_back_photo_url VARCHAR(1024) NULL');
                console.log('bill_front_photo_url / bill_back_photo_url on delivery_material_reports');
            }
            // Ensure DEEP and SUNANDA BISWAS can review material reports on every startup,
            // including databases where the product columns were added by an earlier migration.
            await connection.query(
                `INSERT INTO delivery_user_permissions (delivery_boy_id, can_material_report_review)
                 SELECT d.id, 1 FROM delivery_boys d
                 WHERE UPPER(TRIM(d.name)) IN ('DEEP', 'SUNANDA BISWAS') AND d.is_active = 1
                 ON DUPLICATE KEY UPDATE can_material_report_review = 1`
            );
        }

        // Employee handover: a leaving employee's outlets (with their open credit), beats and
        // companies go to the new employee from the handover date. Bills keep their seller, and
        // staff_outlet_transfers tells reports who had an outlet before that date.
        await connection.query(`
            CREATE TABLE IF NOT EXISTS staff_handovers (
                id INT AUTO_INCREMENT PRIMARY KEY,
                from_staff_id INT NOT NULL,
                from_staff_name VARCHAR(255) NULL,
                to_staff_id INT NOT NULL,
                to_staff_name VARCHAR(255) NULL,
                handover_date DATE NOT NULL,
                outlet_count INT NOT NULL DEFAULT 0,
                location_count INT NOT NULL DEFAULT 0,
                open_credit_bills INT NOT NULL DEFAULT 0,
                open_credit_amount DECIMAL(12, 2) NOT NULL DEFAULT 0,
                deactivated_from_staff TINYINT(1) NOT NULL DEFAULT 0,
                remarks TEXT NULL,
                created_by_type VARCHAR(20) NULL,
                created_by_id INT NULL,
                created_by_name VARCHAR(255) NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_staff_handovers_from (from_staff_id),
                INDEX idx_staff_handovers_to (to_staff_id)
            );
        `);
        await connection.query(`
            CREATE TABLE IF NOT EXISTS staff_outlet_transfers (
                id INT AUTO_INCREMENT PRIMARY KEY,
                handover_id INT NULL,
                outlet_id INT NOT NULL,
                from_staff_id INT NOT NULL,
                to_staff_id INT NOT NULL,
                transfer_date DATE NOT NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_outlet_transfers_outlet_date (outlet_id, transfer_date),
                INDEX idx_outlet_transfers_handover (handover_id)
            );
        `);
        console.log('staff_handovers / staff_outlet_transfers tables verified');

        console.log('Database schema verified');
    } finally {
        await connection.end();
    }
}
