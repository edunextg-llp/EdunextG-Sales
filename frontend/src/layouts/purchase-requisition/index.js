import { useCallback, useEffect, useMemo, useState } from "react";
import { lotKey, lotLabel, lotPrice, minOwnPrice, takeFromLots } from "utils/stockLots";
import {
  Alert, Autocomplete, Card, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  Divider, FormControl, Grid, Icon, MenuItem, Select, Tab, Tabs,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
} from "@mui/material";

import MDBox from "components/MDBox";
import MDButton from "components/MDButton";
import MDInput from "components/MDInput";
import MDTypography from "components/MDTypography";
import DashboardLayout from "examples/LayoutContainers/DashboardLayout";
import DashboardNavbar from "examples/Navbars/DashboardNavbar";
import Footer from "examples/Footer";
import {
  printPurchaseRequisitionPdf,
  printPurchaseRequisitionsPdf,
} from "utils/printPurchaseRequisitionPdf";
import { useAuth } from "context/AuthContext";
import { COMPANY_TYPES } from "utils/companyTypes";
import { BILL_TYPE_OPTIONS, billTypeLabel } from "utils/billType";
import ApprovalQueue from "./ApprovalQueue";
import RequisitionQueue from "./RequisitionQueue";
import TargetProgress from "./TargetProgress";

const API = (process.env.REACT_APP_API_URL);
const auth = () => {
  const token = localStorage.getItem("auth_token") || sessionStorage.getItem("auth_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
};
const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "CNF"];

const formatDateLabel = (value) => {
  if (!value) return "—";
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value);
  return dt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

const formatDateTime = (value) => {
  if (!value) return "—";
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value);
  return dt.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
};

const deliveryStatusLabel = (status) => ({
  pending: "Pending Invoice",
  not_packing: "Pending at Packaging",
  packing: "Packaging in Progress",
  packing_done: "Packed — Ready for Delivery",
  out_for_delivery: "Out for Delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
  returned: "Returned",
}[String(status || "pending").toLowerCase()] || String(status || "Pending"));

const toDateInputValue = (value) => {
  if (!value) return "";
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toISOString().slice(0, 10);
};

const getRequisitionTotalPayable = (requisition) => {
  const requisitionItems = Array.isArray(requisition?.items) ? requisition.items : [];
  if (!requisitionItems.length) {
    return Number(requisition?.total_amount || 0) * 1.05;
  }

  return requisitionItems.reduce((total, item) => {
    const quantity = Number(item.quantity) || 0;
    const rate = Number(item.rate) || 0;
    const gstPercent = Number(item.gst_percent) || 5;
    const taxableValue = quantity * rate;
    return total + taxableValue + ((taxableValue * gstPercent) / 100);
  }, 0);
};

