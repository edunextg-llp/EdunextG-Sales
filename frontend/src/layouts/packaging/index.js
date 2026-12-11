// Delivery Manager > Packaging: Tailwind CSS (no MUI). Sales sync, packer / save, remarks and history logic unchanged.
import { useState, useEffect, useCallback, useRef } from "react";

import SalesExcelButton from "components/SalesExcelButton";
import CompanyFilter from "components/CompanyFilter";
import { useAuth } from "context/AuthContext";
import { matchesSaleCompany } from "utils/companyFilter";

import DashboardLayout from "examples/LayoutContainers/DashboardLayout";
import DashboardNavbar from "examples/Navbars/DashboardNavbar";
import Footer from "examples/Footer";
import {
  enhancePackagingRow,
  isPackagingRowDirty,
  mergeSalesRows,
  useSalesPolling,
} from "utils/salesSync";
import { formatBpSaleId } from "utils/saleId";
import { ROWS_PER_PAGE } from "utils/tablePagination";
import {
  Card, Field, Icon, Modal, PageHeader, Pagination, SearchBox, StatBox, btn, fieldClass,
} from "components/tw";

const REMARK_CATEGORIES = [{ value: "pending_item", label: "Pending Item" }];

const ISSUE_TYPES = [
  { value: "cancel", label: "Cancel" },
  { value: "wrong_delivered", label: "Wrong Delivered" },
];

const remarkCategoryLabels = {
  pending_item: "Pending Item",
};

const issueTypeLabels = {
  cancel: "Cancel",
  wrong_delivered: "Wrong Delivered",
};

const emptyRemarkItemForm = () => ({
  itemName: "",
  wrongItem: "",
  originalItem: "",
  qty: "",
  amount: "",
  remarks: "",
});

const todayInputDate = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

