// Delivery Manager > Upload Invoice: for users given only the "Upload Invoice" permission.
// They upload invoice PDFs and the sales are added automatically (Auto Add Sales), with the
// same rules as Add Sales > Upload Invoice. Previous-day invoices stay admin only.
import { useState } from "react";
import DashboardLayout from "examples/LayoutContainers/DashboardLayout";
import DashboardNavbar from "examples/Navbars/DashboardNavbar";
import AssignDialog from "layouts/dashboard/AssignDialog";
import { useAuth } from "context/AuthContext";
import { useCompanyTypeLookup } from "utils/companyTypes";

export default function UploadInvoice() {
  const { user } = useAuth();
  const companyLookup = useCompanyTypeLookup();
  const [open, setOpen] = useState(false);
  const companies = companyLookup.companies.filter((company) => Number(company.creates_sale_bill ?? 1) !== 0);

  return (
    <DashboardLayout>
      <DashboardNavbar />
      <main className="py-6 text-slate-800">
        <header className="mb-5">
          <h1 className="m-0 text-2xl font-bold">Upload Invoice</h1>
          <p className="m-0 mt-1 text-sm text-slate-500">
            Upload invoice PDFs and the bills are added to sales automatically.
          </p>
        </header>
        <section className="max-w-2xl rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <ul className="m-0 mb-4 list-disc space-y-1 pl-5 text-sm text-slate-600">
            <li>Each invoice in the PDF is created as a sale under its outlet and marketing person.</li>
            <li>Invoices dated today up to 2 days ahead can be uploaded. Previous-day invoices are not allowed.</li>
            <li>Other-day bit or overdue outlets are sent to admin for approval; the sale is added once approved.</li>
          </ul>
          <button type="button" onClick={() => setOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
            Upload Invoice
          </button>
        </section>
        {open && (
          <AssignDialog open uploadMode allowPastDates={user?.role === "admin"} onClose={() => setOpen(false)} companies={companies} />
        )}
      </main>
    </DashboardLayout>
  );
}