function PurchaseRequisition() {
  const { user } = useAuth();
  const isStaff = user?.role === "staff";
  const canApproveRequisitions = user?.role === "admin"
    || user?.permissions?.includes("requisition_approval");
  // Approving a day below the company's daily target (e.g. SIL Rs. 11,250).
  const canApproveBelowTarget = user?.role === "admin"
    || user?.permissions?.includes("requisition_target_approval");
  const [staffTab, setStaffTab] = useState("new");
  const [targets, setTargets] = useState([]);
  const [targetRequests, setTargetRequests] = useState([]);
  const isAdmin = user?.role === "admin";
  const [sellerType, setSellerType] = useState("");
  const [companies, setCompanies] = useState([]);
  const [staff, setStaff] = useState([]);
  const [companyId, setCompanyId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [day, setDay] = useState("");
  const [outlets, setOutlets] = useState([]);
  const [outletId, setOutletId] = useState("");
  const [overdueInfo, setOverdueInfo] = useState(null);
  const [stock, setStock] = useState([]);
  const [selectedItem, setSelectedItem] = useState(null);
  const [quantity, setQuantity] = useState("");
  const [priceType, setPriceType] = useState("retail");
  const [ownPrice, setOwnPrice] = useState("");
  const [items, setItems] = useState([]);
  const [billType, setBillType] = useState("");
  const [result, setResult] = useState("");
  const [savedRequisitions, setSavedRequisitions] = useState([]);
  const [historyCompanyId, setHistoryCompanyId] = useState("");
  const [historyCompanyType, setHistoryCompanyType] = useState("");
  const [historyStaffId, setHistoryStaffId] = useState("");
  const [historyDateFilter, setHistoryDateFilter] = useState("");
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selectedRequisitionIds, setSelectedRequisitionIds] = useState([]);

  useEffect(() => {
    if (isStaff) {
      const assignedCompanies = Array.isArray(user?.companies) ? user.companies : [];
      setCompanies(assignedCompanies);
      setStaff([{
        id: user.staffId,
        name: user.username,
        staff_type: user.staffType,
        company_ids: assignedCompanies.map((company) => company.id).join(","),
      }]);
      setSellerType(user.staffType || "distributor");
      setStaffId(String(user.staffId || ""));
      if (assignedCompanies[0]) {
        setCompanyId(String(assignedCompanies[0].id));
        fetch(`${API}/staff/current-stock?companyName=${encodeURIComponent(assignedCompanies[0].name)}`)
          .then((response) => response.json())
          .then((data) => setStock((data.items || []).filter((item) => Number(item.total_current_stock_in_pcs) > 0)))
          .catch(() => setStock([]));
      }
      return;
    }
    // Approvers only need the review queue. Keeping its filters admin-only avoids
    // exposing the staff and company management APIs to managed users.
    if (user?.role !== "admin") return;
    Promise.all([
      fetch(`${API}/staff/companies`, { headers: auth() }).then((r) => r.json()),
      fetch(`${API}/staff`, { headers: auth() }).then((r) => r.json()),
    ]).then(([companyRows, staffRows]) => {
      setCompanies(Array.isArray(companyRows) ? companyRows : []);
      setStaff(Array.isArray(staffRows) ? staffRows : []);
    });
  }, [isStaff, user, canApproveRequisitions]);

  const filteredStaff = staff.filter((row) => {
    const ids = String(row.company_ids || row.company_id || "").split(",").map((id) => id.trim());
    return (row.staff_type || "distributor") === sellerType && ids.includes(String(companyId));
  });

  const historyStaff = staff.filter((row) => {
    if (!historyCompanyId) return true;
    const companyIds = String(row.company_ids || row.company_id || "").split(",").map((id) => id.trim());
    return companyIds.includes(String(historyCompanyId));
  });

  const availableStock = useMemo(
    () => stock.filter((item) => Number(item.total_current_stock_in_pcs) > 0),
    [stock]
  );

  const fetchHistory = useCallback(async (selectedStaffId, selectedCompanyId, dateFilter = "") => {
    if (!selectedStaffId && isStaff) {
      setSavedRequisitions([]);
      return;
    }

    setLoadingHistory(true);
    try {
      const params = new URLSearchParams();
      if (selectedStaffId) params.set("staffId", String(selectedStaffId));
      if (selectedCompanyId) params.set("companyId", String(selectedCompanyId));
      if (dateFilter) params.set("date", dateFilter);
      const response = await fetch(`${API}/staff/purchase-requisitions?${params.toString()}`, {
        headers: auth(),
      });
      const data = await response.json();
      setSavedRequisitions(response.ok && Array.isArray(data.requisitions) ? data.requisitions : []);
    } catch {
      setSavedRequisitions([]);
    } finally {
      setLoadingHistory(false);
    }
  }, [isStaff]);

  useEffect(() => {
    fetchHistory(isStaff ? staffId : historyStaffId, historyCompanyId, historyDateFilter);
  }, [staffId, historyCompanyId, historyStaffId, historyDateFilter, fetchHistory, isStaff]);

  // Staff: today's daily target progress, refreshed whenever their list changes.
  useEffect(() => {
    if (!isStaff) return;
    fetch(`${API}/staff/purchase-requisitions/target`, { headers: auth() })
      .then((response) => (response.ok ? response.json() : { targets: [] }))
      .then((data) => setTargets(Array.isArray(data.targets) ? data.targets : []))
      .catch(() => setTargets([]));
  }, [isStaff, savedRequisitions]);

  // Below Target approval requests (approvers only).
  const loadTargetRequests = useCallback(async () => {
    if (isStaff || !(canApproveRequisitions || canApproveBelowTarget)) return;
    try {
      const response = await fetch(`${API}/staff/purchase-requisitions/target-requests`, { headers: auth() });
      const data = await response.json().catch(() => ({}));
      setTargetRequests(response.ok && Array.isArray(data.requests) ? data.requests : []);
    } catch {
      setTargetRequests([]);
    }
  }, [isStaff, canApproveRequisitions, canApproveBelowTarget]);

  useEffect(() => {
    loadTargetRequests();
  }, [loadTargetRequests, savedRequisitions]);

  const sendTargetRequest = async (group) => {
    const note = window.prompt(
      `Send ${group.staffName}'s ${group.companyName} requisitions on ${group.date} for Below Target approval?\n\nReason (optional):`,
      ""
    );
    if (note === null) return;
    const response = await fetch(`${API}/staff/purchase-requisitions/target-requests`, {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ staffId: group.staffId, companyId: group.companyId, date: group.date, note }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) alert(data.error || "Unable to send the request.");
    await loadTargetRequests();
  };

  const reviewTargetRequest = async (request, status) => {
    const approving = status === "approved";
    const note = approving
      ? ""
      : window.prompt("Reason for rejecting this request (optional):", "");
    if (note === null) return;
    if (approving && !window.confirm("Approve this request? All pending requisitions of that day will be approved.")) return;
    const response = await fetch(`${API}/staff/purchase-requisitions/target-requests/${request.id}`, {
      method: "PUT",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ status, note }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) alert(data.error || "Unable to update the request.");
    await fetchHistory(historyStaffId, historyCompanyId, historyDateFilter);
  };

  // Approve / reject one or more requisitions from the day View.
  const reviewRequisitions = async (rowsToReview, status) => {
    const failures = [];
    for (const row of rowsToReview) {
      try {
        const response = await fetch(`${API}/staff/purchase-requisitions/${row.id}/status`, {
          method: "PUT",
          headers: { ...auth(), "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) failures.push(`${row.requisition_number}: ${data.error || "Unable to update."}`);
      } catch (error) {
        failures.push(`${row.requisition_number}: ${error.message || "Unable to update."}`);
      }
    }
    await fetchHistory(historyStaffId, historyCompanyId, historyDateFilter);
    if (failures.length) alert(failures.slice(0, 5).join("\n"));
  };

  // Staff see queued requisitions in the Queue tab, not under Submitted.
  const historyRows = useMemo(
    () => savedRequisitions.filter((row) => !isStaff || row.status !== "draft"),
    [savedRequisitions, isStaff]
  );

  const groupedHistory = useMemo(() => {
    const groups = new Map();
    historyRows.forEach((row) => {
      const key = toDateInputValue(row.created_at) || "unknown";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    });
    return [...groups.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [historyRows]);

  const visibleRequisitionIds = useMemo(
    () => historyRows.map((row) => String(row.id || row.requisition_number)),
    [historyRows]
  );
  const allVisibleSelected = visibleRequisitionIds.length > 0
    && visibleRequisitionIds.every((id) => selectedRequisitionIds.includes(id));
  const someVisibleSelected = visibleRequisitionIds.some((id) => selectedRequisitionIds.includes(id));

  useEffect(() => {
    setSelectedRequisitionIds((current) => current.filter((id) => visibleRequisitionIds.includes(id)));
  }, [visibleRequisitionIds]);

  const toggleRequisition = (id) => {
    const key = String(id);
    setSelectedRequisitionIds((current) => (
      current.includes(key) ? current.filter((value) => value !== key) : [...current, key]
    ));
  };

  const toggleAllVisible = () => {
    setSelectedRequisitionIds(allVisibleSelected ? [] : visibleRequisitionIds);
  };

  const printSelectedRequisitions = () => {
    const selected = savedRequisitions.filter((row) => (
      selectedRequisitionIds.includes(String(row.id || row.requisition_number))
    ));
    printPurchaseRequisitionsPdf(selected);
  };

  const chooseCompany = async (value) => {
    setCompanyId(value);
    if (!isStaff) setStaffId("");
    setOutletId("");
    setItems([]);
    setSelectedItem(null);
    setQuantity("");
    setSavedRequisitions([]);
    const selected = companies.find((row) => String(row.id) === String(value));
    if (!selected) return setStock([]);
    const response = await fetch(`${API}/staff/current-stock?companyName=${encodeURIComponent(selected.name)}`);
    const data = await response.json();
    setStock((data.items || []).filter((item) => Number(item.total_current_stock_in_pcs) > 0));
  };

  const loadOutlets = useCallback(async (selectedStaffId, selectedDay) => {
    if (!selectedStaffId || !selectedDay) return setOutlets([]);
    const response = await fetch(`${API}/staff/${selectedStaffId}/outlets-by-day?day=${encodeURIComponent(selectedDay)}`);
    return setOutlets(response.ok ? await response.json() : []);
  }, []);

  // SIL staff only work today's day and its outlets; the Day field is locked below.
  const selectedCompanyName = companies.find((row) => String(row.id) === String(companyId))?.name;
  const isSilCompany = String(selectedCompanyName || "").trim().toUpperCase() === "SIL";
  // SALONI requisitions use the Retail Price or the staff member's own price, not below the
  // purchase price (the server enforces this too).
  const isRetailOnly = String(selectedCompanyName || "").trim().toUpperCase() === "SALONI";
  useEffect(() => {
    setPriceType("retail");
    setOwnPrice("");
  }, [isRetailOnly]);
  useEffect(() => {
    if (!isStaff || !staffId || !isSilCompany) return;
    const autoDay = sellerType === "cnf" ? "CNF" : new Date().toLocaleDateString("en-US", { weekday: "long" });
    setDay(autoDay);
    setOutletId("");
    loadOutlets(staffId, autoDay);
  }, [isStaff, staffId, isSilCompany, sellerType, loadOutlets]);

  // An outlet with overdue credit can't be used: show the amount and clear the selection.
  // The server decides which companies this applies to, and blocks the save as well.
  useEffect(() => {
    if (!isStaff || !companyId || !outletId) return undefined;
    let stale = false;
    fetch(`${API}/staff/purchase-requisitions/outlet-overdue?companyId=${companyId}&outletId=${outletId}`, { headers: auth() })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Overdue check failed (${response.status})`);
        const data = await response.json();
        if (stale || !data.overdue) return;
        setOverdueInfo(data.overdue);
        setOutletId("");
      })
      .catch((error) => {
        console.error("Error checking outlet overdue:", error);
        if (!stale) setOverdueInfo({ message: "Could not check this outlet's overdue. Please select the outlet again." });
      });
    return () => { stale = true; };
  }, [isStaff, companyId, outletId]);

  // SALONI prices include GST: it is taken out of the price, never added on top.
  const gstFactor = (gstPercent) => 1 + (Number(gstPercent) || 5) / 100;
  // Lowest own price for these lots: their purchase price (before GST) with its GST.
  const lowestOwnPrice = (lots) => Math.round((minOwnPrice(lots) * gstFactor(selectedItem?.gst_percent) + Number.EPSILON) * 100) / 100;
  // For the lots the entered quantity will come from (the first lot until then).
  const ownPriceMinimum = lowestOwnPrice(
    takeFromLots((selectedItem?.lots || []).map((lot) => ({ ...lot })), Number(quantity) || 1).taken.map(({ lot }) => lot)
  );

  const shownPrice = Number(priceType === "custom" ? ownPrice
    : (selectedItem?.lots || []).find((lot) => Number(lot.pcs) > 0)?.retail_price || selectedItem?.retail_price) || 0;

  const addItem = () => {
    if (!selectedItem) return alert("Select an available item.");
    const qty = Number(quantity);
    if (!qty || qty > Number(selectedItem.total_current_stock_in_pcs)) {
      return alert(`Quantity cannot exceed current stock (${selectedItem.total_current_stock_in_pcs}).`);
    }
    // Free goods bought as free (ERP ID ends in -FREE): their own stock, at Rs. 0.
    const freeItem = String(selectedItem.product_erp_id || "").trim().toUpperCase().endsWith("-FREE");
    const rate = freeItem ? 0 : priceType === "wholesale" ? selectedItem.wholesale_price : selectedItem.retail_price;
    const base = {
      productErpId: selectedItem.product_erp_id,
      productName: selectedItem.product_name,
      variantName: selectedItem.variant_name,
      hsnCode: selectedItem.hsn_code,
      mrp: selectedItem.mrp,
      gstPercent: selectedItem.gst_percent || 5,
      available: selectedItem.total_current_stock_in_pcs,
      priceType: freeItem ? "free" : priceType,
    };
    // Same item at several MRPs: the qty is taken lot by lot (earliest expiry, then lowest
    // MRP), one line per lot at that lot's MRP and rate.
    const lots = (selectedItem.lots || []).map((lot) => ({ ...lot }));
    const { taken } = takeFromLots(lots, qty);
    const isOwnPrice = !freeItem && isRetailOnly && priceType === "custom";
    if (isOwnPrice) {
      const minimum = lowestOwnPrice(taken.map(({ lot }) => lot));
      if (!/^\d+(\.\d{1,2})?$/.test(ownPrice.trim()) || Number(ownPrice) <= 0) {
        return alert("Enter your own price with at most two decimal places.");
      }
      if (!minimum) return alert("The purchase price of this item is missing. Use the Retail Price or ask the office to update it.");
      if (Number(ownPrice) < minimum) return alert(`Your price can't be less than the purchase price of ₹${minimum.toFixed(2)} including GST.`);
    }
    const lines = taken.length
      ? taken.map(({ lot, qty: lotQty }) => ({
        ...base,
        mrp: lot.mrp,
        batchNumber: lot.batchNumber || "",
        expiryDate: lot.expiryDate || "",
        quantity: lotQty,
        rate: freeItem ? 0 : isOwnPrice ? Number(ownPrice) : Number(lotPrice(lot, priceType) || rate || 0),
        fromLot: true,
      }))
      : [{ ...base, quantity: qty, rate: Number(rate || 0) }];
    setItems((prev) => [...prev.filter((row) => row.productErpId !== selectedItem.product_erp_id), ...lines]);
    setSelectedItem(null);
    setQuantity("");
    setOwnPrice("");
  };

  const save = async () => {
    if (!sellerType || !companyId || !staffId || !outletId || !items.length) {
      return alert("Choose seller type, company, staff, outlet, and items.");
    }
    if (!billType) return alert("Choose Cash or Credit for this requisition.");

    setSaving(true);
    try {
      const response = await fetch(`${API}/staff/purchase-requisitions`, {
        method: "POST",
        headers: { ...auth(), "Content-Type": "application/json" },
        body: JSON.stringify({
          sellerType,
          companyId,
          staffId,
          outletId,
          outletDay: day,
          billType,
          items: items.map((item) => ({
            productErpId: item.productErpId,
            quantity: item.quantity,
            priceType: item.priceType,
            customPrice: item.priceType === "custom" ? item.rate : undefined,
            // The lot this line is for; the server takes it first.
            mrp: item.fromLot ? item.mrp : undefined,
            batchNumber: item.batchNumber,
            expiryDate: item.expiryDate,
          })),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (data.overdue) {
          setOverdueInfo(data.overdue);
          setOutletId("");
        } else {
          alert(data.error || "Unable to create requisition.");
        }
        return;
      }

      const requisition = data.requisition;
      setResult(requisition.status === "draft"
        ? `${requisition.requisition_number} (added to your Queue — Final Submit it there)`
        : requisition.requisition_number);
      setItems([]);
      setBillType("");
      setSelectedItem(null);
      setQuantity("");
      await fetchHistory(isStaff ? staffId : historyStaffId, historyCompanyId, historyDateFilter);
      // Printing used to start automatically here. Browsers treat the print dialog as
      // modal, leaving the staff portal unusable until it is closed. The saved
      // requisition is immediately available in the list below via its View button.
    } catch (error) {
      console.error("Unable to create purchase requisition:", error);
      alert(error.message || "Unable to create requisition. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const reviewRequisition = async (requisitionId, status) => {
    const action = status === "approved" ? "approve" : "cancel";
    if (!window.confirm(`Are you sure you want to ${action} this requisition?`)) return;
    const response = await fetch(`${API}/staff/purchase-requisitions/${requisitionId}/status`, {
      method: "PUT",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const data = await response.json();
    if (!response.ok) return alert(data.error || `Unable to ${action} requisition.`);
    await fetchHistory(isStaff ? staffId : historyStaffId, historyCompanyId, historyDateFilter);
  };

  const deletePendingRequisition = async (row) => {
    if (!["pending", "draft"].includes(row.status)) return;
    if (!window.confirm(`Delete ${row.status} requisition ${row.requisition_number}? This cannot be undone.`)) return;

    const response = await fetch(`${API}/staff/purchase-requisitions/${row.id}`, {
      method: "DELETE",
      headers: auth(),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return alert(data.error || "Unable to delete requisition.");

    setSelectedRequisitionIds((current) => current.filter((id) => id !== String(row.id)));
    await fetchHistory(isStaff ? staffId : historyStaffId, historyCompanyId, historyDateFilter);
  };

  const historyFilters = (
    <>
                {!isStaff && user?.role === "admin" && <MDBox minWidth={160}>
                  <MDTypography variant="caption" fontWeight="bold">Company Type</MDTypography>
                  <FormControl fullWidth>
                    <Select
                      value={historyCompanyType}
                      displayEmpty
                      onChange={(e) => {
                        const type = e.target.value;
                        setHistoryCompanyType(type);
                        const current = companies.find((company) => String(company.id) === String(historyCompanyId));
                        if (current && type && current.type !== type) {
                          setHistoryCompanyId("");
                          setHistoryStaffId("");
                        }
                      }}
                      sx={{ height: 44 }}
                    >
                      <MenuItem value="">All Types</MenuItem>
                      {COMPANY_TYPES.map((type) => (
                        <MenuItem key={type.value} value={type.value}>{type.label}</MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </MDBox>}
                {!isStaff && user?.role === "admin" && <MDBox minWidth={200}>
                  <MDTypography variant="caption" fontWeight="bold">Company</MDTypography>
                  <FormControl fullWidth>
                    <Select
                      value={historyCompanyId}
                      displayEmpty
                      onChange={(e) => {
                        setHistoryCompanyId(e.target.value);
                        setHistoryStaffId("");
                      }}
                      sx={{ height: 44 }}
                    >
                      <MenuItem value="">All Companies</MenuItem>
                      {companies.filter((company) => !historyCompanyType || company.type === historyCompanyType).map((company) => (
                        <MenuItem key={company.id} value={String(company.id)}>{company.name}</MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </MDBox>}
                {!isStaff && user?.role === "admin" && <MDBox minWidth={200}>
                  <MDTypography variant="caption" fontWeight="bold">Staff</MDTypography>
                  <FormControl fullWidth>
                    <Select value={historyStaffId} displayEmpty onChange={(e) => setHistoryStaffId(e.target.value)} sx={{ height: 44 }}>
                      <MenuItem value="">All Staff</MenuItem>
                      {historyStaff.map((member) => (
                        <MenuItem key={member.id} value={String(member.id)}>{member.name}</MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </MDBox>}
                <MDBox minWidth={220}>
                  <MDInput
                    type="date"
                    label="Filter by Date"
                    fullWidth
                    value={historyDateFilter}
                    onChange={(e) => setHistoryDateFilter(e.target.value)}
                    InputLabelProps={{ shrink: true }}
                  />
                </MDBox>
    </>
  );

  const queuedCount = targets.reduce((sum, target) => sum + (Number(target.draftCount) || 0), 0);

  return (
    <DashboardLayout>
      <DashboardNavbar />
      <MDBox py={3}>
        {isStaff && (
          <Card sx={{ mb: 3 }}>
            <MDBox px={3} pt={3}>
              <MDTypography variant="h4" fontWeight="bold">Purchase Requisition</MDTypography>
              <MDTypography variant="button" color="text" display="block" mb={2}>
                Add requisitions one by one, then Final Submit each date from the Queue.
              </MDTypography>
              <TargetProgress targets={targets} onOpenQueue={() => setStaffTab("queue")} />
              <Tabs
                value={staffTab}
                onChange={(_, value) => setStaffTab(value)}
                sx={{ maxWidth: 640, "& .MuiTab-root": { textTransform: "none", fontWeight: 600 } }}
              >
                <Tab value="new" label="New Requisition" />
                <Tab value="queue" label={`Queue (${queuedCount})`} />
                <Tab value="submitted" label="Submitted" />
              </Tabs>
            </MDBox>
          </Card>
        )}

        {isStaff && staffTab === "queue" && (
          <RequisitionQueue
            refreshKey={savedRequisitions}
            onChanged={() => fetchHistory(staffId, historyCompanyId, historyDateFilter)}
          />
        )}

        {isStaff && staffTab === "new" && <Card>
          <MDBox p={3}>
            <MDBox display="flex" alignItems="center" gap={1} mb={2}>
              <Icon color="info">storefront</Icon>
              <MDTypography variant="h6" fontWeight="medium">Outlet details</MDTypography>
            </MDBox>
            <Grid container spacing={2}>
              {[
                ["Seller Type", sellerType, (v) => { setSellerType(v); setCompanyId(""); }, [
                  { id: "distributor", name: "Distributor" }, { id: "cnf", name: "CNF" },
                ]],
                ["Company", companyId, chooseCompany, companies.filter((c) => !sellerType || c.type === sellerType)],
                ["Staff", staffId, (v) => { setStaffId(v); setOutletId(""); loadOutlets(v, day); }, filteredStaff.map((s) => ({ id: s.id, name: s.name }))],
                ["Day", day, (v) => { setDay(v); setOutletId(""); loadOutlets(staffId, v); }, days.map((name) => ({ id: name, name }))],
                ["Outlet", outletId, setOutletId, outlets.map((o) => ({ id: o.id, name: o.outlet_name }))],
              ].map(([label, value, change, options]) => (
                <Grid item xs={12} md={2.4} key={label}>
                  <MDTypography variant="caption" fontWeight="bold">{label}</MDTypography>
                  <FormControl fullWidth>
                    <Select
                      value={value}
                      displayEmpty
                      disabled={isStaff && (["Seller Type", "Staff"].includes(label) || (label === "Day" && isSilCompany))}
                      onChange={(e) => change(e.target.value)}
                      sx={{ height: 48 }}
                    >
                      <MenuItem value="">Select {label}</MenuItem>
                      {options.map((o) => <MenuItem key={o.id} value={String(o.id)}>{o.name}</MenuItem>)}
                    </Select>
                  </FormControl>
                </Grid>
              ))}
            </Grid>

            <Divider sx={{ my: 3 }} />
            <MDBox display="flex" alignItems="center" gap={1} mb={2}>
              <Icon color="info">inventory_2</Icon>
              <MDTypography variant="h6" fontWeight="medium">Add products</MDTypography>
            </MDBox>
            <Grid container spacing={2} alignItems="flex-end">
              <Grid item xs={12} md={5}>
                <MDTypography variant="caption" fontWeight="bold">Product</MDTypography>
                <Autocomplete
                  options={availableStock}
                  value={selectedItem}
                  onChange={(_, value) => {
                    setSelectedItem(value);
                    setQuantity("");
                    setOwnPrice("");
                  }}
                  getOptionLabel={(o) => o.product_name || ""}
                  renderOption={(props, option) => (
                    <li {...props}>
                      {option.product_name}{option.variant_name ? ` | Variant: ${option.variant_name}` : ""}{option.product_erp_id ? ` | ERP: ${option.product_erp_id}` : ""}
                    </li>
                  )}
                  renderInput={(params) => <MDInput {...params} placeholder="Search product" />}
                />
              </Grid>
              <Grid item xs={6} md={2}>
                <MDInput label="Quantity" type="number" fullWidth value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              </Grid>
              <Grid item xs={6} md={3}>
                <FormControl fullWidth>
                  <Select value={priceType} onChange={(e) => setPriceType(e.target.value)} sx={{ height: 44 }}>
                    <MenuItem value="retail">Retail Price</MenuItem>
                    {isRetailOnly
                      ? <MenuItem value="custom">Own Price</MenuItem>
                      : <MenuItem value="wholesale">Wholesale Price</MenuItem>}
                  </Select>
                </FormControl>
              </Grid>
              {isRetailOnly && priceType === "custom" && (
                <Grid item xs={12} md={2} order={{ md: 1 }}>
                  <MDInput
                    label="Own price (incl. GST)"
                    type="number"
                    fullWidth
                    value={ownPrice}
                    onChange={(e) => setOwnPrice(e.target.value)}
                    inputProps={{ min: 0, step: "0.01" }}
                  />
                </Grid>
              )}
              <Grid item xs={12} md={2}>
                <MDButton color="info" variant="outlined" fullWidth onClick={addItem}>
                  <Icon sx={{ mr: 0.5 }}>add</Icon> Add Product
                </MDButton>
              </Grid>
            </Grid>

            {selectedItem && (
              <MDBox display="flex" gap={1} flexWrap="wrap" mt={1.5}>
                <Chip size="small" variant="outlined" label={`ERP ID: ${selectedItem.product_erp_id || "—"}`} />
                <Chip size="small" variant="outlined" label={`Variant: ${selectedItem.variant_name || "—"}`} />
                <Chip size="small" variant="outlined" label={`MRP: ${selectedItem.mrp ?? "—"}`} />
                <Chip size="small" color="success" variant="outlined" label={`In stock: ${selectedItem.total_current_stock_in_pcs}`} />
                {isRetailOnly && priceType === "custom" && ownPriceMinimum > 0 && (
                  <Chip size="small" color="warning" variant="outlined" label={`Lowest own price: ₹${ownPriceMinimum.toFixed(2)} incl. GST`} />
                )}
                {isRetailOnly && shownPrice > 0 && (
                  <Chip
                    size="small" color="info" variant="outlined"
                    label={`Rate before GST: ₹${(shownPrice / gstFactor(selectedItem.gst_percent)).toFixed(2)} · after GST: ₹${shownPrice.toFixed(2)}`}
                  />
                )}
                {(selectedItem.lots || []).length > 1 && (
                  <MDTypography variant="caption" color="text" sx={{ width: "100%" }}>
                    Sells in this order (earliest expiry, then lowest MRP):{" "}
                    {selectedItem.lots.map((lot, i) => (
                      <span key={lotKey(lot)}>
                        {i > 0 ? " → " : ""}
                        <b>{lotLabel(lot)}</b> ({lot.pcs} pcs)
                      </span>
                    ))}
                  </MDTypography>
                )}
              </MDBox>
            )}

            {items.length > 0 ? <TableContainer sx={{ mt: 3, boxShadow: "none", border: "1px solid #e5e7eb" }}>
              <Table size="small">
                <TableHead sx={{ display: "table-header-group", backgroundColor: "#f8fafc" }}>
                  <TableRow>
                    {["Sr", "ERP ID", "Item Name", "Variant", "HSN", "MRP", "Available", "Qty", "Price Type", ...(isRetailOnly ? ["Rate before GST", "Rate after GST"] : ["Rate"]), "Amount", "Action"].map((h) => (
                      <TableCell key={h} sx={{ fontWeight: 700, fontSize: 13 }}>{h}</TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map((item, i) => (
                    <TableRow key={`${item.productErpId}|${lotKey(item)}`}>
                      <TableCell>{i + 1}</TableCell>
                      <TableCell>{item.productErpId}</TableCell>
                      <TableCell>{item.productName}</TableCell>
                      <TableCell>{item.variantName}</TableCell>
                      <TableCell>{item.hsnCode}</TableCell>
                      <TableCell>
                        {item.mrp}
                        {item.expiryDate ? (
                          <div style={{ fontSize: 11, color: "#64748b" }}>
                            exp {String(item.expiryDate).slice(0, 10).split("-").reverse().join("/")}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell>{item.available}</TableCell>
                      <TableCell>{item.quantity}</TableCell>
                      <TableCell>{item.priceType === "custom" ? "own price" : item.priceType}</TableCell>
                      {isRetailOnly && <TableCell>{(item.rate / gstFactor(item.gstPercent)).toFixed(2)}</TableCell>}
                      <TableCell>{isRetailOnly ? Number(item.rate).toFixed(2) : item.rate}</TableCell>
                      <TableCell>{(item.quantity * item.rate).toFixed(2)}</TableCell>
                      <TableCell>
                        <MDButton
                          color="error"
                          variant="text"
                          title="Delete item"
                          aria-label={`Delete ${item.productName}`}
                          onClick={() => setItems((p) => p.filter((_, x) => x !== i))}
                        >
                          <Icon fontSize="small">delete</Icon>
                        </MDButton>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer> : (
              <MDBox mt={3} p={3} textAlign="center" borderRadius="lg" sx={{ border: "1px dashed #cbd5e1" }}>
                <MDTypography variant="button" color="text">No products added yet.</MDTypography>
              </MDBox>
            )}

            {result && (
              <Alert
                severity="success"
                sx={{ mt: 2 }}
                onClose={() => setResult("")}
              >
                Requisition Number: {result}
              </Alert>
            )}

            <MDBox display="flex" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={2} mt={3}>
              <MDTypography variant="button" fontWeight="medium">
                {items.length} product{items.length === 1 ? "" : "s"} · {items.reduce((sum, item) => sum + item.quantity, 0)} pcs ·{" "}
                ₹{items.reduce((sum, item) => sum + item.quantity * item.rate, 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}
              </MDTypography>
              <MDBox display="flex" alignItems="center" gap={1} ml="auto">
                <MDTypography variant="caption" fontWeight="bold">Cash / Credit *</MDTypography>
                <FormControl sx={{ minWidth: 150 }}>
                  <Select value={billType} displayEmpty inputProps={{ "aria-label": "Cash or Credit" }} onChange={(e) => setBillType(e.target.value)} sx={{ height: 44 }}>
                    <MenuItem value="" disabled>Choose</MenuItem>
                    {BILL_TYPE_OPTIONS.map((option) => <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>)}
                  </Select>
                </FormControl>
              </MDBox>
              <MDButton color="info" variant="gradient" onClick={save} disabled={saving}>
                <Icon sx={{ mr: 0.5 }}>{saving ? "hourglass_top" : "playlist_add"}</Icon>
                {saving ? "Saving..." : targets.some((target) => String(target.companyId) === String(companyId)) ? "Add to Queue" : "Create Requisition"}
              </MDButton>
            </MDBox>
          </MDBox>
        </Card>}

        {!isStaff && (
          <Card sx={{ mt: 3 }}>
            <MDBox p={3}>
              <ApprovalQueue
                rows={savedRequisitions}
                loading={loadingHistory}
                filters={<MDBox display="flex" gap={2} flexWrap="wrap" alignItems="flex-end">{historyFilters}</MDBox>}
                canApprove={canApproveRequisitions}
                canApproveBelowTarget={canApproveBelowTarget}
                onReview={reviewRequisitions}
                isAdmin={isAdmin}
                requests={targetRequests}
                onRequest={sendTargetRequest}
                onReviewRequest={reviewTargetRequest}
              />
            </MDBox>
          </Card>
        )}

        {isStaff && staffId && staffTab === "submitted" && (
          <Card>
            <MDBox p={3}>
              <MDBox display="flex" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={2} mb={2}>
                <MDBox>
                  <MDTypography variant="h6" fontWeight="bold">Submitted Requisitions</MDTypography>
                  <MDTypography variant="caption" color="text">
                    {isStaff
                      ? "Your submitted requisitions, grouped by date."
                      : staffId
                        ? "Showing requisitions for selected staff, grouped by date."
                        : "Review queue for all staff requisitions."}
                  </MDTypography>
                </MDBox>
                <MDButton
                  color="info"
                  variant="gradient"
                  disabled={!selectedRequisitionIds.length}
                  onClick={printSelectedRequisitions}
                >
                  <Icon sx={{ mr: 0.5 }}>print</Icon>
                  Print Selected ({selectedRequisitionIds.length})
                </MDButton>
                {historyFilters}
              </MDBox>

              {loadingHistory ? (
                <MDTypography variant="body2" color="text">Loading requisitions...</MDTypography>
              ) : groupedHistory.length === 0 ? (
                <MDTypography variant="body2" color="text">
                  No requisitions found{historyDateFilter ? " on the selected date" : ""}.
                </MDTypography>
              ) : (
                groupedHistory.map(([dateKey, rows]) => (
                  <MDBox key={dateKey} mb={3}>
                    <MDTypography variant="button" fontWeight="bold" color="dark" mb={1} display="block">
                      {formatDateLabel(dateKey)}
                    </MDTypography>
                    <TableContainer>
                      <Table size="small">
                        <TableHead sx={{ display: "table-header-group" }}>
                          <TableRow>
                            {[
                              "Select", "Sr. No.", "Requisition No", ...(!isStaff ? ["Staff", "Company"] : []),
                              "Outlet", "Items", "Total Qty", "Value", "Total Payable", "Cash / Credit", "Status", "Invoice No.",
                              ...(isStaff ? ["Delivery Status", "Status Date", "Cancellation Reason"] : []),
                              "View",
                              ...(isStaff ? ["Delete"] : []),
                              ...(!isStaff && canApproveRequisitions ? ["Approval Action"] : []),
                            ].map((h) => (
                              <TableCell
                                key={h}
                                sx={{ fontWeight: 700 }}
                                padding={h === "Select" ? "checkbox" : "normal"}
                              >
                                {h === "Select" ? (
                                  <Checkbox
                                    checked={allVisibleSelected}
                                    indeterminate={!allVisibleSelected && someVisibleSelected}
                                    onChange={toggleAllVisible}
                                    inputProps={{ "aria-label": "Select all visible requisitions" }}
                                  />
                                ) : h}
                              </TableCell>
                            ))}
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {rows.map((row, index) => (
                            <TableRow
                              key={row.id || row.requisition_number}
                              sx={
                                isStaff && row.delivery_status === "cancelled"
                                  ? { backgroundColor: "#fee2e2" }
                                  : isStaff && row.delivery_status === "delivered"
                                  ? { backgroundColor: "#86b887" }
                                  : row.status === "invoiced"
                                  ? { backgroundColor: "#86b887" }
                                  : row.status === "approved"
                                  ? { backgroundColor: "#dcfce7" }
                                  : row.status === "cancelled"
                                    ? { backgroundColor: "#fee2e2" }
                                    : {}
                              }
                            >
                              <TableCell padding="checkbox">
                                <Checkbox
                                  checked={selectedRequisitionIds.includes(String(row.id || row.requisition_number))}
                                  onChange={() => toggleRequisition(row.id || row.requisition_number)}
                                  inputProps={{ "aria-label": `Select requisition ${row.requisition_number}` }}
                                />
                              </TableCell>
                              <TableCell>{index + 1}</TableCell>
                              <TableCell>{row.requisition_number}</TableCell>
                              {!isStaff && <TableCell>{row.staff_name}</TableCell>}
                              {!isStaff && <TableCell>{row.company_name}</TableCell>}
                              <TableCell>{row.outlet_name}</TableCell>
                              <TableCell>{row.item_count}</TableCell>
                              <TableCell>{Number(row.total_quantity || 0).toFixed(2)}</TableCell>
                              <TableCell>{Number(row.total_amount || 0).toFixed(2)}</TableCell>
                              <TableCell>{getRequisitionTotalPayable(row).toFixed(2)}</TableCell>
                              <TableCell>{billTypeLabel(row.bill_type)}</TableCell>
                              <TableCell>{row.status === "draft" ? "in queue (not submitted)" : row.status || "open"}</TableCell>
                              <TableCell>{row.invoiced_invoice_number || "—"}</TableCell>
                              {isStaff && (
                                <TableCell sx={{ fontWeight: 700 }}>
                                  {deliveryStatusLabel(row.delivery_status)}
                                </TableCell>
                              )}
                              {isStaff && (
                                <TableCell>
                                  {row.delivery_status_at ? formatDateLabel(row.delivery_status_at) : "—"}
                                </TableCell>
                              )}
                              {isStaff && (
                                <TableCell sx={{ minWidth: 180 }}>
                                  {row.cancellation_reason || "—"}
                                </TableCell>
                              )}
                              <TableCell>
                                <MDButton
                                  color="info"
                                  variant="text"
                                  size="small"
                                  title={`View requisition\nSubmitted: ${formatDateTime(row.created_at)}`}
                                  aria-label={`View requisition ${row.requisition_number}`}
                                  onClick={() => printPurchaseRequisitionPdf(row)}
                                >
                                  <Icon fontSize="small">visibility</Icon>
                                </MDButton>
                              </TableCell>
                              {isStaff && (
                                <TableCell>
                                  {["pending", "draft"].includes(row.status) ? (
                                    <MDButton
                                      color="error"
                                      variant="outlined"
                                      size="small"
                                      title="Delete pending requisition"
                                      aria-label={`Delete requisition ${row.requisition_number}`}
                                      onClick={() => deletePendingRequisition(row)}
                                    >
                                      <Icon fontSize="small">delete</Icon>
                                    </MDButton>
                                  ) : (
                                    <MDTypography variant="caption" color="text">—</MDTypography>
                                  )}
                                </TableCell>
                              )}
                              {!isStaff && canApproveRequisitions && (
                                <TableCell>
                                  {["open", "pending"].includes(row.status || "pending") ? (
                                    <MDBox display="flex" gap={1}>
                                      <MDButton
                                        color="success"
                                        variant="gradient"
                                        size="small"
                                        title="Approve requisition"
                                        aria-label="Approve requisition"
                                        onClick={() => reviewRequisition(row.id, "approved")}
                                      >
                                        <Icon fontSize="small">check</Icon>
                                      </MDButton>
                                      <MDButton
                                        color="error"
                                        variant="outlined"
                                        size="small"
                                        title="Cancel requisition"
                                        aria-label="Cancel requisition"
                                        onClick={() => reviewRequisition(row.id, "cancelled")}
                                      >
                                        <Icon fontSize="small">close</Icon>
                                      </MDButton>
                                    </MDBox>
                                  ) : (
                                    <Icon fontSize="small" title="Reviewed" color="success">task_alt</Icon>
                                  )}
                                </TableCell>
                              )}
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </MDBox>
                ))
              )}
            </MDBox>
          </Card>
        )}
      </MDBox>
      <Dialog open={Boolean(overdueInfo)} onClose={() => setOverdueInfo(null)} fullWidth maxWidth="xs">
        <DialogTitle>{overdueInfo?.outletName ? "Outlet has overdue" : "Overdue check"}</DialogTitle>
        <DialogContent dividers>
          <MDTypography variant="body2">{overdueInfo?.message}</MDTypography>
          {overdueInfo?.outletName && (
            <MDBox mt={2}>
              <MDTypography variant="button" display="block">Outlet: <strong>{overdueInfo.outletName}</strong></MDTypography>
              <MDTypography variant="button" display="block">Overdue days: <strong>{overdueInfo.maxOverdueDays}</strong></MDTypography>
              <MDTypography variant="button" display="block" color="error">
                Overdue amount: <strong>₹{Number(overdueInfo.amount).toLocaleString("en-IN", { maximumFractionDigits: 2 })}</strong>
              </MDTypography>
            </MDBox>
          )}
        </DialogContent>
        <DialogActions>
          <MDButton color="info" size="small" onClick={() => setOverdueInfo(null)}>OK</MDButton>
        </DialogActions>
      </Dialog>
      <Footer />
    </DashboardLayout>
  );
}

export default PurchaseRequisition;