function Packaging() {
  const { user } = useAuth() || {};
  // A packaging staff login packs the bills itself: "Packed by" is always that person.
  const selfPacker = user?.role === "packaging_staff" && user?.deliveryBoyId
    ? { id: Number(user.deliveryBoyId), name: user.username || "Me" }
    : null;
  const [dateFilterMode, setDateFilterMode] = useState("all");
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split("T")[0]);
  const [salesData, setSalesData] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [companyFilter, setCompanyFilter] = useState("");
  const [staffFilter, setStaffFilter] = useState("");
  const [bulkSaving, setBulkSaving] = useState(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [historyDialog, setHistoryDialog] = useState({ open: false, sale: null, history: [] });
  const [packerDialog, setPackerDialog] = useState({
    open: false,
    saleId: null,
    selectedPackerId: "",
    previousStatus: "",
    fromSave: false,
  });
  const [remarksDialog, setRemarksDialog] = useState({ open: false, sale: null });
  const [savedRemarks, setSavedRemarks] = useState([]);
  const [loadingRemarks, setLoadingRemarks] = useState(false);
  const [savingRemarks, setSavingRemarks] = useState(false);
  const [remarkCategory, setRemarkCategory] = useState("pending_item");
  const [issueType, setIssueType] = useState("");
  const [remarkItemForm, setRemarkItemForm] = useState(emptyRemarkItemForm());
  const [pendingRemarkItems, setPendingRemarkItems] = useState([]);
  const pendingRemarkIdRef = useRef(0);
  const [packagingStaff, setPackagingStaff] = useState([]);
  const [savingSaleIds, setSavingSaleIds] = useState(new Set());
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(ROWS_PER_PAGE);
  const recentlySavedRef = useRef(new Map());
  const API = (process.env.REACT_APP_API_URL);

  const statusLabels = {
    not_packing: "Not Packing",
    packing: "Packing In Progress",
    packing_done: "Packing Done",
    out_for_delivery: "Out for Delivery",
    delivered: "Delivered",
    cancelled: "Cancelled",
  };

  const formatDate = (value) => {
    if (!value) return "N/A";
    const dateOnly = String(value).split("T")[0].split(" ")[0];
    const parts = dateOnly.split("-");
    if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`;
    return value;
  };

  const formatDateTime = (value) => {
    if (!value) return "N/A";
    const [datePart, timePart = ""] = String(value).split(/[T ]/);
    return `${formatDate(datePart)}${timePart ? ` ${timePart.slice(0, 5)}` : ""}`;
  };

  const latestFetchRef = useRef(0);
  const fetchSales = useCallback(async ({ silent = false } = {}) => {
    // Polls can overlap on a slow server; only the newest request may update the list,
    // otherwise an older response (without just-added sales) overwrites a newer one.
    const requestId = ++latestFetchRef.current;
    try {
      const response = await fetch(`${API}/staff/sales/by-date?scope=packaging`, { cache: "no-store" });
      if (requestId !== latestFetchRef.current) return;
      if (response.ok) {
        const data = await response.json();
        if (requestId !== latestFetchRef.current || !Array.isArray(data)) return;
        setSalesData((prev) =>
          mergeSalesRows(
            data,
            prev,
            enhancePackagingRow,
            isPackagingRowDirty,
            recentlySavedRef.current
          )
        );
      } else if (!silent) {
        console.error("Failed to fetch sales for packaging");
        setSalesData([]);
      }
    } catch (error) {
      if (!silent) {
        console.error("Error fetching global sales:", error);
      }
    }
  }, [API]);

  useEffect(() => {
    fetchSales();
  }, [selectedDate, fetchSales]);

  useEffect(() => {
    const fetchPackagingStaff = async () => {
      try {
        const response = await fetch(`${API}/delivery-boy`);
        if (response.ok) {
          const data = await response.json();
          setPackagingStaff(
            data.filter((person) => person.role === "packaging_staff" && Number(person.is_active) === 1)
          );
        }
      } catch (error) {
        console.error("Error fetching packaging staff:", error);
      }
    };
    fetchPackagingStaff();
  }, [API]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, companyFilter, staffFilter, statusFilter, dateFilterMode, selectedDate, rowsPerPage]);

  // A staff picked for one company may not exist in another.
  useEffect(() => {
    setStaffFilter("");
  }, [companyFilter]);

  useSalesPolling(fetchSales);

  const handleRowChange = (saleId, field, value) => {
    const newData = [...salesData];
    const index = newData.findIndex(r => r.id === saleId);
    if (index === -1) return;

    if (field === "packaging_status" && value === "packing_done" && selfPacker) {
      newData[index] = {
        ...newData[index],
        packaging_status: value,
        status_update_date: "",
        status_update_date_changed: false,
        packed_by_id: selfPacker.id,
        packed_by_name: selfPacker.name,
      };
      setSalesData(newData);
      return;
    }

    if (field === "packaging_status" && value === "packing_done") {
      newData[index] = {
        ...newData[index],
        packaging_status: value,
        status_update_date: "",
        status_update_date_changed: false,
      };
      setSalesData(newData);
      setPackerDialog({
        open: true,
        saleId,
        selectedPackerId: newData[index].packed_by_id ? String(newData[index].packed_by_id) : "",
        previousStatus: newData[index].original_packaging_status || "not_packing",
        fromSave: false,
      });
      return;
    }

    newData[index] = { ...newData[index], [field]: value };
    if (field === "packaging_status" && value !== newData[index].original_packaging_status) {
      newData[index].status_update_date = "";
      newData[index].status_update_date_changed = false;
      newData[index].packed_by_id = "";
      newData[index].packed_by_name = "";
    }
    if (field === "status_update_date") {
      newData[index].status_update_date_changed = true;
    }
    setSalesData(newData);
  };

  const handleClosePackerDialog = (confirmed = false) => {
    const { saleId, selectedPackerId, previousStatus, fromSave, bulk } = packerDialog;
    if (bulk) {
      const selectedStaff = confirmed
        ? packagingStaff.find((person) => Number(person.id) === Number(selectedPackerId))
        : null;
      if (confirmed && !selectedStaff) {
        alert("Please select who completed the packing.");
        return;
      }
      setPackerDialog({ open: false, saleId: null, selectedPackerId: "", previousStatus: "", fromSave: false });
      if (selectedStaff) {
        const targetIds = new Set(filteredSales.map((row) => row.id));
        setSalesData((prev) => prev.map((row) => (
          targetIds.has(row.id) && row.packaging_status === "packing_done" && !row.packed_by_id
            ? { ...row, packed_by_id: selectedStaff.id, packed_by_name: selectedStaff.name }
            : row
        )));
        handleSaveAll({ packedById: selectedStaff.id, packedByName: selectedStaff.name });
      }
      return;
    }
    if (confirmed && saleId) {
      const selectedStaff = packagingStaff.find(
        (person) => Number(person.id) === Number(selectedPackerId)
      );
      if (!selectedStaff) {
        alert("Please select who completed the packing.");
        return;
      }
      setSalesData((prev) =>
        prev.map((row) =>
          row.id === saleId
            ? {
              ...row,
              packed_by_id: selectedStaff.id,
              packed_by_name: selectedStaff.name,
            }
            : row
        )
      );
      setPackerDialog({
        open: false,
        saleId: null,
        selectedPackerId: "",
        previousStatus: "",
        fromSave: false,
      });
      if (fromSave) {
        handleSavePackaging(saleId, {
          packedById: selectedStaff.id,
          packedByName: selectedStaff.name,
        });
      }
      return;
    }

    if (saleId && !fromSave) {
      setSalesData((prev) =>
        prev.map((row) =>
          row.id === saleId
            ? {
              ...row,
              packaging_status: previousStatus || row.original_packaging_status || "not_packing",
              packed_by_id: row.original_packed_by_id ?? "",
              packed_by_name: row.original_packed_by_name ?? "",
            }
            : row
        )
      );
    }
    setPackerDialog({
      open: false,
      saleId: null,
      selectedPackerId: "",
      previousStatus: "",
      fromSave: false,
    });
  };

  const openPackerDialogForSave = (saleId, row, { fromSave = false } = {}) => {
    setPackerDialog({
      open: true,
      saleId,
      selectedPackerId: row.packed_by_id ? String(row.packed_by_id) : "",
      previousStatus: fromSave
        ? row.original_packaging_status || "not_packing"
        : row.packaging_status || row.original_packaging_status || "not_packing",
      fromSave,
    });
  };

  // Returns an error message for a row that cannot be saved yet (packer is checked separately).
  const validatePackagingRow = (row) => {
    if (
      row.original_packaging_status !== row.packaging_status &&
      (!row.status_update_date || !row.status_update_date_changed)
    ) {
      return "Status changed — please choose a Status Date before saving.";
    }
    const packedItemCount = parseInt(row.packed_item_count, 10);
    const originalItemCount = Number(row.item_count || 0);
    const boxCount = parseInt(row.box_count, 10);
    const packetCount = parseInt(row.packet_count, 10);
    if (Number.isNaN(packedItemCount) || packedItemCount <= 0) return "Please enter Packing Item.";
    if (originalItemCount > 0 && packedItemCount > originalItemCount) {
      return "Packing Item cannot be more than No. of Item.";
    }
    if (Number.isNaN(boxCount) || boxCount < 0) return "Please enter No. of Box (0 or more).";
    if (Number.isNaN(packetCount) || packetCount < 0) return "Please enter No. of Packet (0 or more).";
    return null;
  };

  // Sends one row to the server. Returns { ok, error, conflict }; updates the list on success.
  const submitPackagingRow = async (row, overrides = {}) => {
    const saleId = row.id;
    const packedById = overrides.packedById ?? row.packed_by_id;
    const packagingStatus = row.packaging_status || "not_packing";
    setSavingSaleIds((prev) => new Set(prev).add(saleId));
    try {
      const payload = {
        packagingStatus,
        statusDate: row.status_update_date || null,
        expectedStatus: row.original_packaging_status,
        packedItemCount: parseInt(row.packed_item_count, 10),
        boxCount: parseInt(row.box_count, 10),
        packetCount: parseInt(row.packet_count, 10),
        packedById: packagingStatus === "packing_done" ? Number(packedById) : null,
      };

      const response = await fetch(`${API}/staff/sales/${saleId}/packaging`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        const data = await response.json();
        const updated = enhancePackagingRow({
          ...data.sale,
          packed_by_id: overrides.packedById ?? data.sale?.packed_by_id,
          packed_by_name: overrides.packedByName ?? data.sale?.packed_by_name,
        });
        recentlySavedRef.current.set(saleId, Date.now());

        if (updated.packaging_status === "packing_done") {
          setSalesData((prev) => prev.filter((item) => item.id !== saleId));
        } else {
          setSalesData((prev) => prev.map((item) => (item.id === saleId ? updated : item)));
        }
        return { ok: true };
      }
      const err = await response.json().catch(() => ({}));
      if (response.status === 409) {
        return { ok: false, conflict: true, error: err.error || "This record was updated by another user." };
      }
      return { ok: false, error: err.error || "Failed to update packaging status." };
    } catch (error) {
      console.error("Error saving packaging:", error);
      return { ok: false, error: "Error saving packaging status." };
    } finally {
      setSavingSaleIds((prev) => {
        const next = new Set(prev);
        next.delete(saleId);
        return next;
      });
    }
  };

  const handleSavePackaging = async (saleId, overrides = {}) => {
    const row = salesData.find(r => r.id === saleId);
    if (!row || savingSaleIds.has(saleId) || bulkSaving) return;

    if ((row.packaging_status || "not_packing") === "packing_done" && !(overrides.packedById ?? row.packed_by_id) && selfPacker) {
      overrides = { packedById: selfPacker.id, packedByName: selfPacker.name };
    }
    const packedById = overrides.packedById ?? row.packed_by_id;
    if ((row.packaging_status || "not_packing") === "packing_done" && !packedById) {
      openPackerDialogForSave(saleId, row, { fromSave: true });
      return;
    }

    const validationError = validatePackagingRow(row);
    if (validationError) {
      alert(validationError);
      return;
    }

    const result = await submitPackagingRow(row, overrides);
    if (!result.ok) {
      alert(result.error);
      if (result.conflict) fetchSales();
    }
  };

  // Copy Boxes, Packets, Status, Status date and Packed by from the first listed row to every
  // listed row (the current search / company / staff filter). Each row can still be edited after.
  const handleApplyFirstRowToAll = () => {
    const source = filteredSales[0];
    if (!staffFilter || !source || filteredSales.length < 2) return;
    const targetIds = new Set(filteredSales.map((row) => row.id));
    const status = source.packaging_status || "not_packing";
    setSalesData((prev) => prev.map((row) => {
      if (!targetIds.has(row.id) || row.id === source.id) return row;
      const next = {
        ...row,
        box_count: source.box_count,
        packet_count: source.packet_count,
        packaging_status: status,
      };
      if (status !== row.original_packaging_status) {
        next.status_update_date = source.status_update_date || "";
        next.status_update_date_changed = Boolean(source.status_update_date && source.status_update_date_changed);
      } else {
        next.status_update_date = row.status_update_date;
        next.status_update_date_changed = false;
      }
      if (status === "packing_done") {
        next.packed_by_id = source.packed_by_id || "";
        next.packed_by_name = source.packed_by_name || "";
      } else {
        next.packed_by_id = row.original_packed_by_id ?? "";
        next.packed_by_name = row.original_packed_by_name ?? "";
      }
      return next;
    }));
  };

  // One status for every listed bill. A changed status gets today's Status date (each row can
  // still be edited). Packing Done keeps the row's packer, or the signed-in packaging staff.
  const handleSetStatusForAll = (status) => {
    if (!status || filteredSales.length === 0) return;
    const targetIds = new Set(filteredSales.map((row) => row.id));
    const today = todayInputDate();
    setSalesData((prev) => prev.map((row) => {
      if (!targetIds.has(row.id)) return row;
      const next = { ...row, packaging_status: status };
      if (status !== row.original_packaging_status) {
        next.status_update_date = row.status_update_date_changed && row.status_update_date ? row.status_update_date : today;
        next.status_update_date_changed = true;
      } else {
        next.status_update_date_changed = false;
      }
      if (status === "packing_done") {
        next.packed_by_id = row.packed_by_id || selfPacker?.id || "";
        next.packed_by_name = row.packed_by_name || selfPacker?.name || "";
      } else {
        next.packed_by_id = row.original_packed_by_id ?? "";
        next.packed_by_name = row.original_packed_by_name ?? "";
      }
      return next;
    }));
  };

  // Save every changed row in the current list, one after another.
  const handleSaveAll = async (passedOverrides = {}) => {
    if (bulkSaving) return;
    const overrides = passedOverrides.packedById || !selfPacker
      ? passedOverrides
      : { packedById: selfPacker.id, packedByName: selfPacker.name };
    const rows = filteredSales
      .filter((row) => isPackagingRowDirty(row))
      .map((row) => (overrides.packedById && row.packaging_status === "packing_done" && !row.packed_by_id
        ? { ...row, packed_by_id: overrides.packedById, packed_by_name: overrides.packedByName }
        : row));
    if (rows.length === 0) {
      alert("Nothing to save. Change Boxes, Packets or Status first.");
      return;
    }

    if (rows.some((row) => row.packaging_status === "packing_done" && !row.packed_by_id)) {
      setPackerDialog({
        open: true, saleId: null, selectedPackerId: "", previousStatus: "", fromSave: true, bulk: true,
      });
      return;
    }

    const invalid = rows
      .map((row) => ({ row, error: validatePackagingRow(row) }))
      .filter((item) => item.error);
    if (invalid.length > 0) {
      alert(invalid.slice(0, 5)
        .map(({ row, error }) => `${row.outlet_name || "Sale"} (${row.invoice_number || formatBpSaleId(row)}): ${error}`)
        .join("\n") + (invalid.length > 5 ? `\n…and ${invalid.length - 5} more.` : ""));
      return;
    }

    setBulkSaving({ done: 0, total: rows.length });
    const failures = [];
    let hadConflict = false;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      // eslint-disable-next-line no-await-in-loop
      const result = await submitPackagingRow(row, { packedById: row.packed_by_id, packedByName: row.packed_by_name });
      if (!result.ok) {
        failures.push(`${row.outlet_name || "Sale"} (${row.invoice_number || formatBpSaleId(row)}): ${result.error}`);
        if (result.conflict) hadConflict = true;
      }
      setBulkSaving({ done: i + 1, total: rows.length });
    }
    setBulkSaving(null);
    if (hadConflict) fetchSales();
    if (failures.length > 0) {
      alert(`Saved ${rows.length - failures.length} of ${rows.length}.\n\n${failures.slice(0, 5).join("\n")}${failures.length > 5 ? `\n…and ${failures.length - 5} more.` : ""}`);
    }
  };

  const fetchPackagingRemarks = async (saleId) => {
    setLoadingRemarks(true);
    try {
      const response = await fetch(`${API}/staff/sales/${saleId}/packaging-remarks`);
      if (response.ok) {
        const data = await response.json();
        setSavedRemarks(Array.isArray(data) ? data : []);
      } else {
        setSavedRemarks([]);
      }
    } catch (error) {
      console.error("Error fetching packaging remarks:", error);
      setSavedRemarks([]);
    } finally {
      setLoadingRemarks(false);
    }
  };

  const openRemarksDialog = async (sale) => {
    setRemarksDialog({ open: true, sale });
    setRemarkCategory("pending_item");
    setIssueType("");
    setRemarkItemForm(emptyRemarkItemForm());
    setPendingRemarkItems([]);
    await fetchPackagingRemarks(sale.id);
  };

  const closeRemarksDialog = () => {
    setRemarksDialog({ open: false, sale: null });
    setSavedRemarks([]);
    setRemarkCategory("pending_item");
    setIssueType("");
    setRemarkItemForm(emptyRemarkItemForm());
    setPendingRemarkItems([]);
    setLoadingRemarks(false);
    setSavingRemarks(false);
  };

  const handleRemarkFormChange = (field, value) => {
    setRemarkItemForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleIssueTypeChange = (value) => {
    setIssueType(value);
    setRemarkItemForm(emptyRemarkItemForm());
    setPendingRemarkItems([]);
  };

  const handleAddPendingRemarkItem = () => {
    if (!issueType) {
      alert("Please choose Cancel or Wrong Delivered.");
      return;
    }
    const { itemName, wrongItem, originalItem, qty, amount, remarks } = remarkItemForm;

    if (issueType === "wrong_delivered") {
      if (!wrongItem.trim()) {
        alert("Please enter wrong item.");
        return;
      }
      if (!originalItem.trim()) {
        alert("Please enter original item.");
        return;
      }
    } else if (!itemName.trim()) {
      alert("Please enter item name.");
      return;
    }

    const parsedQty = parseFloat(qty);
    if (!qty || Number.isNaN(parsedQty) || parsedQty <= 0) {
      alert("Please enter a valid qty.");
      return;
    }
    const parsedAmount = parseFloat(amount);
    if (!amount || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      alert("Please enter a valid total amount.");
      return;
    }

    pendingRemarkIdRef.current += 1;
    setPendingRemarkItems((prev) => [
      ...prev,
      {
        id: `pending-${pendingRemarkIdRef.current}`,
        itemName: issueType === "wrong_delivered" ? wrongItem.trim() : itemName.trim(),
        wrongItem: issueType === "wrong_delivered" ? wrongItem.trim() : "",
        originalItem: issueType === "wrong_delivered" ? originalItem.trim() : "",
        qty: parsedQty,
        amount: parsedAmount,
        remarks: remarks.trim(),
      },
    ]);
    setRemarkItemForm(emptyRemarkItemForm());
  };

  const handleRemovePendingRemarkItem = (itemId) => {
    setPendingRemarkItems((prev) => prev.filter((item) => item.id !== itemId));
  };

  const handleSaveRemarks = async () => {
    if (!remarksDialog.sale) return;
    if (!issueType) {
      alert("Please choose Cancel or Wrong Delivered.");
      return;
    }
    if (pendingRemarkItems.length === 0) {
      alert("Please add at least one item.");
      return;
    }

    setSavingRemarks(true);
    try {
      const response = await fetch(`${API}/staff/sales/${remarksDialog.sale.id}/packaging-remarks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          remarkCategory,
          issueType,
          items: pendingRemarkItems.map(({ itemName, wrongItem, originalItem, qty, amount, remarks }) => ({
            itemName,
            wrongItem,
            originalItem,
            qty,
            amount,
            remarks,
          })),
        }),
      });

      if (response.ok) {
        const data = await response.json();
        setSavedRemarks(Array.isArray(data.remarks) ? data.remarks : []);
        setPendingRemarkItems([]);
        setRemarkItemForm(emptyRemarkItemForm());
        alert("Remarks saved successfully.");
      } else {
        const err = await response.json().catch(() => ({}));
        alert(err.error || "Failed to save remarks.");
      }
    } catch (error) {
      console.error("Error saving packaging remarks:", error);
      alert("Error saving remarks.");
    } finally {
      setSavingRemarks(false);
    }
  };

  const handleViewHistory = async (saleId) => {
    try {
      const response = await fetch(`${API}/staff/sales/${saleId}/status-history`);
      if (response.ok) {
        const data = await response.json();
        setHistoryDialog({ open: true, sale: data.sale, history: data.history || [] });
      } else {
        const err = await response.json().catch(() => ({}));
        alert(err.error || "Failed to load status dates.");
      }
    } catch (error) {
      console.error("Error loading status history:", error);
      alert("Error loading status dates.");
    }
  };

  const getRowColor = (status) => {
    if (status === 'packing_done') return '#dcfce7'; // green
    if (status === 'packing') return '#fef08a'; // yellow
    return '#ffebeb'; // default red
  };

  const getTextColor = (status) => {
    if (status === 'packing_done') return '#166534'; // dark green
    if (status === 'packing') return '#854d0e'; // dark yellow
    return '#991b1b'; // dark red
  };

  const isRowListed = (row) => {
    const status = row.packaging_status || row.original_packaging_status || "not_packing";
    return !["packing_done", "out_for_delivery", "delivered", "cancelled", "returned"].includes(status)
      || isPackagingRowDirty(row);
  };
  const staffOptions = [...new Set(
    salesData
      .filter((row) => matchesSaleCompany(row, companyFilter) && isRowListed(row))
      .map((row) => (row.staff_name || "").trim())
      .filter(Boolean)
  )].sort((a, b) => a.localeCompare(b));

  const filteredSales = salesData.filter((row) => {
    if (!matchesSaleCompany(row, companyFilter)) return false;
    if (staffFilter && (row.staff_name || "").trim() !== staffFilter) return false;
    const status = row.packaging_status || row.original_packaging_status || "not_packing";
    const isTerminalStatus =
      status === "packing_done" ||
      status === "out_for_delivery" ||
      status === "delivered" ||
      status === "cancelled" ||
      status === "returned";

    // Keep locally edited rows visible until saved, so user can set date and click save.
    if (isTerminalStatus && !isPackagingRowDirty(row)) {
      return false;
    }

    if (statusFilter !== "all" && status !== statusFilter) {
      return false;
    }

    const search = searchQuery.toLowerCase();
    const outletName = row.outlet_name ? row.outlet_name.toLowerCase() : "";
    const outletArea = row.location_name ? row.location_name.toLowerCase() : "";
    const outletErpId = row.outlet_erp_id ? row.outlet_erp_id.toLowerCase() : "";
    const staffName = row.staff_name ? row.staff_name.toLowerCase() : "";
    const companyName = row.company_name ? row.company_name.toLowerCase() : "";
    const saleId = formatBpSaleId(row).toLowerCase();
    const invoiceNumber = row.invoice_number ? String(row.invoice_number).toLowerCase() : "";
    return (
      outletName.includes(search) ||
      outletArea.includes(search) ||
      outletErpId.includes(search) ||
      staffName.includes(search) ||
      companyName.includes(search) ||
      saleId.includes(search) ||
      invoiceNumber.includes(search)
    );
  });

  const totalPages = Math.max(1, Math.ceil(filteredSales.length / rowsPerPage));
  const paginatedSales = filteredSales.slice(
    (page - 1) * rowsPerPage,
    page * rowsPerPage
  );

  const head = "sticky top-0 z-[1] whitespace-nowrap bg-slate-50 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500";
  const cell = "px-3 py-2.5 text-[12.5px]";
  const mini = "whitespace-nowrap bg-slate-50 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500";
  const miniTd = "border-t border-slate-100 px-3 py-2 text-[12.5px]";
  const notStarted = filteredSales.filter((row) => (row.packaging_status || "not_packing") === "not_packing").length;
  const inProgress = filteredSales.filter((row) => row.packaging_status === "packing").length;
  const closeHistory = () => setHistoryDialog({ open: false, sale: null, history: [] });
  const label = "text-[11px] font-semibold uppercase tracking-wide text-slate-500";

  return (
    <DashboardLayout>
      <DashboardNavbar />
      <div className="pb-8 font-[Poppins,Roboto,sans-serif] text-slate-700">
        <PageHeader
          title="Packaging"
          description="Daily sales waiting to be packed. Enter packed items, boxes and packets, set the status and date, then save."
          actions={<SalesExcelButton rows={filteredSales} filename="Packaging_Daily_Sales" />}
        />

        <div className="mb-5 flex flex-wrap gap-2">
          <StatBox label="To pack" value={filteredSales.length} icon="inventory_2" />
          <StatBox label="Not started" value={notStarted} icon="hourglass_empty" />
          <StatBox label="In progress" value={inProgress} icon="package_2" />
        </div>

        <Card>
          <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 px-4 py-3">
            <div className="flex min-w-64 grow flex-col gap-1">
              <span className={label}>Search</span>
              <SearchBox value={searchQuery} onChange={setSearchQuery} className="w-full" placeholder="Outlet, ERP ID, staff, sale ID or invoice no." />
            </div>
            <div className="w-full sm:w-96"><CompanyFilter id="packaging-company-filter" rows={salesData} value={companyFilter} onChange={setCompanyFilter} /></div>
            <Field label="Staff" width="w-56">
              <select className={fieldClass} value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)}>
                <option value="">All staff</option>
                {staffOptions.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </Field>
            <Field label="Progress" width="w-40">
              <select className={fieldClass} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="all">All progress</option>
                <option value="not_packing">Not started</option>
                <option value="packing">In progress</option>
              </select>
            </Field>
            <Field label="Dates" width="w-52">
              <select className={fieldClass} value={dateFilterMode} onChange={(e) => setDateFilterMode(e.target.value)}>
                <option value="all">All dates (incl. previous)</option>
                <option value="specific">Specific date</option>
              </select>
            </Field>
            {dateFilterMode === "specific" && (
              <Field label="Sale date" width="w-40">
                <input type="date" className={fieldClass} value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} />
              </Field>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/60 px-4 py-2.5">
            <p className="m-0 grow text-[12px] text-slate-500">
              {staffFilter
                ? <>Enter Boxes and Packets for each bill, or fill the <b>first row</b> and copy it to all {filteredSales.length} bills of <b>{staffFilter}</b>. Then save them together.</>
                : <>Enter Boxes and Packets for each bill. Choose a <b>Staff</b> to fill the first row and apply it to all of that staff&apos;s bills.</>}
            </p>
            {staffFilter && (
              <select
                aria-label="Set status for all"
                className={`${fieldClass} w-52!`}
                value=""
                disabled={filteredSales.length === 0 || Boolean(bulkSaving)}
                onChange={(e) => handleSetStatusForAll(e.target.value)}
                title="Set this status on every listed bill"
              >
                <option value="">Set status for all…</option>
                <option value="not_packing">All: Not Packing</option>
                <option value="packing">All: Packing In Progress</option>
                <option value="packing_done">All: Packing Done</option>
              </select>
            )}
            {staffFilter && (
            <button
              type="button"
              className={btn.outline}
              disabled={filteredSales.length < 2 || Boolean(bulkSaving)}
              onClick={handleApplyFirstRowToAll}
              title="Copy Boxes, Packets, Status, Status date and Packed by from row 1 to every listed bill"
            >
              <Icon name="content_copy" className="text-[18px]" />Apply row 1 to all ({filteredSales.length})
            </button>
            )}
            <button
              type="button"
              className={btn.primary}
              disabled={Boolean(bulkSaving) || !filteredSales.some((row) => isPackagingRowDirty(row))}
              onClick={() => handleSaveAll()}
            >
              <Icon name="save" className="text-[18px]" />
              {bulkSaving
                ? `Saving ${bulkSaving.done}/${bulkSaving.total}…`
                : `Save all (${filteredSales.filter((row) => isPackagingRowDirty(row)).length})`}
            </button>
          </div>

          <div className="max-h-[70vh] overflow-auto">
            <table className="w-full min-w-[1500px] border-separate border-spacing-0">
              <thead>
                <tr>
                  <th className={`${head} text-center`}>#</th>
                  {["Staff", "Company", "Outlet", "Area", "ERP ID"].map((h) => <th key={h} className={`${head} text-left`}>{h}</th>)}
                  {dateFilterMode === "all" && <th className={`${head} text-left`}>Sale date</th>}
                  <th className={`${head} text-center`}>Sale ID</th>
                  <th className={`${head} text-center`}>Invoice no</th>
                  <th className={`${head} text-right`}>Price</th>
                  {["Items", "Packing item", "Boxes", "Packets", "Status", "Packed by", "Status date", "Action"].map((h) => <th key={h} className={`${head} text-center`}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {paginatedSales.length > 0 ? paginatedSales.map((row, index) => {
                  const bgColor = getRowColor(row.packaging_status);
                  const txColor = getTextColor(row.packaging_status);
                  const td = `${cell} border-t border-white/70`;
                  const num = `${fieldClass} h-8 text-center text-slate-800`;
                  return (
                    <tr
                      key={row.id}
                      style={{
                        backgroundColor: bgColor,
                        color: txColor,
                        boxShadow: staffFilter && page === 1 && index === 0 && filteredSales.length > 1 ? "inset 4px 0 0 #2563eb" : undefined,
                      }}
                    >
                      <td className={`${td} text-center opacity-70`}>{(page - 1) * rowsPerPage + index + 1}</td>
                      <td className={`${td} whitespace-nowrap`}>{row.staff_name}</td>
                      <td className={`${td} whitespace-nowrap`}>{row.company_name || "N/A"}</td>
                      <td className={`${td} font-semibold`}>{row.outlet_name}</td>
                      <td className={`${td} whitespace-nowrap`}>{row.location_name || "N/A"}</td>
                      <td className={`${td} whitespace-nowrap font-mono text-[11.5px]`}>{row.outlet_erp_id}</td>
                      {dateFilterMode === "all" && <td className={`${td} whitespace-nowrap`}>{formatDate(row.sale_date || row.formatted_date)}</td>}
                      <td className={`${td} text-center font-bold`}>{row.sticker_number}</td>
                      <td className={`${td} text-center font-mono`}>{row.invoice_number}</td>
                      <td className={`${td} whitespace-nowrap text-right font-bold tabular-nums`}>₹{Number(row.price).toFixed(2)}</td>
                      <td className={`${td} text-center tabular-nums`}>{row.item_count || "N/A"}</td>
                      <td className={`${td} text-center`}>
                        <input type="number" aria-label="Packing item" min={1} max={row.item_count || undefined} className={`${num} w-24! min-w-24`} value={row.packed_item_count || ""} onChange={(e) => handleRowChange(row.id, "packed_item_count", e.target.value)} />
                      </td>
                      <td className={`${td} text-center`}>
                        <input type="number" aria-label="No. of box" min={0} className={`${num} w-20! min-w-20`} value={row.box_count ?? ""} onChange={(e) => handleRowChange(row.id, "box_count", e.target.value)} />
                      </td>
                      <td className={`${td} text-center`}>
                        <input type="number" aria-label="No. of packet" min={0} className={`${num} w-20! min-w-20`} value={row.packet_count ?? ""} onChange={(e) => handleRowChange(row.id, "packet_count", e.target.value)} />
                      </td>
                      <td className={`${td} text-center`}>
                        <select aria-label="Status" className={`${fieldClass} h-8 min-w-40 text-slate-800`} value={row.packaging_status || "not_packing"} onChange={(e) => handleRowChange(row.id, "packaging_status", e.target.value)}>
                          <option value="not_packing">Not Packing</option>
                          <option value="packing">Packing In Progress</option>
                          <option value="packing_done">Packing Done</option>
                        </select>
                      </td>
                      <td className={`${td} whitespace-nowrap text-center`}>
                        {row.packaging_status === "packing_done"
                          ? row.packed_by_name || (
                            <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-[12px] font-semibold text-amber-700 underline" onClick={() => openPackerDialogForSave(row.id, row)}>
                              Select packer
                            </button>
                          )
                          : "—"}
                      </td>
                      <td className={`${td} text-center`}>
                        <input type="date" aria-label="Status date" className={`${fieldClass} h-8 w-36 text-slate-800`} value={row.status_update_date || ""} onChange={(e) => handleRowChange(row.id, "status_update_date", e.target.value)} />
                      </td>
                      <td className={`${td} text-center`}>
                        <span className="inline-flex gap-0.5 rounded-lg bg-white/80 p-0.5 ring-1 ring-black/5">
                          <button type="button" className={`${btn.icon} text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700`} title="Save" aria-label="Save" disabled={savingSaleIds.has(row.id)} onClick={() => handleSavePackaging(row.id)}>
                            <Icon name="save" className="text-[19px]" />
                          </button>
                          <button type="button" className={`${btn.icon} hover:text-blue-700`} title="Status history" aria-label="Status history" onClick={() => handleViewHistory(row.id)}>
                            <Icon name="history" className="text-[19px]" />
                          </button>
                          <button type="button" className={`${btn.icon} text-blue-600 hover:bg-blue-50 hover:text-blue-700`} title="Remarks" aria-label="Remarks" onClick={() => openRemarksDialog(row)}>
                            <Icon name="comment" className="text-[19px]" />
                          </button>
                        </span>
                      </td>
                    </tr>
                  );
                }) : (
                  <tr>
                    <td colSpan={dateFilterMode === "all" ? 18 : 17} className="px-4 py-14 text-center text-[13px] text-slate-400">No sales found.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination page={page} totalPages={totalPages} total={filteredSales.length} onPageChange={setPage} limit={rowsPerPage} onLimitChange={setRowsPerPage} />
        </Card>
      </div>
      <Footer />

      {/* Status history */}
      <Modal
        open={historyDialog.open} onClose={closeHistory} size="lg" title="Status Update Dates"
        actions={<button type="button" className={btn.ghost} onClick={closeHistory}>Close</button>}
      >
        <div className="mb-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-[12.5px]">
          <span><span className="text-slate-500">Sale ID:</span> <b>{historyDialog.sale ? formatBpSaleId(historyDialog.sale) : "N/A"}</b></span>
          <span><span className="text-slate-500">Invoice:</span> <b>{historyDialog.sale?.invoice_number || "N/A"}</b></span>
          <span><span className="text-slate-500">Invoice date:</span> {formatDate(historyDialog.sale?.sale_date)}</span>
          <span><span className="text-slate-500">Outlet:</span> {historyDialog.sale?.outlet_name || "N/A"}</span>
        </div>
        <ol className="m-0 list-none space-y-0 p-0">
          {historyDialog.history.map((item, i) => (
            <li key={item.id} className="relative flex gap-3 pb-4 pl-1 last:pb-0">
              {i < historyDialog.history.length - 1 && <span className="absolute left-[9px] top-5 h-full w-px bg-slate-200" />}
              <span className="relative mt-1 size-3 shrink-0 rounded-full border-2 border-blue-600 bg-white" />
              <span className="grow text-[13px] font-semibold text-slate-800">{statusLabels[item.status] || item.status}</span>
              <span className="text-[12.5px] tabular-nums text-slate-500">{formatDateTime(item.changed_at)}</span>
            </li>
          ))}
          {historyDialog.history.length === 0 && <li className="py-6 text-center text-[13px] text-slate-400">No status update dates found.</li>}
        </ol>
      </Modal>

      {/* Who completed packing */}
      <Modal
        open={packerDialog.open} onClose={() => handleClosePackerDialog(false)} title="Who Completed Packing?"
        actions={(
          <>
            <button type="button" className={btn.ghost} onClick={() => handleClosePackerDialog(false)}>Cancel</button>
            <button type="button" className={btn.primary} onClick={() => handleClosePackerDialog(true)}>Confirm</button>
          </>
        )}
      >
        <p className="m-0 mb-3 text-[13px] text-slate-600">
          {packerDialog.bulk
            ? "Some bills are marked Packing Done without a packer. Select who packed them."
            : "Select the packaging staff member who finished this order."}
        </p>
        <Field label="Packaging staff" width="w-full">
          <select className={fieldClass} value={packerDialog.selectedPackerId} onChange={(event) => setPackerDialog((prev) => ({ ...prev, selectedPackerId: event.target.value }))}>
            <option value="">Select packaging staff</option>
            {packagingStaff.map((person) => <option key={person.id} value={String(person.id)}>{person.name}</option>)}
            {packagingStaff.length === 0 && <option disabled>No packaging staff found</option>}
          </select>
        </Field>
      </Modal>

      {/* Remarks: pending / cancelled / wrongly delivered items */}
      <Modal
        open={remarksDialog.open} onClose={closeRemarksDialog} size="xl" title="Add Remarks"
        actions={(
          <>
            <button type="button" className={btn.ghost} onClick={closeRemarksDialog}>Close</button>
            <button type="button" className={btn.primary} onClick={handleSaveRemarks} disabled={savingRemarks || pendingRemarkItems.length === 0}>
              {savingRemarks ? "Saving..." : "Save Remarks"}
            </button>
          </>
        )}
      >
        {remarksDialog.sale && (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[13px]">
              <span><span className="text-slate-500">Outlet:</span> <b>{remarksDialog.sale.outlet_name || "—"}</b></span>
              <span><span className="text-slate-500">Invoice:</span> <b>{remarksDialog.sale.invoice_number || "—"}</b></span>
              <span><span className="text-slate-500">Sale ID:</span> <b>{formatBpSaleId(remarksDialog.sale)}</b></span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Remark type" width="w-full">
                <select className={fieldClass} value={remarkCategory} onChange={(e) => setRemarkCategory(e.target.value)}>
                  {REMARK_CATEGORIES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </Field>
              <Field label="Issue type *" width="w-full">
                <select className={fieldClass} value={issueType} onChange={(e) => handleIssueTypeChange(e.target.value)}>
                  <option value="" disabled>Select Cancel or Wrong Delivered</option>
                  {ISSUE_TYPES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </Field>
            </div>

            <div>
              <h4 className="m-0 mb-1 text-[13px] font-semibold text-slate-900">Add item</h4>
              {issueType === "wrong_delivered" && (
                <p className="m-0 mb-2 text-[12px] text-slate-500">Enter the wrong item that was delivered and the original item it should be replaced with.</p>
              )}
              <div className="grid gap-3 sm:grid-cols-4">
                {issueType === "wrong_delivered" ? (
                  <>
                    <Field label="Wrong item *" width="w-full sm:col-span-2">
                      <input className={fieldClass} value={remarkItemForm.wrongItem} onChange={(e) => handleRemarkFormChange("wrongItem", e.target.value)} />
                    </Field>
                    <Field label="Original item *" width="w-full sm:col-span-2">
                      <input className={fieldClass} value={remarkItemForm.originalItem} onChange={(e) => handleRemarkFormChange("originalItem", e.target.value)} />
                    </Field>
                  </>
                ) : (
                  <Field label="Item name *" width="w-full sm:col-span-2">
                    <input className={fieldClass} value={remarkItemForm.itemName} disabled={!issueType} onChange={(e) => handleRemarkFormChange("itemName", e.target.value)} />
                  </Field>
                )}
                <Field label="Qty *" width="w-full">
                  <input type="number" min={0} step="any" className={fieldClass} value={remarkItemForm.qty} onChange={(e) => handleRemarkFormChange("qty", e.target.value)} />
                </Field>
                <Field label="Total amount *" width="w-full">
                  <input type="number" min={0} step="0.01" className={fieldClass} value={remarkItemForm.amount} onChange={(e) => handleRemarkFormChange("amount", e.target.value)} />
                </Field>
                <label className="flex flex-col gap-1 sm:col-span-4">
                  <span className={label}>Remarks</span>
                  <textarea rows={2} className={`${fieldClass} h-auto py-2`} value={remarkItemForm.remarks} onChange={(e) => handleRemarkFormChange("remarks", e.target.value)} />
                </label>
              </div>
              <button type="button" className={`${btn.outline} mt-3`} onClick={handleAddPendingRemarkItem} disabled={!issueType}>
                <Icon name="add" className="text-[18px]" />Add item
              </button>
            </div>

            {pendingRemarkItems.length > 0 && (
              <div>
                <h4 className="m-0 mb-2 text-[13px] font-semibold text-slate-900">Items to save ({pendingRemarkItems.length})</h4>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full min-w-[560px] border-collapse">
                    <thead>
                      <tr>
                        {issueType === "wrong_delivered" ? (
                          <>
                            <th className={mini}>Wrong item</th>
                            <th className={mini}>Original item</th>
                          </>
                        ) : <th className={mini}>Item name</th>}
                        <th className={mini}>Qty</th>
                        <th className={`${mini} text-right`}>Amount</th>
                        <th className={mini}>Remarks</th>
                        <th className={`${mini} text-center`}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pendingRemarkItems.map((item) => (
                        <tr key={item.id}>
                          {issueType === "wrong_delivered" ? (
                            <>
                              <td className={miniTd}>{item.wrongItem}</td>
                              <td className={miniTd}>{item.originalItem}</td>
                            </>
                          ) : <td className={miniTd}>{item.itemName}</td>}
                          <td className={miniTd}>{item.qty}</td>
                          <td className={`${miniTd} text-right tabular-nums`}>₹{Number(item.amount).toFixed(2)}</td>
                          <td className={miniTd}>{item.remarks || "—"}</td>
                          <td className={`${miniTd} text-center`}>
                            <button type="button" className={`${btn.icon} text-red-500 hover:bg-red-50 hover:text-red-600`} title="Remove" aria-label="Remove" onClick={() => handleRemovePendingRemarkItem(item.id)}>
                              <Icon name="delete" className="text-[18px]" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div>
              <h4 className="m-0 mb-2 text-[13px] font-semibold text-slate-900">Saved remarks</h4>
              {loadingRemarks ? (
                <p className="m-0 text-[13px] text-slate-400">Loading remarks...</p>
              ) : savedRemarks.length === 0 ? (
                <p className="m-0 text-[13px] text-slate-400">No remarks saved yet.</p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full min-w-[900px] border-collapse">
                    <thead>
                      <tr>
                        {["Date", "Type", "Issue", "Item name", "Wrong item", "Original item", "Qty"].map((h) => <th key={h} className={mini}>{h}</th>)}
                        <th className={`${mini} text-right`}>Amount</th>
                        <th className={mini}>Remarks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {savedRemarks.map((item) => (
                        <tr key={item.id}>
                          <td className={`${miniTd} whitespace-nowrap`}>{item.created_at}</td>
                          <td className={miniTd}>{remarkCategoryLabels[item.remark_category] || item.remark_category}</td>
                          <td className={miniTd}>{issueTypeLabels[item.issue_type] || item.issue_type}</td>
                          <td className={miniTd}>{item.issue_type === "wrong_delivered" ? "—" : item.item_name}</td>
                          <td className={miniTd}>{item.issue_type === "wrong_delivered" ? (item.wrong_item || item.item_name || "—") : "—"}</td>
                          <td className={miniTd}>{item.issue_type === "wrong_delivered" ? (item.original_item || "—") : "—"}</td>
                          <td className={miniTd}>{Number(item.qty)}</td>
                          <td className={`${miniTd} text-right tabular-nums`}>₹{Number(item.amount).toFixed(2)}</td>
                          <td className={miniTd}>{item.remarks || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </DashboardLayout>
  );
}

export default Packaging;
