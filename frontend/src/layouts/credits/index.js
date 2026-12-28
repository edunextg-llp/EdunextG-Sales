import CreditPhoto, { CreditPhotoLink } from "components/CreditPhoto";
import React, { useState, useEffect } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  IconButton,
  Tooltip,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import Card from "@mui/material/Card";
import Icon from "@mui/material/Icon";

import MDBox from "components/MDBox";
import MDTypography from "components/MDTypography";
import MDInput from "components/MDInput";
import MDButton from "components/MDButton";

import DashboardLayout from "examples/LayoutContainers/DashboardLayout";
import DashboardNavbar from "examples/Navbars/DashboardNavbar";
import Footer from "examples/Footer";
import {
  ROWS_PER_PAGE,
  TablePaginationFooter,
  compactTableTextSx,
  paginatedTableContainerSx,
  paginatedTableHeadCellSx,
  paginatedTableHeadSx,
} from "utils/tablePagination";
import { IoPrintOutline } from "react-icons/io5";
import { useAuth } from "context/AuthContext";
import CompanyTypeSelect from "components/CompanyFilter/CompanyTypeSelect";
import { useCompanyTypeLookup } from "utils/companyTypes";

function CreditsPage() {
  const { token } = useAuth();
  const [credits, setCredits] = useState([]);
  const [photoCredit, setPhotoCredit] = useState(null);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCompanyId, setSelectedCompanyId] = useState("");
  const [companyType, setCompanyType] = useState("");
  const { matches: companyMatchesType } = useCompanyTypeLookup();
  const [selectedStaffId, setSelectedStaffId] = useState("");
  const [selectedArea, setSelectedArea] = useState("");
  const [dueDateFrom, setDueDateFrom] = useState("");
  const [dueDateTo, setDueDateTo] = useState("");
  // "" = all, "missing" = invoice photo not uploaded, "uploaded" = photo uploaded
  const [photoFilter, setPhotoFilter] = useState("");
  const [remarksDialog, setRemarksDialog] = useState({ open: false, mode: "edit", credit: null });
  const [remarksText, setRemarksText] = useState("");
  const [remarksDate, setRemarksDate] = useState("");
  const [remarksHistory, setRemarksHistory] = useState([]);
  const [loadingRemarks, setLoadingRemarks] = useState(false);
  const [savingRemarks, setSavingRemarks] = useState(false);
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(ROWS_PER_PAGE);
  const API = (process.env.REACT_APP_API_URL);
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

  const getTodayLocalDate = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  const fetchCredits = async () => {
    try {
      const response = await fetch(`${API}/staff/credits/pending`, { headers: authHeaders });
      if (response.ok) {
        const data = await response.json();
        setCredits(data);
      } else {
        console.error("Failed to fetch pending credits");
      }
    } catch (error) {
      console.error("Error fetching credits:", error);
    }
  };

  useEffect(() => {
    fetchCredits();
  }, [token]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, selectedCompanyId, selectedStaffId, selectedArea, dueDateFrom, dueDateTo, photoFilter, rowsPerPage]);

  const getStatus = (saleDateStr, creditDays) => {
    if (!creditDays) return <Chip label="No Term" size="small" variant="outlined" />;

    const saleDate = new Date(saleDateStr);
    const msInDay = 24 * 60 * 60 * 1000;
    const dueDate = new Date(saleDate.getTime() + creditDays * msInDay);
    const now = new Date();

    now.setHours(0, 0, 0, 0);
    dueDate.setHours(0, 0, 0, 0);

    const diffDays = Math.round((dueDate - now) / msInDay);

    if (diffDays < 0) {
      return <Chip label={`Overdue by ${Math.abs(diffDays)} days`} color="error" size="small" />;
    } else if (diffDays === 0) {
      return <Chip label="Due Today" color="warning" size="small" />;
    } else {
      return <Chip label={`Due in ${diffDays} days`} color="success" size="small" />;
    }
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return "N/A";
    const date = new Date(dateStr);
    return date.toLocaleDateString("en-GB");
  };

  const calcDueDate = (dateStr, days) => {
    if (!days) return "N/A";
    const date = new Date(dateStr);
    date.setDate(date.getDate() + parseInt(days, 10));
    return date.toLocaleDateString("en-GB");
  };

  const escapeHtml = (value) =>
    String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");

  const getDiffDays = (saleDateStr, creditDays) => {
    if (!creditDays) return null;
    const saleDate = new Date(saleDateStr);
    const msInDay = 24 * 60 * 60 * 1000;
    const dueDate = new Date(saleDate.getTime() + creditDays * msInDay);
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    dueDate.setHours(0, 0, 0, 0);
    return Math.round((dueDate - now) / msInDay);
  };

  const isTomorrowOrMissedCollection = (credit) => {
    const diff = getDiffDays(credit.sale_date, credit.credit_days);
    return diff !== null && (diff === 1 || diff < 0);
  };

  const getCollectionDueLabel = (credit) => {
    const diff = getDiffDays(credit.sale_date, credit.credit_days);
    if (diff === null) return "N/A";
    if (diff < 0) return `Missed (${Math.abs(diff)} days overdue)`;
    if (diff === 1) return "Tomorrow";
    return "N/A";
  };

  const sortTomorrowCollectionCredits = (creditsList) =>
    [...creditsList].sort((a, b) => {
      const diffA = getDiffDays(a.sale_date, a.credit_days) ?? 999;
      const diffB = getDiffDays(b.sale_date, b.credit_days) ?? 999;
      if (diffA !== diffB) return diffA - diffB;
      return (a.staff_name || "").localeCompare(b.staff_name || "");
    });

  const downloadCSV = (filename, csvContent) => {
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    if (link.download !== undefined) {
      const url = URL.createObjectURL(blob);
      link.setAttribute("href", url);
      link.setAttribute("download", filename);
      link.style.visibility = "hidden";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  // Employee handover: the bill's current employee, and the one who sold it before the handover.
  const currentStaffName = (credit) => credit.current_staff_name || credit.staff_name || "";
  const previousStaffHtml = (credit) => (credit.previous_staff_name
    ? `<div style="font-size:10px;font-weight:600;color:#b45309">Prev. employee: ${escapeHtml(credit.previous_staff_name)}</div>`
    : "");
  const csvText = (value) => `"${String(value || "").replace(/"/g, '""')}"`;

  const groupCreditsByStaff = (creditsList) => {
    const groups = {};
    creditsList.forEach((credit) => {
      const staffName = currentStaffName(credit) || "Unknown Staff";
      if (!groups[staffName]) {
        groups[staffName] = [];
      }
      groups[staffName].push(credit);
    });
    return groups;
  };

  const getDueDateValue = (credit) => {
    if (!credit?.sale_date || !credit?.credit_days) return "";
    const date = new Date(credit.sale_date);
    if (Number.isNaN(date.getTime())) return "";
    date.setDate(date.getDate() + parseInt(credit.credit_days, 10));
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
      date.getDate()
    ).padStart(2, "0")}`;
  };

  const groupCreditsByArea = (creditsList) => {
    const groups = {};
    creditsList.forEach((credit) => {
      const areaName = credit.location_name || "No Area";
      if (!groups[areaName]) {
        groups[areaName] = [];
      }
      groups[areaName].push(credit);
    });
    return groups;
  };

  const getCreditRowSx = (credit) => {
    if (credit.credit_photo_url) {
      return { backgroundColor: "#dbeafe", "&:hover": { backgroundColor: "#bfdbfe" } };
    }
    // Invoice not uploaded yet: highlight in red. A green left edge still marks rows with remarks.
    const hasRemarks = (Number(credit.remarks_count) || 0) > 0 || Boolean(credit.remarks?.trim());
    return {
      backgroundColor: "#fee2e2",
      "&:hover": { backgroundColor: "#fecaca" },
      ...(hasRemarks ? { "& > td:first-of-type": { boxShadow: "inset 4px 0 0 #16a34a" } } : {}),
    };
  };

  const getCreditCompanyIds = (credit) =>
    String(credit?.company_ids || "")
      .split(",")
      .map((id) => Number(id))
      .filter((id) => Number.isInteger(id) && id > 0);

  const companyOptions = React.useMemo(() => {
    const companies = new Map();

    credits.forEach((credit) => {
      const ids = getCreditCompanyIds(credit);
      const names = String(credit.company_name || "")
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean);

      ids.forEach((id, index) => {
        if (!companies.has(id)) {
          companies.set(id, names[index] || names[0] || `Company ${id}`);
        }
      });
    });

    return [...companies.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [credits]);

  const staffOptions = React.useMemo(() => {
    const staff = new Map();

    credits.forEach((credit) => {
      if (!(credit.current_staff_id ?? credit.staff_id)) return;
      if (selectedCompanyId && !getCreditCompanyIds(credit).includes(Number(selectedCompanyId))) {
        return;
      }
      if (!staff.has((credit.current_staff_id ?? credit.staff_id))) {
        staff.set((credit.current_staff_id ?? credit.staff_id), credit.current_staff_name || credit.staff_name || `Staff ${(credit.current_staff_id ?? credit.staff_id)}`);
      }
    });

    return [...staff.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [credits, selectedCompanyId]);

  const selectedCompanyName =
    companyOptions.find((company) => company.id === Number(selectedCompanyId))?.name || "";
  const selectedStaffName =
    staffOptions.find((staff) => staff.id === Number(selectedStaffId))?.name || "";
  const areaOptions = React.useMemo(() => {
    const areas = new Set();
    credits.forEach((credit) => {
      if (selectedCompanyId && !getCreditCompanyIds(credit).includes(Number(selectedCompanyId))) {
        return;
      }
      if (selectedStaffId && Number((credit.current_staff_id ?? credit.staff_id)) !== Number(selectedStaffId)) {
        return;
      }
      const areaName = String(credit.location_name || "").trim();
      if (areaName) {
        areas.add(areaName);
      }
    });

    return [...areas].sort((a, b) => a.localeCompare(b));
  }, [credits, selectedCompanyId, selectedStaffId]);
  const totalCreditLabel = selectedStaffName
  // ? `${selectedStaffName} Credit Dues Amount`
  // : selectedCompanyName
  //   ? `${selectedCompanyName} Credit Dues Amount`
  //   : "Total Credit Dues Amount";

  const handleCompanyChange = (value) => {
    setSelectedCompanyId(value);
    setSelectedStaffId("");
    setSelectedArea("");
  };

  const handleStaffChange = (value) => {
    setSelectedStaffId(value);
    setSelectedArea("");
  };

  const openEditRemarks = (credit) => {
    setRemarksText("");
    setRemarksDate(getTodayLocalDate());
    setRemarksHistory([]);
    setRemarksDialog({ open: true, mode: "edit", credit });
  };

  const openViewRemarks = async (credit) => {
    setRemarksDialog({ open: true, mode: "view", credit });
    setRemarksHistory([]);
    setLoadingRemarks(true);
    try {
      const response = await fetch(`${API}/staff/credits/${credit.id}/remarks`, { headers: authHeaders });
      if (response.ok) {
        const data = await response.json();
        setRemarksHistory(data);
      } else {
        const err = await response.json().catch(() => ({}));
        alert(err.error || "Failed to load remarks.");
      }
    } catch (error) {
      console.error("Error loading remarks:", error);
      alert("Error loading remarks.");
    } finally {
      setLoadingRemarks(false);
    }
  };

  const closeRemarksDialog = () => {
    setRemarksDialog({ open: false, mode: "edit", credit: null });
    setRemarksText("");
    setRemarksDate("");
    setRemarksHistory([]);
    setLoadingRemarks(false);
  };

  const handleSaveRemarks = async () => {
    if (!remarksDialog.credit) return;
    if (!remarksDate) {
      alert("Please choose remarks date.");
      return;
    }
    if (!remarksText.trim()) {
      alert("Please enter remarks.");
      return;
    }

    setSavingRemarks(true);
    try {
      const response = await fetch(
        `${API}/staff/credits/${remarksDialog.credit.id}/remarks`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json", ...authHeaders },
          body: JSON.stringify({ remarks: remarksText, remarkDate: remarksDate }),
        }
      );

      if (response.ok) {
        const data = await response.json();
        const savedRemark = data.remark;
        setCredits((prev) =>
          prev.map((credit) =>
            credit.id === remarksDialog.credit.id
              ? {
                ...credit,
                remarks: savedRemark?.remarks || remarksText.trim(),
                remarks_count: (Number(credit.remarks_count) || 0) + 1,
                latest_remark_date: savedRemark?.remark_date || remarksDate,
              }
              : credit
          )
        );
        closeRemarksDialog();
      } else {
        const err = await response.json().catch(() => ({}));
        alert(err.error || "Failed to save remarks.");
      }
    } catch (error) {
      console.error("Error saving remarks:", error);
      alert("Error saving remarks.");
    } finally {
      setSavingRemarks(false);
    }
  };

  const baseFilteredCredits = credits.filter((credit) => {
    const saleBalance = Number(credit.sale_balance_amount ?? credit.saleBalanceAmount);
    if (!Number.isNaN(saleBalance) && saleBalance <= 0) {
      return false;
    }

    if (selectedCompanyId && !getCreditCompanyIds(credit).includes(Number(selectedCompanyId))) {
      return false;
    }
    if (selectedStaffId && Number((credit.current_staff_id ?? credit.staff_id)) !== Number(selectedStaffId)) {
      return false;
    }
    if (selectedArea && String(credit.location_name || "") !== selectedArea) {
      return false;
    }

    const dueDateValue = getDueDateValue(credit);
    if (dueDateFrom && (!dueDateValue || dueDateValue < dueDateFrom)) {
      return false;
    }
    if (dueDateTo && (!dueDateValue || dueDateValue > dueDateTo)) {
      return false;
    }

    const search = searchQuery.toLowerCase();
    const outletName = credit.outlet_name ? credit.outlet_name.toLowerCase() : "";
    const outletArea = credit.location_name ? credit.location_name.toLowerCase() : "";
    const contactNumber = credit.contact_number ? credit.contact_number.toLowerCase() : "";
    const invoiceNum = credit.invoice_number ? credit.invoice_number.toLowerCase() : "";
    const staffName = credit.staff_name ? credit.staff_name.toLowerCase() : "";
    const companyName = credit.company_name ? credit.company_name.toLowerCase() : "";
    const remarks = credit.remarks ? credit.remarks.toLowerCase() : "";
    const stickerNum = credit.sticker_number ? credit.sticker_number.toLowerCase() : "";
    return (
      outletName.includes(search) ||
      outletArea.includes(search) ||
      contactNumber.includes(search) ||
      invoiceNum.includes(search) ||
      staffName.includes(search) ||
      companyName.includes(search) ||
      remarks.includes(search) ||
      stickerNum.includes(search)
    )
  });

  // Invoice photo upload status, counted within the other filters.
  const missingPhotoCredits = baseFilteredCredits.filter((credit) => !credit.credit_photo_url);
  const uploadedPhotoCount = baseFilteredCredits.length - missingPhotoCredits.length;
  const filteredCredits = baseFilteredCredits.filter((credit) => {
    if (photoFilter === "missing") return !credit.credit_photo_url;
    if (photoFilter === "uploaded") return Boolean(credit.credit_photo_url);
    return true;
  });
  // Who has not uploaded: staff with the most missing invoices first.
  const missingPhotoByStaff = Object.values(
    missingPhotoCredits.reduce((groups, credit) => {
      const key = String(credit.current_staff_id ?? credit.staff_id ?? credit.staff_name ?? "unknown");
      if (!groups[key]) {
        groups[key] = { key, staffId: credit.current_staff_id ?? credit.staff_id, name: credit.current_staff_name || credit.staff_name || "Unknown staff", count: 0, amount: 0 };
      }
      groups[key].count += 1;
      groups[key].amount += Number(credit.balance_amount) || 0;
      return groups;
    }, {})
  ).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const totalPages = Math.max(1, Math.ceil(filteredCredits.length / rowsPerPage));
  const paginatedCredits = filteredCredits.slice(
    (page - 1) * rowsPerPage,
    page * rowsPerPage
  );

  const totalCreditDuesAmount = filteredCredits.reduce(
    (total, credit) => total + (Number(credit.balance_amount) || 0),
    0
  );
  const selectedAreaLabel = selectedArea || "All Areas";

  const showPrintButton = Boolean(selectedCompanyId || selectedStaffId);

  const handlePrintPdf = () => {
    const companyLabel = selectedCompanyName || "All Companies";
    const staffLabel = selectedStaffName || "All Staff";
    const generatedOn = new Date().toLocaleString("en-GB");
    const rowsHtml = filteredCredits
      .map(
        (credit, index) => `
        <tr>
          <td>${index + 1}</td>
          
          <td>${escapeHtml(credit.sticker_number || "N/A")}</td>
          <td>${escapeHtml(credit.invoice_number || "N/A")}</td>
          <td>${escapeHtml(credit.outlet_name || "N/A")}${previousStaffHtml(credit)}</td>
          <td>${escapeHtml(credit.outlet_erp_id || "N/A")}</td>
          <td class="right">Rs. ${Number(credit.balance_amount || 0).toFixed(2)}</td>
          <td>${escapeHtml(formatDate(credit.sale_date))}</td>
          <td>${escapeHtml(calcDueDate(credit.sale_date, credit.credit_days))}</td>
        </tr>
      `
      )
      .join("");


    const printWindow = window.open("", "_blank", "width=1100,height=800");
    if (!printWindow) {
      alert("Please allow popups to print the report.");
      return;
    }

    printWindow.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Pending Credits Report</title>
          <style>
            body { font-family: Arial, sans-serif; color: #111827; margin: 28px; }
            h1 { font-size: 22px; margin: 0 0 12px; }
            .meta { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 24px; margin-bottom: 18px; font-size: 13px; }
            .meta strong { display: inline-block; min-width: 110px; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; }
            th, td { border: 1px solid #d1d5db; padding: 8px; text-align: left; }
            th { background: #f3f4f6; font-weight: 700; }
            .right { text-align: right; }
            .total { margin-top: 14px; text-align: right; font-size: 16px; font-weight: 700; }
            .empty { padding: 24px; text-align: center; color: #6b7280; border: 1px solid #d1d5db; }
            @media print {
              body { margin: 16mm; }
              button { display: none; }
            }
          </style>
        </head>
        <body>
          <h1>Pending Credits Report</h1>
          <div class="meta">
            <div><strong>Company:</strong> ${escapeHtml(companyLabel)}</div>
            <div><strong>Staff:</strong> ${escapeHtml(staffLabel)}</div>
            <div><strong>Generated:</strong> ${escapeHtml(generatedOn)}</div>
            <div><strong>Total Balance:</strong> Rs. ${totalCreditDuesAmount.toFixed(2)}</div>
          </div>
          ${filteredCredits.length > 0
        ? ` <table>
        <thead>
          <tr>
            <th>Sr No</th>
            <th>Sale ID</th>
            <th>Invoice No</th>
            <th>Outlet Name</th>
            <th>ERP ID</th>
            <th class="right">Outstanding Balance</th>
            <th>Issue Date</th>
            <th>Due Date</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>`
        : `<div class="empty">No outstanding credits found for this filter.</div>`
      }
          <div class="total">Total Balance: Rs. ${totalCreditDuesAmount.toFixed(2)}</div>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  };

  const handlePrintAreaWisePdf = () => {
    const companyLabel = selectedCompanyName || "All Companies";
    const staffLabel = selectedStaffName || "All Staff";
    const areaLabel = selectedArea || "All Areas";
    const generatedOn = new Date().toLocaleString("en-GB");
    const dueRangeLabel =
      dueDateFrom || dueDateTo
        ? `${formatDate(dueDateFrom || dueDateTo)} to ${formatDate(dueDateTo || dueDateFrom)}`
        : "All Due Dates";

    const groupedByArea = groupCreditsByArea(filteredCredits);
    const areaNames = Object.keys(groupedByArea).sort((a, b) => a.localeCompare(b));
    const totalAmount = filteredCredits.reduce((sum, credit) => sum + (Number(credit.balance_amount) || 0), 0);

    let tablesHtml = "";
    if (areaNames.length === 0) {
      tablesHtml = `<div class="empty">No outstanding credits found for this filter.</div>`;
    } else {
      areaNames.forEach((areaName) => {
        const areaCredits = [...groupedByArea[areaName]].sort((a, b) =>
          (a.outlet_name || "").localeCompare(b.outlet_name || "")
        );
        const areaTotal = areaCredits.reduce((sum, credit) => sum + (Number(credit.balance_amount) || 0), 0);
        const rows = areaCredits
          .map(
            (credit, index) => `
              <tr>
                <td>${index + 1}</td>
                <td>${escapeHtml(credit.sticker_number || "N/A")}</td>
                <td>${escapeHtml(credit.invoice_number || "N/A")}</td>
                <td>${escapeHtml(credit.outlet_name || "N/A")}${previousStaffHtml(credit)}</td>
                <td>${escapeHtml(credit.contact_number || "N/A")}</td>
                <td>${escapeHtml(formatDate(credit.sale_date))}</td>
                <td>${escapeHtml(calcDueDate(credit.sale_date, credit.credit_days))}</td>
                <td class="right">Rs. ${Number(credit.balance_amount || 0).toFixed(2)}</td>
              </tr>
            `
          )
          .join("");

        tablesHtml += `
          <div class="area-section">
            <h2>Area: ${escapeHtml(areaName)}</h2>
            <table>
              <thead>
                <tr>
                  <th style="width: 6%">Sr</th>
                  <th style="width: 12%">Sale ID</th>
                  <th style="width: 14%">Invoice</th>
                  <th>Outlet Name</th>
                  <th style="width: 14%">Contact</th>
                  <th style="width: 12%">Issue Date</th>
                  <th style="width: 12%">Due Date</th>
                  <th style="width: 16%" class="right">Balance</th>
                </tr>
              </thead>
              <tbody>
                ${rows}
                <tr class="area-total-row">
                  <td colspan="7" class="right"><strong>Total for ${escapeHtml(areaName)}</strong></td>
                  <td class="right"><strong>Rs. ${areaTotal.toFixed(2)}</strong></td>
                </tr>
              </tbody>
            </table>
          </div>
        `;
      });
    }

    const printWindow = window.open("", "_blank", "width=1100,height=800");
    if (!printWindow) {
      alert("Please allow popups to print the report.");
      return;
    }

    printWindow.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Area Wise Credit Due Report</title>
          <style>
            body { font-family: Arial, sans-serif; color: #111827; margin: 28px; line-height: 1.4; }
            h1 { font-size: 20px; margin: 0 0 4px; color: #1e3a8a; }
            h2 { font-size: 14px; margin: 16px 0 6px; color: #1f2937; border-bottom: 2px solid #e5e7eb; padding-bottom: 4px; }
            .meta { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 20px; margin-bottom: 20px; font-size: 13px; background: #f8fafc; padding: 12px; border-radius: 6px; border: 1px solid #e2e8f0; }
            .meta strong { display: inline-block; min-width: 120px; color: #475569; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 8px; }
            th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
            th { background: #f1f5f9; font-weight: 700; color: #334155; }
            .right { text-align: right; }
            .area-section { margin-bottom: 24px; page-break-inside: avoid; }
            .area-total-row { background: #f8fafc; }
            .grand-total { margin-top: 20px; padding: 12px; text-align: right; font-size: 16px; font-weight: 700; background: #e0f2fe; color: #0369a1; border-radius: 6px; border: 1px solid #bae6fd; }
            .empty { padding: 30px; text-align: center; color: #64748b; border: 1px solid #cbd5e1; border-radius: 6px; }
            @media print {
              body { margin: 12mm; }
              button { display: none; }
            }
          </style>
        </head>
        <body>
          <h1>Area-Wise Credit Due Report</h1>
          <div style="color: #4b5563; font-size: 12px; margin-bottom: 12px;">Pending credits filtered by staff, area, and due date range.</div>
          <div class="meta">
            <div><strong>Company:</strong> ${escapeHtml(companyLabel)}</div>
            <div><strong>Staff:</strong> ${escapeHtml(staffLabel)}</div>
            <div><strong>Area:</strong> ${escapeHtml(areaLabel)}</div>
            <div><strong>Due Date Range:</strong> ${escapeHtml(dueRangeLabel)}</div>
            <div><strong>Generated:</strong> ${escapeHtml(generatedOn)}</div>
            <div><strong>Total Balance:</strong> Rs. ${totalAmount.toFixed(2)}</div>
          </div>
          ${tablesHtml}
          ${filteredCredits.length > 0 ? `<div class="grand-total">Grand Total Credit Due: Rs. ${totalAmount.toFixed(2)}</div>` : ""}
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  };

  const handlePrintTomorrowCollection = () => {
    const tomorrowCredits = sortTomorrowCollectionCredits(
      filteredCredits.filter(isTomorrowOrMissedCollection)
    );

    const grouped = groupCreditsByStaff(tomorrowCredits);
    const staffNames = Object.keys(grouped).sort();

    const companyLabel = selectedCompanyName || "All Companies";
    const staffLabel = selectedStaffName || "All Staff";
    const generatedOn = new Date().toLocaleString("en-GB");
    const grandTotal = tomorrowCredits.reduce((sum, c) => sum + (Number(c.balance_amount) || 0), 0);
    const missedCount = tomorrowCredits.filter((c) => {
      const diff = getDiffDays(c.sale_date, c.credit_days);
      return diff !== null && diff < 0;
    }).length;
    const tomorrowCount = tomorrowCredits.length - missedCount;

    let tablesHtml = "";
    if (staffNames.length === 0) {
      tablesHtml = `<div class="empty">No tomorrow or missed collections found.</div>`;
    } else {
      staffNames.forEach((staffName) => {
        const staffCredits = sortTomorrowCollectionCredits(grouped[staffName]);
        const staffTotal = staffCredits.reduce((sum, c) => sum + (Number(c.balance_amount) || 0), 0);
        const rows = staffCredits.map((c, idx) => `
          <tr>
            <td>${idx + 1}</td>
            <td>${escapeHtml(c.sticker_number || "N/A")}</td>
            <td>${escapeHtml(c.invoice_number || "N/A")}</td>
            <td>${escapeHtml(c.outlet_name || "N/A")}${previousStaffHtml(c)}</td>
            <td>${escapeHtml(c.contact_number || "N/A")}</td>
            <td>${escapeHtml(c.outlet_erp_id || "N/A")}</td>
            <td>${escapeHtml(formatDate(c.sale_date))}</td>
            <td>${escapeHtml(calcDueDate(c.sale_date, c.credit_days))}</td>
            <td>${escapeHtml(getCollectionDueLabel(c))}</td>
            <td class="right">Rs. ${Number(c.balance_amount || 0).toFixed(2)}</td>
          </tr>
        `).join("");

        tablesHtml += `
          <div class="staff-section">
            <h2>Staff: ${escapeHtml(staffName)}</h2>
            <table>
              <thead>
                <tr>
                  <th style="width: 5%">Sr</th>
                  <th style="width: 12%">Sale ID</th>
                  <th style="width: 15%">Invoice</th>
                  <th>Outlet Name</th>
                  <th style="width: 12%">Contact Number</th>
                  <th style="width: 12%">ERP ID</th>
                  <th style="width: 12%">Issue Date</th>
                  <th style="width: 12%">Due Date</th>
                  <th style="width: 14%">Status</th>
                  <th style="width: 14%" class="right">Balance</th>
                </tr>
              </thead>
              <tbody>
                ${rows}
                <tr class="staff-total-row">
                  <td colspan="9" class="right"><strong>Total for ${escapeHtml(staffName)}</strong></td>
                  <td class="right"><strong>Rs. ${staffTotal.toFixed(2)}</strong></td>
                </tr>
              </tbody>
            </table>
          </div>
        `;
      });
    }

    const printWindow = window.open("", "_blank", "width=1100,height=800");
    if (!printWindow) {
      alert("Please allow popups to print the report.");
      return;
    }

    printWindow.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Staff Wise Tomorrow + Missed Collection Report</title>
          <style>
            body { font-family: Arial, sans-serif; color: #111827; margin: 28px; line-height: 1.4; }
            h1 { font-size: 20px; margin: 0 0 4px; text-transform: uppercase; color: #1e3a8a; }
            h2 { font-size: 14px; margin: 16px 0 6px; color: #1f2937; border-bottom: 2px solid #e5e7eb; padding-bottom: 4px; }
            .meta { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 20px; margin-bottom: 20px; font-size: 13px; background: #f8fafc; padding: 12px; border-radius: 6px; border: 1px solid #e2e8f0; }
            .meta strong { display: inline-block; min-width: 120px; color: #475569; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 8px; }
            th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
            th { background: #f1f5f9; font-weight: 700; color: #334155; }
            .right { text-align: right; }
            .staff-section { margin-bottom: 24px; page-break-inside: avoid; }
            .staff-total-row { background: #f8fafc; }
            .grand-total { margin-top: 20px; padding: 12px; text-align: right; font-size: 16px; font-weight: 700; background: #e0f2fe; color: #0369a1; border-radius: 6px; border: 1px solid #bae6fd; }
            .empty { padding: 30px; text-align: center; color: #64748b; border: 1px solid #cbd5e1; border-radius: 6px; }
            @media print {
              body { margin: 12mm; }
              button { display: none; }
            }
          </style>
        </head>
        <body>
          <h1>Staff-Wise Tomorrow + Missed Collection Report</h1>
          <div style="color: #4b5563; font-size: 12px; margin-bottom: 12px;">Report of pending credit balances due tomorrow and previously missed overdue collections.</div>
          <div class="meta">
            <div><strong>Company:</strong> ${escapeHtml(companyLabel)}</div>
            <div><strong>Staff:</strong> ${escapeHtml(staffLabel)}</div>
            <div><strong>Report Date:</strong> ${escapeHtml(new Date(Date.now() + 86400000).toLocaleDateString("en-GB"))} (Tomorrow)</div>
            <div><strong>Generated:</strong> ${escapeHtml(generatedOn)}</div>
            <div><strong>Missed:</strong> ${missedCount}</div>
            <div><strong>Tomorrow:</strong> ${tomorrowCount}</div>
          </div>
          ${tablesHtml}
          ${tomorrowCredits.length > 0 ? `<div class="grand-total">Grand Total Tomorrow + Missed Collection: Rs. ${grandTotal.toFixed(2)}</div>` : ""}
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  };

  const handleDownloadTomorrowCollection = () => {
    const tomorrowCredits = sortTomorrowCollectionCredits(
      filteredCredits.filter(isTomorrowOrMissedCollection)
    );

    let csv = "Sr No,Staff Name,Previous Employee,Sale ID,Invoice No,Outlet Name,Contact Number,ERP ID,Issue Date,Due Date,Status,Outstanding Balance\n";
    tomorrowCredits.forEach((c, idx) => {
      csv += `${idx + 1},${csvText(currentStaffName(c))},${csvText(c.previous_staff_name)},` +
        `"${(c.sticker_number || "").replace(/"/g, '""')}",` +
        `"${(c.invoice_number || "").replace(/"/g, '""')}",` +
        `"${(c.outlet_name || "").replace(/"/g, '""')}",` +
        `"${(c.contact_number || "").replace(/"/g, '""')}",` +
        `"${(c.outlet_erp_id || "").replace(/"/g, '""')}",` +
        `"${formatDate(c.sale_date)}",` +
        `"${calcDueDate(c.sale_date, c.credit_days)}",` +
        `"${getCollectionDueLabel(c).replace(/"/g, '""')}",` +
        `${Number(c.balance_amount || 0).toFixed(2)}\n`;
    });

    const total = tomorrowCredits.reduce((sum, c) => sum + (Number(c.balance_amount) || 0), 0);
    csv += `,,,,,,,,,,,Total: Rs. ${total.toFixed(2)}\n`;

    downloadCSV("Tomorrow_Missed_Collection_Report.csv", csv);
  };

  const handlePrintNext2DaysCollection = () => {
    const next2DaysCredits = filteredCredits.filter((c) => {
      const diff = getDiffDays(c.sale_date, c.credit_days);
      return diff === 1 || diff === 2;
    });

    const grouped = groupCreditsByStaff(next2DaysCredits);
    const staffNames = Object.keys(grouped).sort();

    const companyLabel = selectedCompanyName || "All Companies";
    const staffLabel = selectedStaffName || "All Staff";
    const generatedOn = new Date().toLocaleString("en-GB");
    const grandTotal = next2DaysCredits.reduce((sum, c) => sum + (Number(c.balance_amount) || 0), 0);

    let tablesHtml = "";
    if (staffNames.length === 0) {
      tablesHtml = `<div class="empty">No collections due in the next 2 days.</div>`;
    } else {
      staffNames.forEach((staffName) => {
        const staffCredits = grouped[staffName];
        const staffTotal = staffCredits.reduce((sum, c) => sum + (Number(c.balance_amount) || 0), 0);
        const rows = staffCredits.map((c, idx) => {
          const diff = getDiffDays(c.sale_date, c.credit_days);
          const dueInLabel = diff === 1 ? "Tomorrow" : "In 2 Days";
          return `
            <tr>
              <td>${idx + 1}</td>
              <td>${escapeHtml(c.sticker_number || "N/A")}</td>
              <td>${escapeHtml(c.invoice_number || "N/A")}</td>
              <td>${escapeHtml(c.outlet_name || "N/A")}${previousStaffHtml(c)}</td>
              <td>${escapeHtml(c.contact_number || "N/A")}</td>
              <td>${escapeHtml(c.outlet_erp_id || "N/A")}</td>
              <td>${escapeHtml(formatDate(c.sale_date))}</td>
              <td>${escapeHtml(calcDueDate(c.sale_date, c.credit_days))} (${dueInLabel})</td>
              <td class="right">Rs. ${Number(c.balance_amount || 0).toFixed(2)}</td>
            </tr>
          `;
        }).join("");

        tablesHtml += `
          <div class="staff-section">
            <h2>Staff: ${escapeHtml(staffName)}</h2>
            <table>
              <thead>
                <tr>
                  <th style="width: 5%">Sr</th>
                  <th style="width: 12%">Sale ID</th>
                  <th style="width: 15%">Invoice</th>
                  <th>Outlet Name</th>
                  <th style="width: 12%">Contact Number</th>
                  <th style="width: 12%">ERP ID</th>
                  <th style="width: 14%">Issue Date</th>
                  <th style="width: 20%">Due Date</th>
                  <th style="width: 16%" class="right">Balance</th>
                </tr>
              </thead>
              <tbody>
                ${rows}
                <tr class="staff-total-row">
                  <td colspan="7" class="right"><strong>Total for ${escapeHtml(staffName)}</strong></td>
                  <td class="right"><strong>Rs. ${staffTotal.toFixed(2)}</strong></td>
                </tr>
              </tbody>
            </table>
          </div>
        `;
      });
    }

    const printWindow = window.open("", "_blank", "width=1100,height=800");
    if (!printWindow) {
      alert("Please allow popups to print the report.");
      return;
    }

    printWindow.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Staff Wise Next 2 Days Collection Report</title>
          <style>
            body { font-family: Arial, sans-serif; color: #111827; margin: 28px; line-height: 1.4; }
            h1 { font-size: 20px; margin: 0 0 4px; text-transform: uppercase; color: #0f766e; }
            h2 { font-size: 14px; margin: 16px 0 6px; color: #1f2937; border-bottom: 2px solid #e5e7eb; padding-bottom: 4px; }
            .meta { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 20px; margin-bottom: 20px; font-size: 13px; background: #f0fdfa; padding: 12px; border-radius: 6px; border: 1px solid #99f6e4; }
            .meta strong { display: inline-block; min-width: 120px; color: #0f766e; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 8px; }
            th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
            th { background: #f0fdfa; font-weight: 700; color: #0f766e; }
            .right { text-align: right; }
            .staff-section { margin-bottom: 24px; page-break-inside: avoid; }
            .staff-total-row { background: #f0fdfa; }
            .grand-total { margin-top: 20px; padding: 12px; text-align: right; font-size: 16px; font-weight: 700; background: #ccfbf1; color: #0f766e; border-radius: 6px; border: 1px solid #99f6e4; }
            .empty { padding: 30px; text-align: center; color: #64748b; border: 1px solid #cbd5e1; border-radius: 6px; }
            @media print {
              body { margin: 12mm; }
              button { display: none; }
            }
          </style>
        </head>
        <body>
          <h1>Staff-Wise Next 2 Days Collection Report</h1>
          <div style="color: #4b5563; font-size: 12px; margin-bottom: 12px;">Report of pending credit balances due in the next 2 days (tomorrow and day after tomorrow).</div>
          <div class="meta">
            <div><strong>Company:</strong> ${escapeHtml(companyLabel)}</div>
            <div><strong>Staff:</strong> ${escapeHtml(staffLabel)}</div>
            <div><strong>Generated:</strong> ${escapeHtml(generatedOn)}</div>
            <div><strong>Total Collection:</strong> Rs. ${grandTotal.toFixed(2)}</div>
          </div>
          ${tablesHtml}
          ${next2DaysCredits.length > 0 ? `<div class="grand-total">Grand Total Next 2 Days Collection: Rs. ${grandTotal.toFixed(2)}</div>` : ""}
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  };

  const handleDownloadNext2DaysCollection = () => {
    const next2DaysCredits = filteredCredits.filter((c) => {
      const diff = getDiffDays(c.sale_date, c.credit_days);
      return diff === 1 || diff === 2;
    });

    next2DaysCredits.sort((a, b) => currentStaffName(a).localeCompare(currentStaffName(b)));

    let csv = "Sr No,Staff Name,Previous Employee,Sale ID,Invoice No,Outlet Name,Contact Number,ERP ID,Issue Date,Due Date,Outstanding Balance\n";
    next2DaysCredits.forEach((c, idx) => {
      csv += `${idx + 1},${csvText(currentStaffName(c))},${csvText(c.previous_staff_name)},` +
        `"${(c.sticker_number || c.bp_sale_id || "").replace(/"/g, '""')}",` +
        `"${(c.invoice_number || "").replace(/"/g, '""')}",` +
        `"${(c.outlet_name || "").replace(/"/g, '""')}",` +
        `"${(c.contact_number || "").replace(/"/g, '""')}",` +
        `"${(c.outlet_erp_id || "").replace(/"/g, '""')}",` +
        `"${formatDate(c.sale_date)}",` +
        `"${calcDueDate(c.sale_date, c.credit_days)}",` +
        `${Number(c.balance_amount || 0).toFixed(2)}\n`;
    });

    const total = next2DaysCredits.reduce((sum, c) => sum + (Number(c.balance_amount) || 0), 0);
    csv += `,,,,,,,,,,,Total: Rs. ${total.toFixed(2)}\n`;

    downloadCSV("Next_2_Days_Collection_Report.csv", csv);
  };

  const handlePrintOverdueReport = () => {
    const overdueCredits = filteredCredits.filter((c) => {
      const diff = getDiffDays(c.sale_date, c.credit_days);
      return diff !== null && diff < 0;
    });

    const grouped = groupCreditsByStaff(overdueCredits);
    const staffNames = Object.keys(grouped).sort();

    const companyLabel = selectedCompanyName || "All Companies";
    const staffLabel = selectedStaffName || "All Staff";
    const generatedOn = new Date().toLocaleString("en-GB");
    const grandTotal = overdueCredits.reduce((sum, c) => sum + (Number(c.balance_amount) || 0), 0);

    let tablesHtml = "";
    if (staffNames.length === 0) {
      tablesHtml = `<div class="empty">No overdue credits found.</div>`;
    } else {
      staffNames.forEach((staffName) => {
        const staffCredits = grouped[staffName];
        const staffTotal = staffCredits.reduce((sum, c) => sum + (Number(c.balance_amount) || 0), 0);
        const rows = staffCredits.map((c, idx) => {
          const diff = getDiffDays(c.sale_date, c.credit_days);
          const overdueDays = diff ? Math.abs(diff) : 0;
          return `
            <tr>
              <td>${idx + 1}</td>
              <td>${escapeHtml(c.sticker_number || c.bp_sale_id || "N/A")}</td>
              <td>${escapeHtml(c.invoice_number || "N/A")}</td>
              <td>${escapeHtml(c.outlet_name || "N/A")}${previousStaffHtml(c)}</td>
              <td>${escapeHtml(c.contact_number || "N/A")}</td>
              <td>${escapeHtml(c.outlet_erp_id || "N/A")}</td>
              <td>${escapeHtml(formatDate(c.sale_date))}</td>
              <td>${escapeHtml(calcDueDate(c.sale_date, c.credit_days))}</td>
              <td class="right">${overdueDays} days</td>
              <td class="right">Rs. ${Number(c.balance_amount || 0).toFixed(2)}</td>
            </tr>
          `;
        }).join("");

        tablesHtml += `
          <div class="staff-section">
            <h2>Staff: ${escapeHtml(staffName)}</h2>
            <table>
              <thead>
                <tr>
                  <th style="width: 5%">Sr</th>
                  <th style="width: 12%">Sale ID</th>
                  <th style="width: 15%">Invoice</th>
                  <th>Outlet Name</th>
                  <th style="width: 12%">Contact Number</th>
                  <th style="width: 12%">ERP ID</th>
                  <th style="width: 14%">Issue Date</th>
                  <th style="width: 14%">Due Date</th>
                  <th style="width: 12%" class="right">Overdue</th>
                  <th style="width: 16%" class="right">Balance</th>
                </tr>
              </thead>
              <tbody>
                ${rows}
                <tr class="staff-total-row">
                  <td colspan="8" class="right"><strong>Total Overdue for ${escapeHtml(staffName)}</strong></td>
                  <td class="right"><strong>Rs. ${staffTotal.toFixed(2)}</strong></td>
                </tr>
              </tbody>
            </table>
          </div>
        `;
      });
    }

    const printWindow = window.open("", "_blank", "width=1100,height=800");
    if (!printWindow) {
      alert("Please allow popups to print the report.");
      return;
    }

    printWindow.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Staff Wise Overdue Report</title>
          <style>
            body { font-family: Arial, sans-serif; color: #111827; margin: 28px; line-height: 1.4; }
            h1 { font-size: 20px; margin: 0 0 4px; text-transform: uppercase; color: #dc2626; }
            h2 { font-size: 14px; margin: 16px 0 6px; color: #1f2937; border-bottom: 2px solid #e5e7eb; padding-bottom: 4px; }
            .meta { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 20px; margin-bottom: 20px; font-size: 13px; background: #fef2f2; padding: 12px; border-radius: 6px; border: 1px solid #fecaca; }
            .meta strong { display: inline-block; min-width: 120px; color: #991b1b; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 8px; }
            th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
            th { background: #fef2f2; font-weight: 700; color: #991b1b; }
            .right { text-align: right; }
            .staff-section { margin-bottom: 24px; page-break-inside: avoid; }
            .staff-total-row { background: #fef2f2; }
            .grand-total { margin-top: 20px; padding: 12px; text-align: right; font-size: 16px; font-weight: 700; background: #fef2f2; color: #b91c1c; border-radius: 6px; border: 1px solid #fca5a5; }
            .empty { padding: 30px; text-align: center; color: #64748b; border: 1px solid #cbd5e1; border-radius: 6px; }
            @media print {
              body { margin: 12mm; }
              button { display: none; }
            }
          </style>
        </head>
        <body>
          <h1>Staff-Wise Overdue Report</h1>
          <div style="color: #4b5563; font-size: 12px; margin-bottom: 12px;">Report of pending credit balances past their due date.</div>
          <div class="meta">
            <div><strong>Company:</strong> ${escapeHtml(companyLabel)}</div>
            <div><strong>Staff:</strong> ${escapeHtml(staffLabel)}</div>
            <div><strong>Generated:</strong> ${escapeHtml(generatedOn)}</div>
            <div><strong>Total Overdue:</strong> Rs. ${grandTotal.toFixed(2)}</div>
          </div>
          ${tablesHtml}
          ${overdueCredits.length > 0 ? `<div class="grand-total">Grand Total Overdue for Staff: Rs. ${grandTotal.toFixed(2)}</div>` : ""}
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  };

  const handleDownloadOverdueReport = () => {
    const overdueCredits = filteredCredits.filter((c) => {
      const diff = getDiffDays(c.sale_date, c.credit_days);
      return diff !== null && diff < 0;
    });

    overdueCredits.sort((a, b) => currentStaffName(a).localeCompare(currentStaffName(b)));

    let csv = "Sr No,Staff Name,Previous Employee,Sale ID,Invoice No,Outlet Name,Contact Number,ERP ID,Issue Date,Due Date,Overdue Days,Outstanding Balance\n";
    overdueCredits.forEach((c, idx) => {
      const diff = getDiffDays(c.sale_date, c.credit_days);
      const overdueDays = diff ? Math.abs(diff) : 0;
      csv += `${idx + 1},${csvText(currentStaffName(c))},${csvText(c.previous_staff_name)},` +
        `"${(c.sticker_number || "").replace(/"/g, '""')}",` +
        `"${(c.invoice_number || "").replace(/"/g, '""')}",` +
        `"${(c.outlet_name || "").replace(/"/g, '""')}",` +
        `"${(c.contact_number || "").replace(/"/g, '""')}",` +
        `"${(c.outlet_erp_id || "").replace(/"/g, '""')}",` +
        `"${formatDate(c.sale_date)}",` +
        `"${calcDueDate(c.sale_date, c.credit_days)}",` +
        `${overdueDays},` +
        `${Number(c.balance_amount || 0).toFixed(2)}\n`;
    });

    const total = overdueCredits.reduce((sum, c) => sum + (Number(c.balance_amount) || 0), 0);
    csv += `,,,,,,,,,,,Total: Rs. ${total.toFixed(2)}\n`;

    downloadCSV("Staff_Wise_Overdue_Report.csv", csv);
  };

  const typedCompanyOptions = companyOptions.filter((company) =>
    companyMatchesType(company, companyType)
  );
  const handleCompanyTypeChange = (type) => {
    setCompanyType(type);
    if (selectedCompanyId && type && !companyMatchesType(selectedCompanyId, type)) {
      handleCompanyChange("");
    }
  };

  return (
    <DashboardLayout>
      <DashboardNavbar />
      <MDBox pt={6} pb={3}>
        <Grid container spacing={6}>
          <Grid item xs={12}>
            <Card>
              <MDBox
                mx={2}
                mt={-3}
                py={3}
                px={2}
                variant="gradient"
                bgColor="info"
                borderRadius="lg"
                coloredShadow="info"
              >
                <MDTypography variant="h6" color="white">
                  Pending Credits Tracker
                </MDTypography>
              </MDBox>

              <MDBox px={3} pt={3} pb={1}>
                <Grid container spacing={2} alignItems="center">
                  <Grid item xs={12} md={6} lg={3}>
                    <MDInput
                      type="text"
                      label="Search Outlet, Area, Contact, Invoice, Staff, or Sale ID..."
                      fullWidth
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </Grid>
                  <Grid item xs={12} md={6} lg={3}>
                    <CompanyTypeSelect
                      id="credit-company-type"
                      value={companyType}
                      onChange={handleCompanyTypeChange}
                    />
                  </Grid>
                  <Grid item xs={12} md={6} lg={3}>
                    <FormControl size="small" fullWidth>
                      <InputLabel id="credit-company-filter-label">Company</InputLabel>
                      <Select
                        labelId="credit-company-filter-label"
                        value={selectedCompanyId}
                        label="Company"
                        onChange={(e) => handleCompanyChange(e.target.value)}
                        sx={{ height: 44 }}
                      >
                        <MenuItem value="" disabled>
                          Select Company
                        </MenuItem>
                        {typedCompanyOptions.map((company) => (
                          <MenuItem key={company.id} value={company.id}>
                            {company.name}
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  </Grid>
                  <Grid item xs={12} md={6} lg={3}>
                    <FormControl size="small" fullWidth disabled={!selectedCompanyId}>
                      <InputLabel id="credit-staff-filter-label">Staff</InputLabel>
                      <Select
                        labelId="credit-staff-filter-label"
                        value={selectedStaffId}
                        label="Staff"
                        onChange={(e) => handleStaffChange(e.target.value)}
                        sx={{ height: 44 }}
                      >
                        <MenuItem value="" disabled>
                          {selectedCompanyId ? "Select Staff" : "Choose Company First"}
                        </MenuItem>
                        {staffOptions.map((staff) => (
                          <MenuItem key={staff.id} value={staff.id}>
                            {staff.name}
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  </Grid>
                  <Grid item xs={12} md={6} lg={3}>
                    <FormControl size="small" fullWidth disabled={!selectedStaffId}>
                      <InputLabel id="credit-area-filter-label">Area</InputLabel>
                      <Select
                        labelId="credit-area-filter-label"
                        value={selectedArea}
                        label="Area"
                        onChange={(e) => setSelectedArea(e.target.value)}
                        sx={{ height: 44 }}
                      >
                        <MenuItem value="" disabled>
                          {selectedStaffId ? "Select Area" : "Choose Staff First"}
                        </MenuItem>
                        {areaOptions.map((area) => (
                          <MenuItem key={area} value={area}>
                            {area}
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  </Grid>
                  <Grid item xs={12} md={6} lg={3}>
                    <MDInput
                      type="date"
                      label="Due Date From"
                      fullWidth
                      InputLabelProps={{ shrink: true }}
                      value={dueDateFrom}
                      onChange={(e) => setDueDateFrom(e.target.value)}
                    />
                  </Grid>
                  <Grid item xs={12} md={6} lg={3}>
                    <MDInput
                      type="date"
                      label="Due Date To"
                      fullWidth
                      InputLabelProps={{ shrink: true }}
                      value={dueDateTo}
                      onChange={(e) => setDueDateTo(e.target.value)}
                    />
                  </Grid>
                  <Grid item xs={12} md={6} lg={3}>
                    <FormControl size="small" fullWidth>
                      <InputLabel id="credit-photo-filter-label">Invoice Upload</InputLabel>
                      <Select
                        labelId="credit-photo-filter-label"
                        value={photoFilter}
                        label="Invoice Upload"
                        onChange={(e) => setPhotoFilter(e.target.value)}
                        displayEmpty
                        sx={{ height: 44 }}
                      >
                        <MenuItem value="">All ({baseFilteredCredits.length})</MenuItem>
                        <MenuItem value="missing">Not Uploaded ({missingPhotoCredits.length})</MenuItem>
                        <MenuItem value="uploaded">Uploaded ({uploadedPhotoCount})</MenuItem>
                      </Select>
                    </FormControl>
                  </Grid>
                  {showPrintButton && (
                    <Grid item xs={6} md={4} lg={2}>
                      {/* <MDButton
                        color="dark"
                        variant="outlined"
                        fullWidth */}
                      {/* onClick={handlePrintPdf}
                        disabled={filteredCredits.length === 0}
                        sx={{ height: 44 }} */}
                      {/* > */}
                      <IoPrintOutline onClick={() => handlePrintPdf()} disabled={filteredCredits.length === 0}
                        style={{ cursor: "pointer" }} color="#6C9CF0" size={20} />

                      {/* </MDButton> */}
                    </Grid>
                  )}
                  {selectedStaffId && (
                    <Grid item xs={12} md={6} lg={3}>
                      <MDButton
                        color="info"
                        variant="gradient"
                        fullWidth
                        onClick={handlePrintAreaWisePdf}
                        disabled={filteredCredits.length === 0}
                        sx={{ height: 44 }}
                      >
                        <Icon sx={{ mr: 0.5 }}>print</Icon> Area Wise PDF
                      </MDButton>
                    </Grid>
                  )}

                  <Grid item xs={6} md={3} lg={2}>
                    <MDBox display="flex" justifyContent={{ xs: "flex-start", md: "flex-end" }}>
                      <MDBox
                        px={2}
                        py={1.25}
                        borderRadius="lg"
                        sx={{ backgroundColor: "#fef2f2", border: "1px solid #fecaca" }}
                      >
                        <MDTypography variant="caption" color="text">
                          {totalCreditLabel}
                        </MDTypography>
                        <MDTypography variant="h5" color="error" fontWeight="bold">
                          ₹{totalCreditDuesAmount.toFixed(2)}
                        </MDTypography>
                        <MDTypography variant="caption" color="text" display="block" mt={0.5}>
                          {selectedStaffName || "All Staff"} · {selectedAreaLabel}
                        </MDTypography>
                      </MDBox>
                    </MDBox>
                  </Grid>
                </Grid>
              </MDBox>

              {photoFilter === "missing" && (
                <MDBox px={3} pt={1} pb={2}>
                  <MDTypography variant="subtitle2" fontWeight="bold" color="text" mb={1}>
                    Invoice not uploaded — by staff ({missingPhotoCredits.length} bills):
                  </MDTypography>
                  {missingPhotoByStaff.length === 0 ? (
                    <MDTypography variant="caption" color="success">
                      Every credit in this view has its invoice uploaded.
                    </MDTypography>
                  ) : (
                    <MDBox display="flex" gap={1} flexWrap="wrap">
                      {missingPhotoByStaff.map((staff) => (
                        <Chip
                          key={staff.key}
                          color="error"
                          variant="outlined"
                          size="small"
                          label={`${staff.name}: ${staff.count} bill${staff.count === 1 ? "" : "s"} · ₹${staff.amount.toFixed(2)}`}
                          onClick={() => setSearchQuery(staff.name === "Unknown staff" ? "" : staff.name)}
                        />
                      ))}
                    </MDBox>
                  )}
                </MDBox>
              )}

              <MDBox px={3} pt={1} pb={2} display="flex" flexDirection="column" gap={1.5} sx={{ borderBottom: "1px solid #f0f2f5" }}>
                <MDTypography variant="subtitle2" fontWeight="bold" color="text">
                  Staff-Wise Reports:
                </MDTypography>
                <MDBox display="flex" gap={2} flexWrap="wrap" alignItems="center">
                  {/* Tomorrow's Due Collection */}
                  <MDBox display="flex" gap={1} alignItems="center" sx={{ background: "#f8fafc", padding: "8px 12px", borderRadius: "8px", border: "1px solid #e2e8f0" }}>
                    <MDTypography variant="button" fontWeight="medium" color="dark" sx={{ mr: 1 }}>
                      Tomorrow + Missed:
                    </MDTypography>
                    <MDButton
                      color="info"
                      variant="gradient"
                      size="small"
                      onClick={handlePrintTomorrowCollection}
                      sx={{ py: 1 }}
                    >
                      <Icon sx={{ mr: 0.5 }}>print</Icon> Print
                    </MDButton>
                    <MDButton
                      color="info"
                      variant="outlined"
                      size="small"
                      onClick={handleDownloadTomorrowCollection}
                      sx={{ py: 1 }}
                    >
                      <Icon sx={{ mr: 0.5 }}>download</Icon> CSV
                    </MDButton>
                  </MDBox>

                  {/* Next 2 Days Due Collection */}
                  <MDBox display="flex" gap={1} alignItems="center" sx={{ background: "#f0fdfa", padding: "8px 12px", borderRadius: "8px", border: "1px solid #99f6e4" }}>
                    <MDTypography variant="button" fontWeight="medium" color="dark" sx={{ mr: 1 }}>
                      Next 2 Days Collection:
                    </MDTypography>
                    <MDButton
                      color="success"
                      variant="gradient"
                      size="small"
                      onClick={handlePrintNext2DaysCollection}
                      sx={{ py: 1 }}
                    >
                      <Icon sx={{ mr: 0.5 }}>print</Icon> Print
                    </MDButton>
                    <MDButton
                      color="success"
                      variant="outlined"
                      size="small"
                      onClick={handleDownloadNext2DaysCollection}
                      sx={{ py: 1 }}
                    >
                      <Icon sx={{ mr: 0.5 }}>download</Icon> CSV
                    </MDButton>
                  </MDBox>

                  {/* Overdue Credits */}
                  <MDBox display="flex" gap={1} alignItems="center" sx={{ background: "#fef2f2", padding: "8px 12px", borderRadius: "8px", border: "1px solid #fecaca" }}>
                    <MDTypography variant="button" fontWeight="medium" color="dark" sx={{ mr: 1 }}>
                      Overdue Report:
                    </MDTypography>
                    <MDButton
                      color="error"
                      variant="gradient"
                      size="small"
                      onClick={handlePrintOverdueReport}
                      sx={{ py: 1 }}
                    >
                      <Icon sx={{ mr: 0.5 }}>print</Icon> Print
                    </MDButton>
                    <MDButton
                      color="error"
                      variant="outlined"
                      size="small"
                      onClick={handleDownloadOverdueReport}
                      sx={{ py: 1 }}
                    >
                      <Icon sx={{ mr: 0.5 }}>download</Icon> CSV
                    </MDButton>
                  </MDBox>
                </MDBox>
              </MDBox>

              <MDBox pb={4} px={3}>
                <MDBox display="flex" flexWrap="wrap" gap={2} mb={1} sx={{ fontSize: "0.75rem", color: "#475569" }}>
                  {[
                    { label: "Invoice not uploaded", sx: { backgroundColor: "#fee2e2", border: "1px solid #fca5a5" } },
                    { label: "Invoice uploaded", sx: { backgroundColor: "#dbeafe", border: "1px solid #93c5fd" } },
                    { label: "Has remarks", sx: { backgroundColor: "#fee2e2", border: "1px solid #fca5a5", boxShadow: "inset 4px 0 0 #16a34a" } },
                  ].map((item) => (
                    <MDBox key={item.label} display="flex" alignItems="center" gap={0.75}>
                      <MDBox component="span" sx={{ width: 22, height: 14, borderRadius: "3px", ...item.sx }} />
                      {item.label}
                    </MDBox>
                  ))}
                </MDBox>
                <TableContainer
                  component={Paper}
                  sx={{ ...paginatedTableContainerSx, backgroundColor: "transparent" }}
                >
                  <Table stickyHeader size="small" sx={compactTableTextSx}>
                    <TableHead sx={paginatedTableHeadSx()}>
                      <TableRow>
                        <TableCell align="center" sx={{ ...paginatedTableHeadCellSx, width: 56 }}>
                          Sr No
                        </TableCell>
                        <TableCell align="left" sx={paginatedTableHeadCellSx}>Outlet Name</TableCell>
                        <TableCell align="center" sx={paginatedTableHeadCellSx}>Area</TableCell>
                        <TableCell align="center" sx={paginatedTableHeadCellSx}>ERP ID</TableCell>
                        <TableCell align="center" sx={paginatedTableHeadCellSx}>Contact No</TableCell>
                        <TableCell align="center" sx={paginatedTableHeadCellSx}>Sale ID</TableCell>
                        <TableCell align="center" sx={paginatedTableHeadCellSx}>Invoice No</TableCell>
                        <TableCell align="center" sx={paginatedTableHeadCellSx}>Staff</TableCell>
                        <TableCell align="center" sx={paginatedTableHeadCellSx}>Company</TableCell>
                        <TableCell align="center" sx={paginatedTableHeadCellSx}>Outstanding Balance</TableCell>
                        <TableCell align="center" sx={paginatedTableHeadCellSx}>Issue Date</TableCell>
                        <TableCell align="center" sx={paginatedTableHeadCellSx}>Due Date</TableCell>
                        <TableCell align="center" sx={paginatedTableHeadCellSx}>Status</TableCell>
                        <TableCell align="center" sx={paginatedTableHeadCellSx}>Action</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {paginatedCredits.map((credit, index) => (
                        <TableRow key={credit.id} sx={getCreditRowSx(credit)}>
                          <TableCell align="center">{(page - 1) * rowsPerPage + index + 1}</TableCell>
                          <TableCell align="left">{credit.outlet_name}</TableCell>
                          <TableCell align="center">{credit.location_name || "N/A"}</TableCell>
                          <TableCell align="center">{credit.outlet_erp_id || "N/A"}</TableCell>
                          <TableCell align="center">{credit.contact_number || "N/A"}</TableCell>
                          <TableCell align="center">{credit.sticker_number}</TableCell>
                          <TableCell align="center">
                            <MDBox display="flex" alignItems="center" gap={1} sx={{ whiteSpace: "nowrap", "& > *": { flexShrink: 0 } }}>
                              <span>{credit.invoice_number}</span>
                              {credit.credit_photo_url ? <>
                                <Tooltip title="Invoice uploaded"><Icon color="info" aria-label="Invoice uploaded">check_circle</Icon></Tooltip>
                                <CreditPhotoLink url={credit.credit_photo_url} />
                              </> : <Tooltip title="Upload invoice (max 1 MB)">
                                <IconButton size="small" color="info" aria-label="Upload credit invoice" onClick={() => setPhotoCredit(credit)}><Icon>upload_file</Icon></IconButton>
                              </Tooltip>}
                            </MDBox>
                          </TableCell>
                          <TableCell align="center">{credit.staff_name}</TableCell>
                          <TableCell align="center">{credit.company_name || "N/A"}</TableCell>
                          <TableCell
                            align="center"
                            sx={{ color: "error.main", fontWeight: "bold" }}
                          >
                            ₹{Number(credit.balance_amount).toFixed(2)}
                            {Number(credit.cheque_pending_amount) > 0 && (
                              <span style={{ display: "block", fontSize: "0.7rem", color: "#b45309" }}>
                                Cheque pending ₹{Number(credit.cheque_pending_amount).toFixed(2)}
                              </span>
                            )}
                          </TableCell>
                          <TableCell align="center">{formatDate(credit.sale_date)}</TableCell>
                          <TableCell align="center">
                            {calcDueDate(credit.sale_date, credit.credit_days)}
                          </TableCell>
                          <TableCell align="center">
                            {getStatus(credit.sale_date, credit.credit_days)}
                          </TableCell>
                          <TableCell align="center">
                            <MDBox display="flex" gap={0.5} justifyContent="center" alignItems="center">
                              <MDButton
                                color="info"
                                variant="outlined"
                                size="small"
                                onClick={() => openEditRemarks(credit)}
                              >
                                Remarks
                              </MDButton>
                              <Tooltip title={(Number(credit.remarks_count) || 0) > 0 ? "View remarks" : "No remarks yet"}>
                                <span>
                                  <IconButton
                                    size="small"
                                    color={(Number(credit.remarks_count) || 0) > 0 ? "info" : "default"}
                                    disabled={(Number(credit.remarks_count) || 0) === 0}
                                    onClick={() => openViewRemarks(credit)}
                                  >
                                    <Icon fontSize="small">visibility</Icon>
                                  </IconButton>
                                </span>
                              </Tooltip>
                            </MDBox>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  {filteredCredits.length === 0 && (
                    <MDBox mt={4} textAlign="center">
                      <MDTypography variant="body2" color="text">
                        No outstanding credits found in the system!
                      </MDTypography>
                    </MDBox>
                  )}
                  <TablePaginationFooter
                    page={page}
                    totalPages={totalPages}
                    total={filteredCredits.length}
                    onPageChange={setPage}
                    limit={rowsPerPage}
                    onLimitChange={setRowsPerPage}
                  />
                </TableContainer>
              </MDBox>
            </Card>
          </Grid>
        </Grid>
      </MDBox>
      <Footer />
      <Dialog open={Boolean(photoCredit)} onClose={() => { if (!photoUploading) setPhotoCredit(null); }} fullWidth maxWidth="sm">
        <DialogTitle>Upload credit invoice {photoCredit?.invoice_number}</DialogTitle>
        <DialogContent dividers>
          <MDTypography variant="body2">{photoCredit?.outlet_name}</MDTypography>
          {photoCredit && <CreditPhoto
            key={photoCredit.sale_id}
            api={API}
            saleId={Number(photoCredit.sale_id)}
            requiredForPayment={false}
            onBusyChange={setPhotoUploading}
            onUploaded={(url) => {
              const saleId = Number(photoCredit.sale_id);
              setCredits((rows) => rows.map((row) => Number(row.sale_id) === saleId ? { ...row, credit_photo_url: url } : row));
              setPhotoCredit(null);
            }}
          />}
        </DialogContent>
        <DialogActions><MDButton color="secondary" disabled={photoUploading} onClick={() => setPhotoCredit(null)}>Done</MDButton></DialogActions>
      </Dialog>

      <Dialog
        open={remarksDialog.open}
        onClose={closeRemarksDialog}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>
          {remarksDialog.mode === "view" ? "View Remarks" : "Add Remarks"}
        </DialogTitle>
        <DialogContent dividers>
          {remarksDialog.credit && (
            <MDBox mb={2}>
              <MDTypography variant="button" fontWeight="medium">
                {remarksDialog.credit.outlet_name} - {remarksDialog.credit.sticker_number} - {remarksDialog.credit.invoice_number}
              </MDTypography>
            </MDBox>
          )}
          {remarksDialog.mode === "view" ? (
            loadingRemarks ? (
              <MDTypography variant="body2" color="text">
                Loading remarks...
              </MDTypography>
            ) : remarksHistory.length > 0 ? (
              <Table size="small">
                <TableHead sx={{ display: "table-header-group" }}>
                  <TableRow>
                    <TableCell align="center" sx={{ fontWeight: "bold", width: 120 }}>
                      Date
                    </TableCell>
                    <TableCell align="left" sx={{ fontWeight: "bold" }}>
                      Remarks
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {remarksHistory.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell align="center">{formatDate(item.remark_date)}</TableCell>
                      <TableCell align="left" sx={{ whiteSpace: "pre-wrap" }}>
                        {item.remarks}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <MDTypography variant="body2" color="text">
                No remarks added.
              </MDTypography>
            )
          ) : (
            <MDBox>
              <MDBox mb={2}>
                <MDInput
                  type="date"
                  label="Remarks Date"
                  fullWidth
                  InputLabelProps={{ shrink: true }}
                  value={remarksDate}
                  onChange={(e) => setRemarksDate(e.target.value)}
                />
              </MDBox>
              <MDInput
                type="text"
                label="Remarks"
                fullWidth
                multiline
                rows={4}
                value={remarksText}
                onChange={(e) => setRemarksText(e.target.value)}
                placeholder="Enter follow-up notes, payment promise, etc."
              />
            </MDBox>
          )}
        </DialogContent>
        <DialogActions>
          <MDButton color="secondary" onClick={closeRemarksDialog}>
            {remarksDialog.mode === "view" ? "Close" : "Cancel"}
          </MDButton>
          {remarksDialog.mode === "edit" && (
            <MDButton
              color="info"
              variant="gradient"
              onClick={handleSaveRemarks}
              disabled={savingRemarks}
            >
              {savingRemarks ? "Saving..." : "Save"}
            </MDButton>
          )}
        </DialogActions>
      </Dialog>
    </DashboardLayout>
  );
}

export default CreditsPage;
