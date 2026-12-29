import { useCallback, useEffect, useMemo, useState } from "react";
import { MdEdit, MdKey, MdLockReset } from "react-icons/md";
import { apiFetch } from "../auth";
import { ConfirmDialog, EditDialog, Field, PageHeader, readJson, useFlash } from "../components/ui";
import { CredentialsDialog } from "./AddDistributor";

// Sales > Sales Persons (admin only). Makes the login (BFPSP001, ... and a password) of a person
// who works on the Sales Portal, and chooses which distributors that person may work for.

const emptyForm = { name: "", contactNo: "", distributorIds: [] };

const validate = (f) => {
  if (!f.name.trim()) return "Enter the name.";
  if (!/^\d{10}$/.test(f.contactNo)) return "Enter a 10-digit mobile number.";
  if (!f.distributorIds.length) return "Choose at least one distributor.";
  return "";
};

const send = async (path, method, body) => {
  const res = await apiFetch(path, {
    method,
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const data = await readJson(res);
  if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
};

function PersonFields({ form, setForm, distributors }) {
  const toggle = (id) =>
    setForm((f) => ({
      ...f,
      distributorIds: f.distributorIds.includes(id) ? f.distributorIds.filter((x) => x !== id) : [...f.distributorIds, id],
    }));
  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
      <Field label="Name" required>
        <input
          className="input w-full"
          maxLength={255}
          value={form.name}
          onChange={(e) => {
            const name = e.target.value;
            setForm((f) => ({ ...f, name }));
          }}
        />
      </Field>
      <Field label="Mobile number" required>
        <input
          type="tel"
          inputMode="numeric"
          maxLength={10}
          className="input w-full"
          value={form.contactNo}
          onChange={(e) => {
            const contactNo = e.target.value.replace(/\D/g, "");
            setForm((f) => ({ ...f, contactNo }));
          }}
        />
      </Field>
      <fieldset className="col-span-full">
        <legend className="mb-1 text-[13px] font-medium text-base-content/80">
          Distributors this person can work for<span className="text-secondary"> *</span>
        </legend>
        <div className="grid max-h-60 gap-1 overflow-auto rounded-box border border-base-300 p-2 sm:grid-cols-2">
          {distributors.map((d) => (
            <label key={d.id} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-base-200/60">
              <input type="checkbox" className="checkbox checkbox-sm" checked={form.distributorIds.includes(d.id)} onChange={() => toggle(d.id)} />
              <span className="min-w-0 flex-1 truncate">{d.distributor_name}</span>
              <span className="font-mono text-xs text-base-content/55">{d.is_active ? d.login_id : "Inactive"}</span>
            </label>
          ))}
          {!distributors.length && <p className="p-2 text-sm text-base-content/55">Choose the company to see its distributors.</p>}
        </div>
      </fieldset>
    </div>
  );
}

export default function SalesPersons() {
  const [show, flashNode] = useFlash();
  const [rows, setRows] = useState(null);
  const [distributors, setDistributors] = useState([]);
  const [companyId, setCompanyId] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [creds, setCreds] = useState(null);
  const [editing, setEditing] = useState(null); // { row, form, error }
  const [toReset, setToReset] = useState(null);

  const load = useCallback(async () => {
    try {
      const [people, dist] = await Promise.all([send("/staff/sales-persons", "GET"), send("/staff/distributors", "GET")]);
      setRows(people.salesPersons || []);
      setDistributors(dist.distributors || []);
    } catch (err) {
      setRows((r) => r || []);
      show(false, err.message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  // Companies that have distributors.
  const companies = useMemo(
    () => [...new Map(distributors.filter((d) => d.company_id).map((d) => [d.company_id, d.company_name])).entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1]))),
    [distributors]
  );
  const ofCompany = (id) => distributors.filter((d) => String(d.company_id) === String(id));

  const run = async (work) => {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      show(false, err.message);
    } finally {
      setBusy(false);
    }
  };

  const add = async (e) => {
    e.preventDefault();
    const problem = companyId ? validate(form) : "Select the company.";
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      const body = await send("/staff/sales-persons", "POST", { ...form, companyId: Number(companyId) });
      show(true, body.message);
      setCreds({ name: form.name, ...body.credentials, fresh: true });
      setForm(emptyForm);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async (e) => {
    e.preventDefault();
    const problem = validate(editing.form);
    if (problem) {
      setEditing((x) => ({ ...x, error: problem }));
      return;
    }
    setBusy(true);
    try {
      const body = await send(`/staff/sales-persons/${editing.row.id}`, "PUT", editing.form);
      show(true, body.message);
      setEditing(null);
      load();
    } catch (err) {
      setEditing((x) => ({ ...x, error: err.message }));
    } finally {
      setBusy(false);
    }
  };

  const viewLogin = (row) =>
    run(async () => {
      const body = await send(`/staff/sales-persons/${row.id}/credentials`, "GET");
      setCreds({ name: row.name, row, ...body.credentials });
    });

  const setActive = (row) =>
    run(async () => {
      const body = await send(`/staff/sales-persons/${row.id}/active`, "PUT", { isActive: !row.is_active });
      show(true, body.message);
      load();
    });

  const resetPassword = () =>
    run(async () => {
      const row = toReset;
      const body = await send(`/staff/sales-persons/${row.id}/reset-password`, "POST");
      setToReset(null);
      setCreds({ name: row.name, ...body.credentials, fresh: true });
    });

  return (
    <div data-theme="dms" className="bg-transparent pb-20">
      <PageHeader eyebrow="Sales" title="Sales Persons">
        Make a login for a person who orders for distributors and sells to their outlets. They see only the distributors you choose here.
      </PageHeader>

      <form onSubmit={add} className="mb-5 rounded-box border border-base-300 bg-base-100">
        <div className="border-b border-base-300 px-4 py-3">
          <h2 className="font-semibold">New sales person</h2>
        </div>
        <fieldset disabled={busy} className="grid gap-3 p-4">
          <Field label="Company" required className="sm:max-w-sm">
            <select
              className="select w-full"
              value={companyId}
              onChange={(e) => {
                setCompanyId(e.target.value);
                setForm((f) => ({ ...f, distributorIds: [] }));
              }}
            >
              <option value="">{rows && !companies.length ? "Add a distributor first" : "Select company"}</option>
              {companies.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
          <PersonFields form={form} setForm={setForm} distributors={ofCompany(companyId)} />
        </fieldset>
        <div className="flex items-center gap-3 border-t border-base-300 bg-base-200/50 px-4 py-3">
          {error && <p className="text-sm text-error">{error}</p>}
          <button type="submit" className="btn btn-primary btn-sm ml-auto" disabled={busy}>
            {busy ? <span className="loading loading-spinner loading-xs" /> : <MdKey size={16} />}
            Save &amp; make login
          </button>
        </div>
      </form>

      <section className="rounded-box border border-base-300 bg-base-100">
        <h2 className="border-b border-base-300 px-4 py-3 font-semibold">Sales person logins</h2>
        {!rows ? (
          <p className="px-4 py-10 text-center">
            <span className="loading loading-spinner loading-sm" />
          </p>
        ) : !rows.length ? (
          <p className="px-4 py-10 text-center text-sm text-base-content/55">No sales persons yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table table-sm">
              <thead>
                <tr className="bg-base-200/60 text-base-content/70">
                  <th>Login ID</th>
                  <th>Name</th>
                  <th>Company</th>
                  <th>Distributors</th>
                  <th>Status</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id} className={p.is_active ? "" : "opacity-60"}>
                    <td className="font-mono text-xs font-semibold">{p.login_id}</td>
                    <td>
                      <div className="font-medium">{p.name}</div>
                      <div className="text-xs tabular-nums text-base-content/55">{p.contact_no}</div>
                    </td>
                    <td className="text-xs">{p.company_name}</td>
                    <td className="max-w-80 text-xs">{p.distributors.map((d) => d.distributor_name).join(", ") || "—"}</td>
                    <td>
                      <span className={`badge badge-sm ${p.is_active ? "badge-success" : "badge-ghost"}`}>{p.is_active ? "Active" : "Inactive"}</span>
                    </td>
                    <td className="whitespace-nowrap text-right">
                      <button type="button" className="btn btn-soft btn-primary btn-xs" disabled={busy} onClick={() => viewLogin(p)}>
                        <MdKey size={14} /> Login details
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs btn-square"
                        title="Edit"
                        disabled={busy}
                        onClick={() => setEditing({ row: p, error: "", form: { name: p.name, contactNo: p.contact_no, distributorIds: p.distributors.map((d) => d.id) } })}
                      >
                        <MdEdit size={15} />
                      </button>
                      <button type="button" className="btn btn-ghost btn-xs btn-square" title="Make a new password" disabled={busy} onClick={() => setToReset(p)}>
                        <MdLockReset size={16} />
                      </button>
                      <button type="button" className="btn btn-ghost btn-xs" disabled={busy} onClick={() => setActive(p)}>
                        {p.is_active ? "Deactivate" : "Activate"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <CredentialsDialog
        data={creds}
        onClose={() => setCreds(null)}
        onCopied={(text) => show(!text.startsWith("Copy failed"), text)}
        onReset={(row) => {
          setCreds(null);
          setToReset(row);
        }}
      />
      {editing && (
        <EditDialog
          title={`Edit ${editing.row.name}`}
          subtitle={`${editing.row.login_id} · ${editing.row.company_name}`}
          busy={busy}
          error={editing.error}
          onClose={() => setEditing(null)}
          onSubmit={saveEdit}
        >
          <PersonFields
            form={editing.form}
            setForm={(fn) => setEditing((x) => ({ ...x, error: "", form: fn(x.form) }))}
            distributors={ofCompany(editing.row.company_id)}
          />
        </EditDialog>
      )}
      {toReset && (
        <ConfirmDialog title="Make a new password?" confirmLabel="New password" busy={busy} onCancel={() => setToReset(null)} onConfirm={resetPassword}>
          The old password of {toReset.name} ({toReset.login_id}) will stop working.
        </ConfirmDialog>
      )}
      {flashNode}
    </div>
  );
}
