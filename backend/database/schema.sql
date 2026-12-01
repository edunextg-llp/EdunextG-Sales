-- ============================================================
-- Sales ERP - full database structure (all tables, no data)
-- Generated from the working sales_erp database on 2026-12-01.
-- Safe to run on an empty database: it never drops or deletes.
--
-- Usage:
--   CREATE DATABASE sales_erp CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
--   mysql -u root -p sales_erp < backend/database/schema.sql
-- ============================================================

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `admins` (
  `id` int NOT NULL AUTO_INCREMENT,
  `username` varchar(255) NOT NULL,
  `email` varchar(255) NOT NULL,
  `password` varchar(255) NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `token_version` int NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `username` (`username`),
  UNIQUE KEY `email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `app_settings` (
  `setting_key` varchar(64) NOT NULL,
  `setting_value` varchar(1000) DEFAULT NULL,
  `updated_by` varchar(255) DEFAULT NULL,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`setting_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `areas` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `holiday_day` varchar(100) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `backdated_payment_requests` (
  `id` int NOT NULL AUTO_INCREMENT,
  `sale_id` int NOT NULL,
  `payment_id` int DEFAULT NULL,
  `action` enum('add','edit') NOT NULL DEFAULT 'add',
  `payment_date` date NOT NULL,
  `payment_mode` varchar(20) NOT NULL,
  `amount` decimal(10,2) NOT NULL,
  `invoice_number` varchar(255) NOT NULL,
  `outlet_name` varchar(255) DEFAULT NULL,
  `request_body` text NOT NULL,
  `requester_user` text,
  `status` enum('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  `requested_by_id` int DEFAULT NULL,
  `requested_by_name` varchar(255) DEFAULT NULL,
  `reviewed_by_id` int DEFAULT NULL,
  `reviewed_by_name` varchar(255) DEFAULT NULL,
  `review_note` text,
  `reviewed_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `sale_id` (`sale_id`),
  KEY `idx_backdated_payment_requests_status` (`status`,`created_at`),
  CONSTRAINT `backdated_payment_requests_ibfk_1` FOREIGN KEY (`sale_id`) REFERENCES `staff_sales` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `bank_deposits` (
  `id` int NOT NULL AUTO_INCREMENT,
  `deposit_date` date NOT NULL,
  `bank_name` varchar(255) NOT NULL,
  `branch_name` varchar(255) NOT NULL,
  `bank_account_no` varchar(100) NOT NULL,
  `store_name` varchar(255) NOT NULL,
  `deposit_mode` enum('cash','cheque','upi') NOT NULL,
  `amount` decimal(10,2) NOT NULL DEFAULT '0.00',
  `cheque_no` varchar(100) DEFAULT NULL,
  `cash_details` text,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `account_name` varchar(255) DEFAULT NULL,
  `ifsc_code` varchar(50) DEFAULT NULL,
  `cheque_date` date DEFAULT NULL,
  `depositor_name` varchar(255) DEFAULT NULL,
  `deposit_ref_no` varchar(20) DEFAULT NULL,
  `company_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `deposit_ref_no` (`deposit_ref_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `bit_mail_log` (
  `id` int NOT NULL AUTO_INCREMENT,
  `mail_date` date NOT NULL,
  `staff_id` int NOT NULL,
  `bit_name` varchar(255) NOT NULL,
  `to_email` varchar(255) DEFAULT NULL,
  `cc_emails` text,
  `status` enum('sent','failed','skipped') NOT NULL,
  `message` text,
  `credits_count` int NOT NULL DEFAULT '0',
  `total_balance` decimal(14,2) NOT NULL DEFAULT '0.00',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_bit_mail` (`mail_date`,`staff_id`,`bit_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `chalan_sale_items` (
  `id` int NOT NULL AUTO_INCREMENT,
  `chalan_sale_id` int NOT NULL,
  `sr_no` int NOT NULL,
  `item_name` varchar(255) NOT NULL,
  `qty` decimal(10,2) NOT NULL,
  `mrp` decimal(10,2) NOT NULL,
  `returned_qty` decimal(10,2) NOT NULL DEFAULT '0.00',
  PRIMARY KEY (`id`),
  KEY `chalan_sale_id` (`chalan_sale_id`),
  CONSTRAINT `chalan_sale_items_ibfk_1` FOREIGN KEY (`chalan_sale_id`) REFERENCES `chalan_sales` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `chalan_sale_return_items` (
  `id` int NOT NULL AUTO_INCREMENT,
  `chalan_sale_return_id` int NOT NULL,
  `chalan_sale_item_id` int NOT NULL,
  `return_qty` decimal(10,2) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `chalan_sale_return_id` (`chalan_sale_return_id`),
  KEY `chalan_sale_item_id` (`chalan_sale_item_id`),
  CONSTRAINT `chalan_sale_return_items_ibfk_1` FOREIGN KEY (`chalan_sale_return_id`) REFERENCES `chalan_sale_returns` (`id`) ON DELETE CASCADE,
  CONSTRAINT `chalan_sale_return_items_ibfk_2` FOREIGN KEY (`chalan_sale_item_id`) REFERENCES `chalan_sale_items` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `chalan_sale_returns` (
  `id` int NOT NULL AUTO_INCREMENT,
  `chalan_sale_id` int NOT NULL,
  `return_type` enum('full','partial') NOT NULL,
  `return_item_count` int NOT NULL,
  `return_packed_item_count` int NOT NULL,
  `return_amount` decimal(12,2) NOT NULL,
  `return_date` date NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `chalan_sale_id` (`chalan_sale_id`),
  CONSTRAINT `chalan_sale_returns_ibfk_1` FOREIGN KEY (`chalan_sale_id`) REFERENCES `chalan_sales` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `chalan_sale_status_history` (
  `id` int NOT NULL AUTO_INCREMENT,
  `chalan_sale_id` int NOT NULL,
  `status` varchar(32) NOT NULL,
  `changed_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `chalan_sale_id` (`chalan_sale_id`),
  CONSTRAINT `chalan_sale_status_history_ibfk_1` FOREIGN KEY (`chalan_sale_id`) REFERENCES `chalan_sales` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `chalan_sales` (
  `id` int NOT NULL AUTO_INCREMENT,
  `chalan_code` varchar(20) NOT NULL,
  `sale_date` date NOT NULL,
  `assignee_type` enum('company_staff','delivery_boy') NOT NULL,
  `staff_id` int DEFAULT NULL,
  `delivery_boy_id` int DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `packaging_status` enum('not_packing','packing','packing_done','out_for_delivery','delivered','cancelled','returned') NOT NULL DEFAULT 'not_packing',
  `packed_item_count` int DEFAULT NULL,
  `box_count` int DEFAULT NULL,
  `packet_count` int DEFAULT NULL,
  `vehicle_no` varchar(50) DEFAULT NULL,
  `delivery_date` date DEFAULT NULL,
  `returned_item_count` int NOT NULL DEFAULT '0',
  `returned_packed_item_count` int NOT NULL DEFAULT '0',
  `returned_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
  PRIMARY KEY (`id`),
  UNIQUE KEY `chalan_code` (`chalan_code`),
  KEY `staff_id` (`staff_id`),
  KEY `delivery_boy_id` (`delivery_boy_id`),
  CONSTRAINT `chalan_sales_ibfk_1` FOREIGN KEY (`staff_id`) REFERENCES `staff` (`id`) ON DELETE SET NULL,
  CONSTRAINT `chalan_sales_ibfk_2` FOREIGN KEY (`delivery_boy_id`) REFERENCES `delivery_boys` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `chalan_sequence` (
  `id` int NOT NULL,
  `seq_value` int NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `companies` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(255) NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `type` enum('distributor','cnf') DEFAULT NULL,
  `about` text,
  `code` varchar(20) DEFAULT NULL,
  `daily_requisition_target` decimal(12,2) DEFAULT NULL,
  `creates_sale_bill` tinyint(1) NOT NULL DEFAULT '1',
  `delivery_terms_html` text,
  `declaration_html` text,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`),
  UNIQUE KEY `code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `company_emails` (
  `id` int NOT NULL AUTO_INCREMENT,
  `company_id` int NOT NULL,
  `email` varchar(255) NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_company_email` (`company_id`,`email`),
  CONSTRAINT `company_emails_ibfk_1` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `company_item_sequence` (
  `company_id` int NOT NULL,
  `seq_value` int NOT NULL DEFAULT '0',
  PRIMARY KEY (`company_id`),
  CONSTRAINT `company_item_sequence_ibfk_1` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `company_sequence` (
  `id` int NOT NULL,
  `seq_value` int NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `credit_payment_remarks` (
  `id` int NOT NULL AUTO_INCREMENT,
  `payment_id` int NOT NULL,
  `remark_date` date NOT NULL,
  `remarks` text NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_credit_payment_remarks_payment_id` (`payment_id`),
  CONSTRAINT `credit_payment_remarks_ibfk_1` FOREIGN KEY (`payment_id`) REFERENCES `sale_payments` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `current_stock_imports` (
  `id` int NOT NULL AUTO_INCREMENT,
  `dms_import_id` int NOT NULL,
  `file_name` varchar(255) NOT NULL,
  `row_count` int NOT NULL DEFAULT '0',
  `total_cases` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_loose_pcs` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_pieces` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_value` decimal(14,2) NOT NULL DEFAULT '0.00',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_current_stock_imports_dms_import_id` (`dms_import_id`),
  CONSTRAINT `current_stock_imports_ibfk_1` FOREIGN KEY (`dms_import_id`) REFERENCES `dms_stock_imports` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `current_stock_items` (
  `id` int NOT NULL AUTO_INCREMENT,
  `import_id` int NOT NULL,
  `product_erp_id` varchar(100) DEFAULT NULL,
  `product_name` varchar(255) DEFAULT NULL,
  `product_division` varchar(100) DEFAULT NULL,
  `variant_name` varchar(100) DEFAULT NULL,
  `pcs_per_box` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `current_stock_in_case` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `current_stock_in_pcs` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_current_stock_in_pcs` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `price_per_piece` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `mrp` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_value` decimal(14,2) NOT NULL DEFAULT '0.00',
  `raw_data` json DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_current_stock_items_import_id` (`import_id`),
  KEY `idx_current_stock_items_product_erp_id` (`product_erp_id`),
  CONSTRAINT `current_stock_items_ibfk_1` FOREIGN KEY (`import_id`) REFERENCES `current_stock_imports` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `delivery_boy_collections` (
  `id` int NOT NULL AUTO_INCREMENT,
  `sale_id` int NOT NULL,
  `delivery_boy_id` int DEFAULT NULL,
  `payment_mode` enum('cash','upi','credit','cheque') NOT NULL,
  `amount` decimal(10,2) NOT NULL DEFAULT '0.00',
  `cash_details` json DEFAULT NULL,
  `reference_no` varchar(100) DEFAULT NULL,
  `reference_date` date DEFAULT NULL,
  `credit_days` int DEFAULT NULL,
  `remarks` text,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `sale_payment_id` int DEFAULT NULL,
  `settled_at` datetime DEFAULT NULL,
  `collection_source` varchar(20) DEFAULT NULL,
  `staff_id` int DEFAULT NULL,
  `collector_type` varchar(20) NOT NULL DEFAULT 'delivery_boy',
  `final_submitted_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_delivery_boy_collections_delivery_boy_id` (`delivery_boy_id`),
  KEY `idx_delivery_boy_collections_sale_delivery` (`sale_id`,`delivery_boy_id`),
  KEY `idx_delivery_boy_collections_staff` (`staff_id`),
  CONSTRAINT `delivery_boy_collections_ibfk_1` FOREIGN KEY (`sale_id`) REFERENCES `staff_sales` (`id`) ON DELETE CASCADE,
  CONSTRAINT `delivery_boy_collections_ibfk_2` FOREIGN KEY (`delivery_boy_id`) REFERENCES `delivery_boys` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_delivery_boy_collections_staff` FOREIGN KEY (`staff_id`) REFERENCES `staff` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `delivery_boy_companies` (
  `delivery_boy_id` int NOT NULL,
  `company_id` int NOT NULL,
  PRIMARY KEY (`delivery_boy_id`,`company_id`),
  KEY `company_id` (`company_id`),
  CONSTRAINT `delivery_boy_companies_ibfk_1` FOREIGN KEY (`delivery_boy_id`) REFERENCES `delivery_boys` (`id`) ON DELETE CASCADE,
  CONSTRAINT `delivery_boy_companies_ibfk_2` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `delivery_boys` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(255) NOT NULL,
  `contact_no` varchar(20) NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `company_id` int DEFAULT NULL,
  `delivery_login_id` varchar(20) DEFAULT NULL,
  `delivery_passcode` text,
  `delivery_passcode_hash` varchar(255) DEFAULT NULL,
  `role` enum('delivery_boy','packaging_staff') NOT NULL DEFAULT 'delivery_boy',
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `aadhar_no` varchar(20) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `delivery_login_id` (`delivery_login_id`),
  KEY `fk_delivery_boys_company` (`company_id`),
  CONSTRAINT `fk_delivery_boys_company` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `delivery_material_reports` (
  `id` int NOT NULL AUTO_INCREMENT,
  `sale_id` int NOT NULL,
  `delivery_boy_id` int NOT NULL,
  `report_type` enum('extra','less') NOT NULL,
  `photo_url` varchar(1024) DEFAULT NULL,
  `amount` decimal(10,2) DEFAULT NULL,
  `remarks` text,
  `star_awarded` tinyint(1) NOT NULL DEFAULT '0',
  `packed_by_id` int DEFAULT NULL,
  `packer_reason` text,
  `packer_reason_at` datetime DEFAULT NULL,
  `cancellation_id` int DEFAULT NULL,
  `review_status` enum('not_required','pending','approved','rejected') NOT NULL DEFAULT 'not_required',
  `review_remarks` text,
  `reviewed_by_type` varchar(20) DEFAULT NULL,
  `reviewed_by_id` int DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `product_name` varchar(255) DEFAULT NULL,
  `product_qty` decimal(10,2) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_material_reports_sale` (`sale_id`),
  KEY `idx_material_reports_delivery_boy` (`delivery_boy_id`),
  KEY `idx_material_reports_packer` (`packed_by_id`),
  KEY `idx_material_reports_review` (`report_type`,`review_status`),
  CONSTRAINT `delivery_material_reports_ibfk_1` FOREIGN KEY (`sale_id`) REFERENCES `staff_sales` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `delivery_transfers` (
  `id` int NOT NULL AUTO_INCREMENT,
  `sale_id` int NOT NULL,
  `from_delivery_boy_id` int NOT NULL,
  `to_delivery_boy_id` int DEFAULT NULL,
  `to_staff_id` int DEFAULT NULL,
  `delivery_date` date DEFAULT NULL,
  `reason` text,
  `transferred_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_delivery_transfers_date` (`transferred_at`),
  KEY `idx_delivery_transfers_sale` (`sale_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `delivery_user_permissions` (
  `delivery_boy_id` int NOT NULL,
  `can_dashboard` tinyint(1) NOT NULL DEFAULT '0',
  `can_dms` tinyint(1) NOT NULL DEFAULT '0',
  `can_add_seller` tinyint(1) NOT NULL DEFAULT '0',
  `can_add_item` tinyint(1) NOT NULL DEFAULT '0',
  `can_item_list` tinyint(1) NOT NULL DEFAULT '0',
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `can_update_payment` tinyint(1) NOT NULL DEFAULT '0',
  `can_bank_deposit` tinyint(1) NOT NULL DEFAULT '0',
  `can_add_outlet` tinyint(1) NOT NULL DEFAULT '0',
  `can_add_sales` tinyint(1) NOT NULL DEFAULT '0',
  `can_out_bill` tinyint(1) NOT NULL DEFAULT '0',
  `can_location_assignments` tinyint(1) NOT NULL DEFAULT '0',
  `can_packaging` tinyint(1) NOT NULL DEFAULT '0',
  `can_delivery` tinyint(1) NOT NULL DEFAULT '0',
  `can_delivered` tinyint(1) NOT NULL DEFAULT '0',
  `can_create_staff` tinyint(1) NOT NULL DEFAULT '0',
  `can_requisition_approval` tinyint(1) NOT NULL DEFAULT '0',
  `can_chalan_add_sales` tinyint(1) NOT NULL DEFAULT '0',
  `can_chalan_packaging` tinyint(1) NOT NULL DEFAULT '0',
  `can_chalan_delivery` tinyint(1) NOT NULL DEFAULT '0',
  `can_chalan_delivered` tinyint(1) NOT NULL DEFAULT '0',
  `can_chalan_return` tinyint(1) NOT NULL DEFAULT '0',
  `can_invoice_lookup` tinyint(1) NOT NULL DEFAULT '0',
  `can_purchase_history` tinyint(1) NOT NULL DEFAULT '0',
  `can_physical_stock` tinyint(1) NOT NULL DEFAULT '0',
  `can_current_stock` tinyint(1) NOT NULL DEFAULT '0',
  `can_expiry_items` tinyint(1) NOT NULL DEFAULT '0',
  `can_expiry_list` tinyint(1) NOT NULL DEFAULT '0',
  `can_damage_list` tinyint(1) NOT NULL DEFAULT '0',
  `can_purchase` tinyint(1) NOT NULL DEFAULT '0',
  `can_db_collection` tinyint(1) NOT NULL DEFAULT '0',
  `can_delivery_report` tinyint(1) NOT NULL DEFAULT '0',
  `can_credits` tinyint(1) NOT NULL DEFAULT '0',
  `can_overdue_7_days` tinyint(1) NOT NULL DEFAULT '0',
  `can_requisition_target_approval` tinyint(1) NOT NULL DEFAULT '0',
  `can_overdue_approval` tinyint(1) NOT NULL DEFAULT '0',
  `can_material_report_review` tinyint(1) NOT NULL DEFAULT '0',
  `can_overdue_own_permission` tinyint(1) NOT NULL DEFAULT '0',
  `can_seller_ledger` tinyint(1) NOT NULL DEFAULT '0',
  `can_other_day_own_permission` tinyint(1) NOT NULL DEFAULT '0',
  `can_other_day_approval` tinyint(1) NOT NULL DEFAULT '0',
  `overdue_from_days` int DEFAULT NULL,
  `overdue_to_days` int DEFAULT NULL,
  `approver_from_days` int DEFAULT NULL,
  `approver_to_days` int DEFAULT NULL,
  `approver_max_amount` decimal(12,2) DEFAULT NULL,
  `approver_delivery_boy_id` int DEFAULT NULL,
  `can_create_sales` tinyint(1) NOT NULL DEFAULT '0',
  `can_distributor_orders` tinyint(1) NOT NULL DEFAULT '0',
  `can_add_distributor` tinyint(1) NOT NULL DEFAULT '0',
  `can_product_cancellation` tinyint(1) NOT NULL DEFAULT '0',
  `can_upload_invoice` tinyint(1) NOT NULL DEFAULT '0',
  PRIMARY KEY (`delivery_boy_id`),
  CONSTRAINT `delivery_user_permissions_ibfk_1` FOREIGN KEY (`delivery_boy_id`) REFERENCES `delivery_boys` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `distributor_areas` (
  `id` int NOT NULL AUTO_INCREMENT,
  `distributor_id` int NOT NULL,
  `name` varchar(120) NOT NULL,
  `name_key` varchar(120) NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_distributor_area_name` (`distributor_id`,`name_key`),
  CONSTRAINT `distributor_areas_ibfk_1` FOREIGN KEY (`distributor_id`) REFERENCES `distributors` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `distributor_delivery_boys` (
  `id` int NOT NULL AUTO_INCREMENT,
  `distributor_id` int NOT NULL,
  `name` varchar(120) NOT NULL,
  `phone` varchar(15) NOT NULL,
  `vehicle_no` varchar(30) DEFAULT NULL,
  `area` varchar(120) DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_distributor_delivery_boy_phone` (`distributor_id`,`phone`),
  CONSTRAINT `distributor_delivery_boys_ibfk_1` FOREIGN KEY (`distributor_id`) REFERENCES `distributors` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `distributor_order_items` (
  `id` int NOT NULL AUTO_INCREMENT,
  `order_id` int NOT NULL,
  `product_erp_id` varchar(100) NOT NULL,
  `product_name` varchar(255) DEFAULT NULL,
  `variant_name` varchar(255) DEFAULT NULL,
  `qty` decimal(14,2) NOT NULL DEFAULT '0.00',
  `is_free` tinyint(1) NOT NULL DEFAULT '0',
  `free_for_erp_id` varchar(100) DEFAULT NULL,
  `free_note` varchar(255) DEFAULT NULL,
  `sort_order` int NOT NULL DEFAULT '0',
  `scheme_buy_qty` int DEFAULT NULL,
  `scheme_free_qty` int DEFAULT NULL,
  `rate_before_gst` decimal(14,4) DEFAULT NULL,
  `gst_percent` decimal(5,2) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_distributor_order_items_order` (`order_id`),
  CONSTRAINT `distributor_order_items_ibfk_1` FOREIGN KEY (`order_id`) REFERENCES `distributor_orders` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `distributor_orders` (
  `id` int NOT NULL AUTO_INCREMENT,
  `order_number` varchar(20) DEFAULT NULL,
  `distributor_id` int NOT NULL,
  `company_id` int NOT NULL,
  `status` enum('pending','approved','rejected','cancelled','billed') NOT NULL DEFAULT 'pending',
  `price_type` enum('retail','wholesale','mrp') NOT NULL DEFAULT 'wholesale',
  `requisition_number` varchar(20) DEFAULT NULL,
  `item_count` int NOT NULL DEFAULT '0',
  `total_qty` decimal(14,2) NOT NULL DEFAULT '0.00',
  `remarks` varchar(1000) DEFAULT NULL,
  `reject_reason` varchar(500) DEFAULT NULL,
  `reviewed_by_name` varchar(255) DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `dms_sale_id` int DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_distributor_orders_requisition` (`requisition_number`),
  UNIQUE KEY `uq_distributor_orders_number` (`order_number`),
  KEY `idx_distributor_orders_status` (`status`,`company_id`),
  KEY `idx_distributor_orders_distributor` (`distributor_id`),
  KEY `company_id` (`company_id`),
  CONSTRAINT `distributor_orders_ibfk_1` FOREIGN KEY (`distributor_id`) REFERENCES `distributors` (`id`) ON DELETE CASCADE,
  CONSTRAINT `distributor_orders_ibfk_2` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `distributor_outlets` (
  `id` int NOT NULL AUTO_INCREMENT,
  `distributor_id` int NOT NULL,
  `outlet_code` varchar(20) DEFAULT NULL,
  `outlet_name` varchar(255) NOT NULL,
  `owner_name` varchar(120) DEFAULT NULL,
  `contact_number` varchar(15) NOT NULL,
  `whatsapp_number` varchar(15) DEFAULT NULL,
  `area_id` int DEFAULT NULL,
  `area` varchar(120) DEFAULT NULL,
  `address` varchar(500) DEFAULT NULL,
  `pin_code` varchar(10) DEFAULT NULL,
  `district` varchar(120) DEFAULT NULL,
  `state` varchar(80) DEFAULT 'West Bengal',
  `has_gst` tinyint(1) NOT NULL DEFAULT '0',
  `gstin` varchar(20) DEFAULT NULL,
  `google_location` varchar(500) DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_distributor_outlet_phone` (`distributor_id`,`contact_number`),
  UNIQUE KEY `uq_distributor_outlet_code` (`outlet_code`),
  KEY `idx_distributor_outlets_distributor` (`distributor_id`,`is_active`),
  KEY `idx_distributor_outlets_area` (`area_id`),
  CONSTRAINT `distributor_outlets_ibfk_1` FOREIGN KEY (`distributor_id`) REFERENCES `distributors` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `distributors` (
  `id` int NOT NULL AUTO_INCREMENT,
  `seller_type` enum('distributor','cnf') NOT NULL DEFAULT 'distributor',
  `login_id` varchar(30) DEFAULT NULL,
  `distributor_name` varchar(255) NOT NULL,
  `contact_person` varchar(255) DEFAULT NULL,
  `contact_no` varchar(20) NOT NULL,
  `email` varchar(255) DEFAULT NULL,
  `company_id` int DEFAULT NULL,
  `address` text,
  `city` varchar(100) DEFAULT NULL,
  `district` varchar(100) DEFAULT NULL,
  `state` varchar(100) DEFAULT NULL,
  `pin_code` varchar(10) DEFAULT NULL,
  `has_gst` tinyint(1) NOT NULL DEFAULT '0',
  `gstin` varchar(20) DEFAULT NULL,
  `password_hash` varchar(255) DEFAULT NULL,
  `password_encrypted` text,
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `created_by_name` varchar(255) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `has_godown` tinyint(1) DEFAULT NULL,
  `godown_same_as_office` tinyint(1) NOT NULL DEFAULT '0',
  `godown_address` text,
  `godown_city` varchar(100) DEFAULT NULL,
  `godown_district` varchar(100) DEFAULT NULL,
  `godown_state` varchar(100) DEFAULT NULL,
  `godown_pin_code` varchar(10) DEFAULT NULL,
  `godown_contact_person` varchar(255) DEFAULT NULL,
  `godown_contact_no` varchar(20) DEFAULT NULL,
  `fssai_number` varchar(14) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_distributor_login_id` (`login_id`),
  KEY `company_id` (`company_id`),
  CONSTRAINT `distributors_ibfk_1` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `dms_sale_drafts` (
  `id` int NOT NULL AUTO_INCREMENT,
  `owner_role` varchar(32) NOT NULL,
  `owner_id` int NOT NULL,
  `company_id` int NOT NULL,
  `buyer_name` varchar(255) NOT NULL,
  `invoice_number` varchar(50) DEFAULT NULL,
  `sale_date` date NOT NULL,
  `payload` json NOT NULL,
  `revision` int NOT NULL DEFAULT '1',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `client_key` char(32) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_dms_sale_draft_client` (`owner_role`,`owner_id`,`client_key`),
  KEY `idx_dms_sale_drafts_owner` (`owner_role`,`owner_id`,`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `dms_sale_items` (
  `id` int NOT NULL AUTO_INCREMENT,
  `sale_id` int NOT NULL,
  `product_erp_id` varchar(100) NOT NULL,
  `item_code` varchar(30) DEFAULT NULL,
  `product_name` varchar(255) DEFAULT NULL,
  `variant_name` varchar(255) DEFAULT NULL,
  `hsn_code` varchar(20) DEFAULT NULL,
  `mrp` decimal(10,2) DEFAULT NULL,
  `batch_number` varchar(100) DEFAULT NULL,
  `expiry_date` date DEFAULT NULL,
  `qty` decimal(14,2) NOT NULL DEFAULT '0.00',
  `rate` decimal(12,2) NOT NULL DEFAULT '0.00',
  `gst_percent` decimal(5,2) NOT NULL DEFAULT '5.00',
  `taxable_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `gst_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `is_free` tinyint(1) NOT NULL DEFAULT '0',
  `free_note` varchar(255) DEFAULT NULL,
  `sort_order` int NOT NULL DEFAULT '0',
  `rate_before_gst` decimal(14,4) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_dms_sale_items_sale` (`sale_id`),
  CONSTRAINT `dms_sale_items_ibfk_1` FOREIGN KEY (`sale_id`) REFERENCES `dms_sales` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `dms_sale_payments` (
  `id` int NOT NULL AUTO_INCREMENT,
  `sale_id` int NOT NULL,
  `payment_date` date NOT NULL,
  `amount` decimal(14,2) NOT NULL,
  `payment_mode` varchar(20) NOT NULL DEFAULT 'cash',
  `reference` varchar(255) DEFAULT NULL,
  `created_by_name` varchar(255) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_dms_sale_payments_sale` (`sale_id`),
  CONSTRAINT `dms_sale_payments_ibfk_1` FOREIGN KEY (`sale_id`) REFERENCES `dms_sales` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `dms_sales` (
  `id` int NOT NULL AUTO_INCREMENT,
  `invoice_number` varchar(50) NOT NULL,
  `sale_date` date NOT NULL,
  `company_id` int NOT NULL,
  `buyer_type` enum('distributor','outlet') NOT NULL,
  `distributor_id` int DEFAULT NULL,
  `outlet_id` int DEFAULT NULL,
  `buyer_name` varchar(255) NOT NULL,
  `buyer_code` varchar(50) DEFAULT NULL,
  `buyer_contact` varchar(30) DEFAULT NULL,
  `buyer_address` text,
  `buyer_gstin` varchar(20) DEFAULT NULL,
  `item_count` int NOT NULL DEFAULT '0',
  `total_qty` decimal(14,2) NOT NULL DEFAULT '0.00',
  `taxable_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `gst_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `round_off` decimal(8,2) NOT NULL DEFAULT '0.00',
  `total_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `paid_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `balance_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `remarks` varchar(1000) DEFAULT NULL,
  `status` enum('active','cancelled') NOT NULL DEFAULT 'active',
  `cancel_reason` varchar(500) DEFAULT NULL,
  `created_by_name` varchar(255) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `edit_revision` int NOT NULL DEFAULT '0',
  `delivery_terms_html` text,
  `declaration_html` text,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_dms_sales_invoice` (`company_id`,`invoice_number`),
  KEY `idx_dms_sales_buyer` (`buyer_type`,`distributor_id`,`outlet_id`),
  CONSTRAINT `dms_sales_ibfk_1` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `dms_stock_imports` (
  `id` int NOT NULL AUTO_INCREMENT,
  `entry_code` varchar(40) DEFAULT NULL,
  `invoice_number` varchar(100) DEFAULT NULL,
  `file_name` varchar(255) NOT NULL,
  `company_id` int DEFAULT NULL,
  `seller_id` int DEFAULT NULL,
  `row_count` int NOT NULL DEFAULT '0',
  `total_purchase_units` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_purchase_value` decimal(14,2) NOT NULL DEFAULT '0.00',
  `total_invoiced_units` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_invoiced_value` decimal(14,2) NOT NULL DEFAULT '0.00',
  `total_closing_units` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_closing_value` decimal(14,2) NOT NULL DEFAULT '0.00',
  `total_in_transit_units` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_in_transit_value` decimal(14,2) NOT NULL DEFAULT '0.00',
  `total_pieces` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_value` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `upload_date` date DEFAULT NULL,
  `total_stock_cases` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_stock_pcs` decimal(14,4) NOT NULL DEFAULT '0.0000',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_dms_stock_imports_entry_code` (`entry_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `dms_stock_items` (
  `id` int NOT NULL AUTO_INCREMENT,
  `import_id` int NOT NULL,
  `product_erp_id` varchar(100) DEFAULT NULL,
  `product_name` varchar(255) DEFAULT NULL,
  `product_division` varchar(100) DEFAULT NULL,
  `variant_name` varchar(100) DEFAULT NULL,
  `total_purchases_in_stock_unit` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `purchases_in_stock_value` decimal(14,2) NOT NULL DEFAULT '0.00',
  `dp_per_unit_stock` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_invoiced_stock_unit` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `invoiced_stock_value` decimal(14,2) NOT NULL DEFAULT '0.00',
  `total_closing_stock_unit` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `closing_stock_value` decimal(14,2) NOT NULL DEFAULT '0.00',
  `total_in_transit_stock_quantity_unit` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `in_transit_stock_value` decimal(14,2) NOT NULL DEFAULT '0.00',
  `total_pieces` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_value` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `purchase_price` decimal(14,4) DEFAULT NULL,
  `raw_data` json DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `pcs_per_box` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `current_stock_in_case` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `current_stock_in_pcs` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_current_stock_in_pcs` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `price_per_piece` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `mrp` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `expiry_date` date DEFAULT NULL,
  `batch_number` varchar(100) DEFAULT NULL,
  `mfg_date` date DEFAULT NULL,
  `dp_price` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `discount_percent` decimal(7,4) NOT NULL DEFAULT '0.0000',
  `gst_percent` decimal(7,4) NOT NULL DEFAULT '5.0000',
  `cgst_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `sgst_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `retail_price` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `wholesale_price` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `retail_margin` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `wholesale_margin` decimal(14,4) NOT NULL DEFAULT '0.0000',
  PRIMARY KEY (`id`),
  KEY `idx_dms_stock_items_import_id` (`import_id`),
  KEY `idx_dms_stock_items_product_erp_id` (`product_erp_id`),
  CONSTRAINT `dms_stock_items_ibfk_1` FOREIGN KEY (`import_id`) REFERENCES `dms_stock_imports` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `document_assignments` (
  `id` int NOT NULL AUTO_INCREMENT,
  `work_date` date NOT NULL,
  `assignment_type` varchar(30) NOT NULL,
  `company_id` int NOT NULL,
  `marketing_staff_id` int DEFAULT NULL,
  `area` varchar(255) NOT NULL,
  `document_url` varchar(1024) DEFAULT NULL,
  `document_name` varchar(255) DEFAULT NULL,
  `assignee_type` enum('staff','delivery_boy') NOT NULL,
  `assignee_id` int NOT NULL,
  `status` enum('assigned','done','cancelled') NOT NULL DEFAULT 'assigned',
  `created_by` int DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `completed_at` datetime DEFAULT NULL,
  `remarks` text,
  `invoice_numbers` json DEFAULT NULL,
  `invoice_numbers_error` varchar(255) DEFAULT NULL,
  `invoice_numbers_read_at` datetime DEFAULT NULL,
  `invoice_details` json DEFAULT NULL,
  `auto_sales` json DEFAULT NULL,
  `sil_requisition_number` varchar(50) DEFAULT NULL,
  `allow_past_sale_date` tinyint(1) NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_document_assignments_sil_req` (`sil_requisition_number`),
  KEY `idx_document_assignments_assignee` (`assignee_type`,`assignee_id`,`status`),
  KEY `idx_document_assignments_date` (`work_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `free_goods_schemes` (
  `id` int NOT NULL AUTO_INCREMENT,
  `company_id` int NOT NULL,
  `product_erp_id` varchar(100) NOT NULL,
  `item_name` varchar(255) DEFAULT NULL,
  `buy_qty` int NOT NULL,
  `free_qty` int NOT NULL,
  `free_product_erp_id` varchar(100) DEFAULT NULL,
  `free_item_name` varchar(255) DEFAULT NULL,
  `valid_from` date DEFAULT NULL,
  `valid_to` date DEFAULT NULL,
  `note` varchar(500) DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `created_by_name` varchar(255) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_free_goods_company` (`company_id`,`is_active`),
  CONSTRAINT `free_goods_schemes_ibfk_1` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `item_code_sequence` (
  `id` int NOT NULL,
  `seq_value` int NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `order_cancellation_requests` (
  `id` int NOT NULL AUTO_INCREMENT,
  `sale_id` int NOT NULL,
  `sale_item_id` int DEFAULT NULL,
  `product_erp_id` varchar(100) DEFAULT NULL,
  `outlet_name` varchar(255) NOT NULL,
  `invoice_number` varchar(255) NOT NULL,
  `product_name` varchar(255) NOT NULL,
  `product_qty` decimal(10,2) NOT NULL,
  `amount` decimal(10,2) NOT NULL,
  `reason` varchar(255) NOT NULL,
  `remarks` text,
  `invoice_image_url` text NOT NULL,
  `status` enum('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  `requested_by_id` int DEFAULT NULL,
  `requested_by_name` varchar(255) DEFAULT NULL,
  `reviewed_by_id` int DEFAULT NULL,
  `reviewed_by_name` varchar(255) DEFAULT NULL,
  `review_note` text,
  `reviewed_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `sale_id` (`sale_id`),
  KEY `idx_cancellation_requests_status` (`status`,`created_at`),
  CONSTRAINT `order_cancellation_requests_ibfk_1` FOREIGN KEY (`sale_id`) REFERENCES `staff_sales` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `order_cancellations` (
  `id` int NOT NULL AUTO_INCREMENT,
  `sale_id` int DEFAULT NULL,
  `outlet_name` varchar(255) NOT NULL,
  `invoice_number` varchar(255) NOT NULL,
  `product_name` varchar(255) NOT NULL,
  `product_size` varchar(100) NOT NULL,
  `amount` decimal(10,2) NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `reason` varchar(255) DEFAULT NULL,
  `product_qty` decimal(10,2) DEFAULT NULL,
  `sale_item_id` int DEFAULT NULL,
  `product_erp_id` varchar(100) DEFAULT NULL,
  `remarks` text,
  `cancelled_by_type` varchar(20) DEFAULT NULL,
  `cancelled_by_id` int DEFAULT NULL,
  `cancellation_request_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `sale_id` (`sale_id`),
  CONSTRAINT `order_cancellations_ibfk_1` FOREIGN KEY (`sale_id`) REFERENCES `staff_sales` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `other_day_sale_requests` (
  `id` int NOT NULL AUTO_INCREMENT,
  `staff_id` int NOT NULL,
  `sale_date` date NOT NULL,
  `outlet_id` int NOT NULL,
  `outlet_erp_id` varchar(50) DEFAULT NULL,
  `outlet_name` varchar(255) DEFAULT NULL,
  `outlet_day` varchar(20) DEFAULT NULL,
  `request_day` varchar(20) DEFAULT NULL,
  `request_note` text NOT NULL,
  `requested_by_role` varchar(30) NOT NULL,
  `requested_by_id` int DEFAULT NULL,
  `requested_by_name` varchar(255) DEFAULT NULL,
  `status` enum('pending','approved','rejected','used') NOT NULL DEFAULT 'pending',
  `own_permission` tinyint(1) NOT NULL DEFAULT '0',
  `reviewed_by_admin_id` int DEFAULT NULL,
  `reviewed_by_name` varchar(255) DEFAULT NULL,
  `review_note` text,
  `reviewed_at` datetime DEFAULT NULL,
  `used_at` datetime DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_other_day_requests_status` (`status`,`created_at`),
  KEY `idx_other_day_requests_sale` (`staff_id`,`sale_date`,`outlet_id`,`status`),
  KEY `outlet_id` (`outlet_id`),
  CONSTRAINT `other_day_sale_requests_ibfk_1` FOREIGN KEY (`staff_id`) REFERENCES `staff` (`id`) ON DELETE CASCADE,
  CONSTRAINT `other_day_sale_requests_ibfk_2` FOREIGN KEY (`outlet_id`) REFERENCES `staff_counters` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `outlet_damage_list` (
  `id` int NOT NULL AUTO_INCREMENT,
  `company_id` int NOT NULL,
  `seller_id` int NOT NULL,
  `staff_id` int NOT NULL,
  `outlet_id` int NOT NULL,
  `product_source` enum('manual','fetched') NOT NULL DEFAULT 'manual',
  `product_erp_id` varchar(100) DEFAULT NULL,
  `product_name` varchar(255) NOT NULL,
  `invoice_number` varchar(100) NOT NULL,
  `batch_number` varchar(100) NOT NULL,
  `damage_description` text NOT NULL,
  `qty` decimal(12,2) NOT NULL DEFAULT '1.00',
  `amount` decimal(12,2) NOT NULL DEFAULT '0.00',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_damage_outlet` (`outlet_id`),
  KEY `company_id` (`company_id`),
  KEY `seller_id` (`seller_id`),
  KEY `staff_id` (`staff_id`),
  CONSTRAINT `outlet_damage_list_ibfk_1` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`),
  CONSTRAINT `outlet_damage_list_ibfk_2` FOREIGN KEY (`seller_id`) REFERENCES `purchase_sellers` (`id`),
  CONSTRAINT `outlet_damage_list_ibfk_3` FOREIGN KEY (`staff_id`) REFERENCES `staff` (`id`),
  CONSTRAINT `outlet_damage_list_ibfk_4` FOREIGN KEY (`outlet_id`) REFERENCES `staff_counters` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `outlet_expiry_list` (
  `id` int NOT NULL AUTO_INCREMENT,
  `company_id` int NOT NULL,
  `seller_id` int DEFAULT NULL,
  `staff_id` int NOT NULL,
  `outlet_id` int NOT NULL,
  `product_source` enum('manual','fetched') NOT NULL DEFAULT 'manual',
  `product_erp_id` varchar(100) DEFAULT NULL,
  `product_name` varchar(255) NOT NULL,
  `expiry_date` date NOT NULL,
  `qty` decimal(12,2) NOT NULL DEFAULT '1.00',
  `amount` decimal(12,2) NOT NULL DEFAULT '0.00',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `invoice_number` varchar(100) DEFAULT NULL,
  `batch_number` varchar(100) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_outlet_expiry_date` (`expiry_date`),
  KEY `idx_outlet_expiry_outlet` (`outlet_id`),
  KEY `company_id` (`company_id`),
  KEY `staff_id` (`staff_id`),
  CONSTRAINT `outlet_expiry_list_ibfk_1` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`),
  CONSTRAINT `outlet_expiry_list_ibfk_2` FOREIGN KEY (`staff_id`) REFERENCES `staff` (`id`),
  CONSTRAINT `outlet_expiry_list_ibfk_3` FOREIGN KEY (`outlet_id`) REFERENCES `staff_counters` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `overdue_sale_permissions` (
  `id` int NOT NULL AUTO_INCREMENT,
  `staff_id` int NOT NULL,
  `sale_date` date NOT NULL,
  `outlet_id` int NOT NULL,
  `outlet_erp_id` varchar(50) NOT NULL,
  `outlet_name` varchar(255) DEFAULT NULL,
  `max_overdue_days` int NOT NULL,
  `overdue_credit_ids` text,
  `overdue_details` text,
  `permission_note` text,
  `permitted_by_admin_id` int DEFAULT NULL,
  `permitted_by_name` varchar(255) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_overdue_sale_permissions_erp` (`outlet_erp_id`),
  KEY `idx_overdue_sale_permissions_staff_date` (`staff_id`,`sale_date`),
  KEY `outlet_id` (`outlet_id`),
  CONSTRAINT `overdue_sale_permissions_ibfk_1` FOREIGN KEY (`staff_id`) REFERENCES `staff` (`id`) ON DELETE CASCADE,
  CONSTRAINT `overdue_sale_permissions_ibfk_2` FOREIGN KEY (`outlet_id`) REFERENCES `staff_counters` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `overdue_sale_requests` (
  `id` int NOT NULL AUTO_INCREMENT,
  `staff_id` int NOT NULL,
  `sale_date` date NOT NULL,
  `outlet_id` int NOT NULL,
  `outlet_erp_id` varchar(50) NOT NULL,
  `outlet_name` varchar(255) DEFAULT NULL,
  `max_overdue_days` int NOT NULL DEFAULT '0',
  `overdue_details` text,
  `sales_summary` text,
  `sales_payload` longtext,
  `request_note` text NOT NULL,
  `requested_by_role` varchar(30) NOT NULL,
  `requested_by_id` int DEFAULT NULL,
  `requested_by_name` varchar(255) DEFAULT NULL,
  `status` enum('awaiting_staff','pending','approved','rejected','used') NOT NULL DEFAULT 'pending',
  `reviewed_by_admin_id` int DEFAULT NULL,
  `reviewed_by_name` varchar(255) DEFAULT NULL,
  `review_note` text,
  `reviewed_at` datetime DEFAULT NULL,
  `used_at` datetime DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `self_approved` tinyint(1) NOT NULL DEFAULT '0',
  `marketing_staff_id` int DEFAULT NULL,
  `overdue_amount` decimal(12,2) DEFAULT NULL,
  `approval_level` varchar(20) DEFAULT NULL,
  `payment_days` int DEFAULT NULL,
  `staff_responded_at` datetime DEFAULT NULL,
  `assigned_approver_id` int DEFAULT NULL,
  `assigned_approver_name` varchar(150) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_overdue_sale_requests_status` (`status`,`created_at`),
  KEY `idx_overdue_sale_requests_sale` (`staff_id`,`sale_date`,`outlet_id`,`status`),
  KEY `outlet_id` (`outlet_id`),
  KEY `idx_overdue_sale_requests_marketing` (`marketing_staff_id`,`status`),
  KEY `idx_overdue_sale_requests_approver` (`assigned_approver_id`,`status`),
  CONSTRAINT `overdue_sale_requests_ibfk_1` FOREIGN KEY (`staff_id`) REFERENCES `staff` (`id`) ON DELETE CASCADE,
  CONSTRAINT `overdue_sale_requests_ibfk_2` FOREIGN KEY (`outlet_id`) REFERENCES `staff_counters` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `packaging_sale_remarks` (
  `id` int NOT NULL AUTO_INCREMENT,
  `sale_id` int NOT NULL,
  `remark_category` varchar(50) NOT NULL DEFAULT 'pending_item',
  `issue_type` varchar(50) NOT NULL,
  `item_name` varchar(255) NOT NULL,
  `wrong_item` varchar(255) DEFAULT NULL,
  `original_item` varchar(255) DEFAULT NULL,
  `qty` decimal(10,2) NOT NULL,
  `amount` decimal(10,2) NOT NULL,
  `remarks` text,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_packaging_sale_remarks_sale_id` (`sale_id`),
  CONSTRAINT `packaging_sale_remarks_ibfk_1` FOREIGN KEY (`sale_id`) REFERENCES `staff_sales` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `physical_stock_assignment_items` (
  `id` int NOT NULL AUTO_INCREMENT,
  `assignment_id` int NOT NULL,
  `product_erp_id` varchar(100) NOT NULL,
  `counted_by_name` varchar(255) DEFAULT NULL,
  `counted_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_psa_item` (`assignment_id`,`product_erp_id`),
  CONSTRAINT `physical_stock_assignment_items_ibfk_1` FOREIGN KEY (`assignment_id`) REFERENCES `physical_stock_assignments` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `physical_stock_assignments` (
  `id` int NOT NULL AUTO_INCREMENT,
  `company_id` int NOT NULL,
  `assignee_type` varchar(20) NOT NULL,
  `assignee_id` int NOT NULL,
  `assignee_name` varchar(255) DEFAULT NULL,
  `due_date` date DEFAULT NULL,
  `note` varchar(500) DEFAULT NULL,
  `status` enum('open','done','cancelled') NOT NULL DEFAULT 'open',
  `assigned_by_type` varchar(20) DEFAULT NULL,
  `assigned_by_id` int DEFAULT NULL,
  `assigned_by_name` varchar(255) DEFAULT NULL,
  `closed_by_name` varchar(255) DEFAULT NULL,
  `closed_at` datetime DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `start_date` date DEFAULT NULL,
  `end_date` date DEFAULT NULL,
  `assign_code` varchar(20) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_psa_company_status` (`company_id`,`status`),
  KEY `idx_psa_assignee` (`assignee_type`,`assignee_id`,`status`),
  KEY `idx_psa_assign_code` (`assign_code`),
  CONSTRAINT `physical_stock_assignments_ibfk_1` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `physical_stock_imports` (
  `id` int NOT NULL AUTO_INCREMENT,
  `dms_import_id` int NOT NULL,
  `file_name` varchar(255) NOT NULL,
  `row_count` int NOT NULL DEFAULT '0',
  `total_cases` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_loose_pcs` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_pieces` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_value` decimal(14,2) NOT NULL DEFAULT '0.00',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_physical_stock_imports_dms_import_id` (`dms_import_id`),
  CONSTRAINT `physical_stock_imports_ibfk_1` FOREIGN KEY (`dms_import_id`) REFERENCES `dms_stock_imports` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `physical_stock_item_edit_locks` (
  `id` int NOT NULL AUTO_INCREMENT,
  `company_id` int NOT NULL,
  `dms_import_id` int NOT NULL,
  `product_erp_id` varchar(100) NOT NULL,
  `locked_at` datetime NOT NULL,
  `editable_after` datetime NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_physical_stock_item_edit_lock` (`company_id`,`product_erp_id`),
  KEY `dms_import_id` (`dms_import_id`),
  CONSTRAINT `physical_stock_item_edit_locks_ibfk_1` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE,
  CONSTRAINT `physical_stock_item_edit_locks_ibfk_2` FOREIGN KEY (`dms_import_id`) REFERENCES `dms_stock_imports` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `physical_stock_item_history` (
  `id` int NOT NULL AUTO_INCREMENT,
  `dms_import_id` int NOT NULL,
  `import_id` int DEFAULT NULL,
  `item_id` int DEFAULT NULL,
  `product_erp_id` varchar(50) NOT NULL,
  `product_name` varchar(255) DEFAULT NULL,
  `product_division` varchar(255) DEFAULT NULL,
  `variant_name` varchar(255) DEFAULT NULL,
  `pcs_per_box` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `physical_stock_in_case` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `physical_stock_in_pcs` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_physical_stock_in_pcs` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `price_per_piece` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `mrp` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_value` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `expired_stock_date` date DEFAULT NULL,
  `source_type` enum('upload','manual','sale') NOT NULL DEFAULT 'manual',
  `source_label` varchar(255) DEFAULT NULL,
  `change_type` enum('create','update','deduct') NOT NULL DEFAULT 'update',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `stock_update_date` date DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_physical_stock_history_dms_erp` (`dms_import_id`,`product_erp_id`),
  KEY `idx_physical_stock_history_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `physical_stock_items` (
  `id` int NOT NULL AUTO_INCREMENT,
  `import_id` int NOT NULL,
  `product_erp_id` varchar(100) DEFAULT NULL,
  `product_name` varchar(255) DEFAULT NULL,
  `product_division` varchar(100) DEFAULT NULL,
  `variant_name` varchar(100) DEFAULT NULL,
  `pcs_per_box` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `physical_stock_in_case` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `physical_stock_in_pcs` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_physical_stock_in_pcs` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `price_per_piece` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `mrp` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_value` decimal(14,2) NOT NULL DEFAULT '0.00',
  `raw_data` json DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `expired_stock_date` date DEFAULT NULL,
  `stock_update_date` date DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_physical_stock_items_import_id` (`import_id`),
  KEY `idx_physical_stock_items_product_erp_id` (`product_erp_id`),
  CONSTRAINT `physical_stock_items_ibfk_1` FOREIGN KEY (`import_id`) REFERENCES `physical_stock_imports` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `purchase_entries` (
  `id` int NOT NULL AUTO_INCREMENT,
  `seller_id` int NOT NULL,
  `company_id` int DEFAULT NULL,
  `invoice_number` varchar(100) NOT NULL,
  `eway_bill_no` varchar(100) DEFAULT NULL,
  `eway_bill_date` date DEFAULT NULL,
  `invoice_date` date DEFAULT NULL,
  `sales_order_number` varchar(100) DEFAULT NULL,
  `fssai_number` varchar(100) DEFAULT NULL,
  `gross_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
  `trader_discount_value` decimal(12,2) NOT NULL DEFAULT '0.00',
  `primary_discount_value` decimal(12,2) NOT NULL DEFAULT '0.00',
  `secondary_discount_value` decimal(12,2) NOT NULL DEFAULT '0.00',
  `cash_discount_value` decimal(12,2) NOT NULL DEFAULT '0.00',
  `taxable_value` decimal(12,2) NOT NULL DEFAULT '0.00',
  `cgst_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
  `sgst_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
  `total_gst_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
  `round_off` decimal(12,2) NOT NULL DEFAULT '0.00',
  `rounded_total` decimal(12,2) NOT NULL DEFAULT '0.00',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_purchase_entries_seller_id` (`seller_id`),
  CONSTRAINT `purchase_entries_ibfk_1` FOREIGN KEY (`seller_id`) REFERENCES `purchase_sellers` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `purchase_requisitions` (
  `id` int NOT NULL AUTO_INCREMENT,
  `requisition_number` varchar(30) NOT NULL,
  `seller_type` enum('distributor','cnf') NOT NULL DEFAULT 'distributor',
  `company_id` int NOT NULL,
  `staff_id` int NOT NULL,
  `outlet_id` int NOT NULL,
  `outlet_day` varchar(20) DEFAULT NULL,
  `items` json NOT NULL,
  `item_count` int NOT NULL DEFAULT '0',
  `total_quantity` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `total_amount` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `status` enum('draft','open','pending','approved','invoiced','cancelled') NOT NULL DEFAULT 'pending',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `reviewed_by` int DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `review_note` varchar(500) DEFAULT NULL,
  `invoiced_sale_id` int DEFAULT NULL,
  `invoiced_at` datetime DEFAULT NULL,
  `reviewed_by_type` varchar(20) DEFAULT NULL,
  `invoiced_dms_sale_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `requisition_number` (`requisition_number`),
  KEY `idx_purchase_requisitions_company` (`company_id`),
  KEY `idx_purchase_requisitions_staff` (`staff_id`),
  KEY `idx_purchase_requisitions_outlet` (`outlet_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `purchase_sellers` (
  `id` int NOT NULL AUTO_INCREMENT,
  `seller_name` varchar(255) NOT NULL,
  `address` text,
  `city` varchar(100) DEFAULT NULL,
  `gstin` varchar(50) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `state` varchar(100) DEFAULT NULL,
  `pan_no` varchar(50) DEFAULT NULL,
  `in_code` varchar(50) DEFAULT NULL,
  `company_id` int DEFAULT NULL,
  `contact` varchar(20) DEFAULT NULL,
  `district` varchar(100) DEFAULT NULL,
  `has_gst` tinyint(1) NOT NULL DEFAULT '0',
  `seller_code` varchar(20) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_company_seller` (`company_id`,`seller_name`),
  UNIQUE KEY `seller_code` (`seller_code`),
  CONSTRAINT `fk_purchase_sellers_company` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `purchase_stock_lots` (
  `id` int NOT NULL AUTO_INCREMENT,
  `dms_import_id` int NOT NULL,
  `product_erp_id` varchar(100) NOT NULL,
  `lot_key` varchar(255) NOT NULL,
  `mrp` decimal(10,2) NOT NULL DEFAULT '0.00',
  `batch_number` varchar(100) DEFAULT NULL,
  `mfg_date` date DEFAULT NULL,
  `expiry_date` date DEFAULT NULL,
  `received_date` date DEFAULT NULL,
  `pcs` decimal(14,4) NOT NULL DEFAULT '0.0000',
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_purchase_stock_lot` (`dms_import_id`,`product_erp_id`,`lot_key`),
  CONSTRAINT `purchase_stock_lots_ibfk_1` FOREIGN KEY (`dms_import_id`) REFERENCES `dms_stock_imports` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `requisition_target_requests` (
  `id` int NOT NULL AUTO_INCREMENT,
  `staff_id` int NOT NULL,
  `company_id` int NOT NULL,
  `request_date` date NOT NULL,
  `target_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
  `achieved_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
  `note` text,
  `status` enum('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  `requested_by_type` varchar(20) DEFAULT NULL,
  `requested_by_id` int DEFAULT NULL,
  `reviewed_by_type` varchar(20) DEFAULT NULL,
  `reviewed_by_id` int DEFAULT NULL,
  `review_note` text,
  `reviewed_at` datetime DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_requisition_target_requests_day` (`staff_id`,`company_id`,`request_date`),
  KEY `idx_requisition_target_requests_status` (`status`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `route_areas` (
  `route_id` int NOT NULL,
  `area_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `priority` int NOT NULL DEFAULT '0',
  PRIMARY KEY (`route_id`,`area_name`),
  UNIQUE KEY `uq_route_areas_area` (`area_name`),
  KEY `idx_route_areas_area` (`area_name`),
  CONSTRAINT `route_areas_ibfk_1` FOREIGN KEY (`route_id`) REFERENCES `routes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `routes` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `sale_payments` (
  `id` int NOT NULL AUTO_INCREMENT,
  `sale_id` int NOT NULL,
  `payment_date` date NOT NULL,
  `payment_mode` enum('cash','upi','credit','cheque') NOT NULL,
  `amount` decimal(10,2) NOT NULL,
  `reference_no` varchar(100) DEFAULT NULL,
  `reference_date` date DEFAULT NULL,
  `credit_days` int DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `remarks` text,
  `parent_credit_payment_id` int DEFAULT NULL,
  `collector_staff_id` int DEFAULT NULL,
  `collector_name` varchar(255) DEFAULT NULL,
  `cash_details` json DEFAULT NULL,
  `updated_by_id` int DEFAULT NULL,
  `updated_by_role` varchar(32) DEFAULT NULL,
  `updated_by_name` varchar(255) DEFAULT NULL,
  `updated_by_employee_code` varchar(100) DEFAULT NULL,
  `settled_by_type` varchar(20) DEFAULT NULL,
  `settled_by_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `sale_id` (`sale_id`),
  CONSTRAINT `sale_payments_ibfk_1` FOREIGN KEY (`sale_id`) REFERENCES `staff_sales` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `seller_items` (
  `id` int NOT NULL AUTO_INCREMENT,
  `company_id` int NOT NULL,
  `seller_id` int NOT NULL,
  `item_code` varchar(20) DEFAULT NULL,
  `product_erp_id` varchar(100) NOT NULL,
  `sku_name` varchar(255) NOT NULL,
  `variant_name` varchar(255) DEFAULT NULL,
  `hsn_code` varchar(50) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `gst_percent` decimal(5,2) NOT NULL DEFAULT '5.00',
  `cgst_percent` decimal(5,2) NOT NULL DEFAULT '2.50',
  `sgst_percent` decimal(5,2) NOT NULL DEFAULT '2.50',
  `pcs_per_box` decimal(14,4) DEFAULT NULL,
  `purchase_price` decimal(14,4) DEFAULT NULL,
  `expiry_date` date DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_seller_product` (`seller_id`,`product_erp_id`),
  UNIQUE KEY `item_code` (`item_code`),
  KEY `idx_seller_items_company_id` (`company_id`),
  KEY `idx_seller_items_seller_id` (`seller_id`),
  CONSTRAINT `seller_items_ibfk_1` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE,
  CONSTRAINT `seller_items_ibfk_2` FOREIGN KEY (`seller_id`) REFERENCES `purchase_sellers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `seller_ledger_entries` (
  `id` int NOT NULL AUTO_INCREMENT,
  `seller_id` int NOT NULL,
  `company_id` int DEFAULT NULL,
  `entry_type` enum('payment','debit_note','credit_note','opening') NOT NULL,
  `entry_date` date NOT NULL,
  `amount` decimal(14,2) NOT NULL,
  `payment_mode` varchar(20) DEFAULT NULL,
  `reference` varchar(100) DEFAULT NULL,
  `note` varchar(500) DEFAULT NULL,
  `created_by` int DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `company_id` (`company_id`),
  KEY `idx_seller_ledger_seller_date` (`seller_id`,`entry_date`),
  CONSTRAINT `seller_ledger_entries_ibfk_1` FOREIGN KEY (`seller_id`) REFERENCES `purchase_sellers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `seller_ledger_entries_ibfk_2` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `seller_sequence` (
  `id` int NOT NULL,
  `seq_value` int NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `staff` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(255) NOT NULL,
  `contact_no` varchar(20) DEFAULT NULL,
  `company_id` int DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `staff_type` enum('distributor','cnf') DEFAULT NULL,
  `dob` date DEFAULT NULL,
  `whatsapp_number` varchar(20) DEFAULT NULL,
  `aadhar_no` varchar(20) DEFAULT NULL,
  `aadhar_document_url` text,
  `pcc_certificate_url` text,
  `staff_category` enum('company_staff','bawarchee_staff','operator') NOT NULL DEFAULT 'company_staff',
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `login_id` varchar(100) DEFAULT NULL,
  `password_hash` varchar(255) DEFAULT NULL,
  `email` varchar(255) DEFAULT NULL,
  `password_encrypted` varchar(512) DEFAULT NULL,
  `bawarchee_role` varchar(20) DEFAULT NULL,
  `permissions` text,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_staff_login_id` (`login_id`),
  KEY `fk_staff_company` (`company_id`),
  CONSTRAINT `fk_staff_company` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `staff_activity_logs` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `actor_id` int DEFAULT NULL,
  `actor_role` varchar(32) NOT NULL,
  `action` varchar(32) NOT NULL,
  `entity_type` varchar(50) NOT NULL,
  `entity_id` varchar(100) DEFAULT NULL,
  `details` json DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_staff_activity_created` (`created_at`),
  KEY `idx_staff_activity_actor` (`actor_role`,`actor_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `staff_companies` (
  `staff_id` int NOT NULL,
  `company_id` int NOT NULL,
  PRIMARY KEY (`staff_id`,`company_id`),
  KEY `company_id` (`company_id`),
  CONSTRAINT `staff_companies_ibfk_1` FOREIGN KEY (`staff_id`) REFERENCES `staff` (`id`) ON DELETE CASCADE,
  CONSTRAINT `staff_companies_ibfk_2` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `staff_counters` (
  `id` int NOT NULL AUTO_INCREMENT,
  `staff_id` int NOT NULL,
  `day` enum('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','CNF') NOT NULL,
  `outlet_erp_id` varchar(50) NOT NULL,
  `outlet_name` varchar(255) NOT NULL,
  `contact_number` varchar(20) NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `google_location` text,
  `location_name` varchar(255) DEFAULT NULL,
  `whatsapp_number` varchar(20) DEFAULT NULL,
  `address` text,
  `has_gst` tinyint(1) NOT NULL DEFAULT '0',
  `gst_number` varchar(50) DEFAULT NULL,
  `serial_no` int DEFAULT NULL,
  `priority_number` int DEFAULT NULL,
  `operating_hours` json DEFAULT NULL,
  `delivery_google_location` text,
  `latitude` decimal(10,7) DEFAULT NULL,
  `longitude` decimal(10,7) DEFAULT NULL,
  `coords_source` text,
  PRIMARY KEY (`id`),
  KEY `fk_counter_staff` (`staff_id`),
  CONSTRAINT `fk_counter_staff` FOREIGN KEY (`staff_id`) REFERENCES `staff` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `staff_locations` (
  `id` int NOT NULL AUTO_INCREMENT,
  `staff_id` int NOT NULL,
  `day` enum('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','CNF') NOT NULL,
  `location_name` varchar(255) NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `fk_location_staff` (`staff_id`),
  CONSTRAINT `fk_location_staff` FOREIGN KEY (`staff_id`) REFERENCES `staff` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `staff_sale_items` (
  `id` int NOT NULL AUTO_INCREMENT,
  `sale_id` int NOT NULL,
  `product_erp_id` varchar(100) NOT NULL,
  `product_name` varchar(255) NOT NULL,
  `product_division` varchar(255) DEFAULT NULL,
  `variant_name` varchar(255) DEFAULT NULL,
  `qty` decimal(10,2) NOT NULL DEFAULT '0.00',
  `rate` decimal(10,2) NOT NULL DEFAULT '0.00',
  `line_total` decimal(12,2) NOT NULL DEFAULT '0.00',
  `sort_order` int NOT NULL DEFAULT '0',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `mrp` decimal(10,2) DEFAULT NULL,
  `batch_number` varchar(100) DEFAULT NULL,
  `expiry_date` date DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_staff_sale_items_sale_id` (`sale_id`),
  CONSTRAINT `staff_sale_items_ibfk_1` FOREIGN KEY (`sale_id`) REFERENCES `staff_sales` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `staff_sale_status_history` (
  `id` int NOT NULL AUTO_INCREMENT,
  `sale_id` int NOT NULL,
  `status` enum('not_packing','packing','packing_done','out_for_delivery','delivered','cancelled','returned') NOT NULL,
  `changed_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `changed_by_type` varchar(20) DEFAULT NULL,
  `changed_by_id` int DEFAULT NULL,
  `remarks` text,
  PRIMARY KEY (`id`),
  KEY `idx_sale_status_history_sale_id` (`sale_id`),
  CONSTRAINT `staff_sale_status_history_ibfk_1` FOREIGN KEY (`sale_id`) REFERENCES `staff_sales` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `staff_sales` (
  `id` int NOT NULL AUTO_INCREMENT,
  `staff_id` int NOT NULL,
  `outlet_id` int NOT NULL,
  `sale_date` date NOT NULL,
  `invoice_number` varchar(100) NOT NULL DEFAULT '',
  `price` decimal(10,2) NOT NULL,
  `sticker_number` varchar(20) DEFAULT NULL,
  `payment_mode` enum('cash','upi','credit','cheque') NOT NULL DEFAULT 'cash',
  `paid_amount` decimal(10,2) NOT NULL DEFAULT '0.00',
  `balance_amount` decimal(10,2) NOT NULL DEFAULT '0.00',
  `reference_no` varchar(100) DEFAULT NULL,
  `reference_date` date DEFAULT NULL,
  `credit_days` int DEFAULT NULL,
  `delivery_boy_id` int DEFAULT NULL,
  `vehicle_no` varchar(50) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `packaging_status` enum('not_packing','packing','packing_done','out_for_delivery','delivered','cancelled','returned') NOT NULL DEFAULT 'not_packing',
  `delivery_date` date DEFAULT NULL,
  `item_count` int NOT NULL DEFAULT '0',
  `packed_item_count` int DEFAULT NULL,
  `box_count` int DEFAULT NULL,
  `packet_count` int DEFAULT NULL,
  `packed_by_id` int DEFAULT NULL,
  `cancellation_reason` text,
  `in_suspense` tinyint(1) NOT NULL DEFAULT '0',
  `suspense_at` datetime DEFAULT NULL,
  `credit_photo_url` varchar(1024) DEFAULT NULL,
  `delivery_staff_id` int DEFAULT NULL,
  `suspense_reason` text,
  `credit_photo_by_type` varchar(20) DEFAULT NULL,
  `credit_photo_by_id` int DEFAULT NULL,
  `credit_photo_at` datetime DEFAULT NULL,
  `created_by_type` varchar(20) DEFAULT NULL,
  `created_by_id` int DEFAULT NULL,
  `auto_sil_invoice_number` varchar(100) GENERATED ALWAYS AS ((case when (upper(left(`invoice_number`,7)) = _utf8mb4'SILAUTO') then upper(`invoice_number`) else NULL end)) STORED,
  `sil_invoice_number_key` varchar(100) GENERATED ALWAYS AS ((case when ((left(upper(trim(`invoice_number`)),3) = _utf8mb4'SIL') and (substr(trim(`invoice_number`),4,1) between _utf8mb4'0' and _utf8mb4'9')) then upper(trim(`invoice_number`)) else NULL end)) STORED,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_sale` (`staff_id`,`outlet_id`,`sale_date`,`invoice_number`),
  UNIQUE KEY `sticker_number` (`sticker_number`),
  UNIQUE KEY `uq_staff_sales_auto_sil_invoice` (`auto_sil_invoice_number`),
  UNIQUE KEY `uq_staff_sales_sil_invoice` (`sil_invoice_number_key`),
  KEY `fk_staff_sales_delivery_boy` (`delivery_boy_id`),
  KEY `idx_staff_sales_staff_id` (`staff_id`),
  KEY `idx_staff_sales_outlet_id` (`outlet_id`),
  KEY `fk_staff_sales_packed_by` (`packed_by_id`),
  CONSTRAINT `fk_sales_outlet` FOREIGN KEY (`outlet_id`) REFERENCES `staff_counters` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_sales_staff` FOREIGN KEY (`staff_id`) REFERENCES `staff` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_staff_sales_delivery_boy` FOREIGN KEY (`delivery_boy_id`) REFERENCES `delivery_boys` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_staff_sales_packed_by` FOREIGN KEY (`packed_by_id`) REFERENCES `delivery_boys` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `sticker_sequence` (
  `id` int NOT NULL,
  `seq_value` int NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `suspense_requests` (
  `id` int NOT NULL AUTO_INCREMENT,
  `sale_ids` text NOT NULL,
  `bills_summary` longtext,
  `reason` text NOT NULL,
  `status` enum('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  `requested_by_role` varchar(30) NOT NULL,
  `requested_by_id` int DEFAULT NULL,
  `requested_by_name` varchar(255) DEFAULT NULL,
  `reviewed_by_admin_id` int DEFAULT NULL,
  `reviewed_by_name` varchar(255) DEFAULT NULL,
  `review_note` text,
  `reviewed_at` datetime DEFAULT NULL,
  `moved_ids` text,
  `skipped_ids` text,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_suspense_requests_status` (`status`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `taken_bill_requests` (
  `id` int NOT NULL AUTO_INCREMENT,
  `request_type` varchar(10) NOT NULL,
  `sale_id` int NOT NULL,
  `staff_id` int NOT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'pending',
  `review_note` varchar(500) DEFAULT NULL,
  `reviewed_by` varchar(255) DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `remarks` varchar(500) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_taken_bill_requests_status` (`status`),
  KEY `idx_taken_bill_requests_sale` (`sale_id`,`request_type`,`status`),
  KEY `idx_taken_bill_requests_staff` (`staff_id`,`request_type`,`status`),
  CONSTRAINT `taken_bill_requests_ibfk_1` FOREIGN KEY (`sale_id`) REFERENCES `staff_sales` (`id`) ON DELETE CASCADE,
  CONSTRAINT `taken_bill_requests_ibfk_2` FOREIGN KEY (`staff_id`) REFERENCES `staff` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE IF NOT EXISTS `taken_bills` (
  `id` int NOT NULL AUTO_INCREMENT,
  `payment_id` int NOT NULL,
  `staff_id` int DEFAULT NULL,
  `taken_date` date NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `collector_type` varchar(32) NOT NULL DEFAULT 'company_staff',
  `delivery_boy_id` int DEFAULT NULL,
  `returned_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `payment_id` (`payment_id`),
  KEY `staff_id` (`staff_id`),
  KEY `fk_taken_bills_delivery_boy` (`delivery_boy_id`),
  CONSTRAINT `fk_taken_bills_delivery_boy` FOREIGN KEY (`delivery_boy_id`) REFERENCES `delivery_boys` (`id`) ON DELETE SET NULL,
  CONSTRAINT `taken_bills_ibfk_1` FOREIGN KEY (`payment_id`) REFERENCES `sale_payments` (`id`) ON DELETE CASCADE,
  CONSTRAINT `taken_bills_ibfk_2` FOREIGN KEY (`staff_id`) REFERENCES `staff` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

-- ------------------------------------------------------------
-- Starting rows the app needs (counters for numbering)
-- ------------------------------------------------------------
INSERT IGNORE INTO seller_sequence (id, seq_value) VALUES (1, 0);
INSERT IGNORE INTO sticker_sequence (id, seq_value) VALUES (1, 0);
INSERT IGNORE INTO chalan_sequence (id, seq_value) VALUES (1, 0);
INSERT IGNORE INTO company_sequence (id, seq_value) VALUES (1, 0);
