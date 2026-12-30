"use client";

import { useEffect, useState } from "react";
import {
  Users,
  Briefcase,
  CalendarCheck,
  Clock,
  FileText,
  Plus,
  Check,
  X,
  Trash2,
} from "lucide-react";

import {
  CustomFieldInputs,
  RecordCustomFields,
} from "@/components/custom-fields";
import { DownloadButton } from "@/components/download-button";
import { FromLink, tabFromLink, type PageLink } from "@/components/from-link";
import { AppShell } from "@/components/layout/app-shell";
import { PagedSection } from "@/components/paged-section";
import {
  choicesOf,
  RecordEditor,
  yesOrNo,
  type EditableField,
} from "@/components/record-editor";
import { RecordSelect } from "@/components/record-select";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import {
  PlaceField,
  type PlaceOption,
} from "@/components/settings/form-fields";
import {
  erpFetch,
  loadShellSession,
  type ShellSession,
} from "@/lib/erp-client";
import {
  toCustomFieldValues,
  useCustomFields,
  type CustomFieldValues,
} from "@/lib/custom-fields";
import { useOrganizationFormat } from "@/lib/organization-config";
import { usePermissions } from "@/lib/permissions";
import { usePagedList } from "@/lib/use-paged-list";

interface RefItem {
  id: string;
  name?: string;
  title?: string;
  code: string;
}

interface Employee {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  employmentType: string;
  status: string;
  customFields?: CustomFieldValues;
  branch?: PlaceOption | null;
  department?: PlaceOption | null;
  designation?: RefItem | null;
}

interface EmployeeDetail extends Employee {
  joiningDate?: string | null;
  designationId?: string | null;
  address?: string | null;
  emergencyContact?: string | null;
  documents: EmployeeDocument[];
}

interface EmployeeDocument {
  id: string;
  title: string;
  documentType: string;
  url?: string | null;
  notes?: string | null;
  createdAt: string;
  file?: { id: string; name: string } | null;
}

interface Designation {
  id: string;
  title: string;
  code: string;
  description?: string | null;
  isActive: boolean;
  _count?: { employees: number };
}

interface AttendanceRecord {
  id: string;
  date: string;
  checkIn?: string | null;
  checkOut?: string | null;
  status: string;
  notes?: string | null;
  employee: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
  };
}

interface LeaveRecord {
  id: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  reason: string;
  status: string;
  reviewNotes?: string | null;
  employee: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
  };
  approvedBy?: { firstName: string; lastName: string } | null;
}

const DESIGNATION_FIELDS: EditableField[] = [
  { key: "title", label: "Title", required: true, maxLength: 100 },
  {
    key: "isActive",
    label: "Status",
    type: "choice",
    required: true,
    choices: yesOrNo("Active", "Inactive"),
  },
  { key: "description", label: "Description", type: "long", maxLength: 500 },
];

/** Branch and department are not here: they have their own fields. */
const employeeFields = (
  designations: Designation[],
  current?: RefItem | null,
): EditableField[] => [
  { key: "firstName", label: "First name", required: true, maxLength: 80 },
  { key: "lastName", label: "Last name", required: true, maxLength: 80 },
  { key: "email", label: "Work email", type: "email", required: true },
  { key: "phone", label: "Phone", type: "tel", maxLength: 30 },
  {
    key: "designationId",
    label: "Designation",
    type: "choice",
    choices: designations
      .filter(({ id, isActive }) => isActive || id === current?.id)
      .map(({ id, title }) => [id, title] as const),
  },
  { key: "joiningDate", label: "Joining date", type: "date" },
  {
    key: "employmentType",
    label: "Employment type",
    type: "choice",
    required: true,
    choices: choicesOf("FULL_TIME", "PART_TIME", "CONTRACT", "INTERN"),
  },
  {
    key: "status",
    label: "Status",
    type: "choice",
    required: true,
    choices: choicesOf("ACTIVE", "ON_LEAVE", "TERMINATED"),
  },
  { key: "address", label: "Address", type: "long", maxLength: 300 },
  {
    key: "emergencyContact",
    label: "Emergency contact",
    type: "long",
    maxLength: 150,
  },
];

type TabKey = "employees" | "designations" | "attendance" | "leaves";

async function fetchHrData() {
  const [shell, meta, designations] = await Promise.all([
    loadShellSession(),
    erpFetch<{ branches: PlaceOption[]; departments: PlaceOption[] }>(
      "hr/metadata",
    ),
    erpFetch<Designation[]>("hr/designations"),
  ]);
  return { shell, meta, designations };
}

export default function EmployeesPage() {
  return <FromLink>{(link) => <EmployeesScreen link={link} />}</FromLink>;
}

function EmployeesScreen({ link }: { link: PageLink }) {
  const [session, setSession] = useState<ShellSession>({});
  const { day, today } = useOrganizationFormat();
  const linkedTab = tabFromLink<TabKey>(
    link,
    "employees",
    "designations",
    "attendance",
    "leaves",
  );
  const [tab, setTab] = useState<TabKey>(linkedTab);
  const searchFor = (key: TabKey) => (key === linkedTab ? link.search : "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // A new version loads what is on the screen again.
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((prev) => prev + 1);

  const access = usePermissions();
  const canUpdate = access.can("hr.update");
  const customFields = useCustomFields("EMPLOYEE");
  const [customInput, setCustomInput] = useState<Record<string, string>>({});

  const employees = usePagedList<Employee>(
    tab === "employees" ? "hr/employees" : null,
    version,
    searchFor("employees"),
  );
  const attendance = usePagedList<AttendanceRecord>(
    tab === "attendance" ? "hr/attendance" : null,
    version,
  );
  const leaves = usePagedList<LeaveRecord>(
    tab === "leaves" ? "hr/leaves" : null,
    version,
    searchFor("leaves"),
  );

  const [designations, setDesignations] = useState<Designation[]>([]);
  const [branches, setBranches] = useState<PlaceOption[]>([]);
  const [departments, setDepartments] = useState<PlaceOption[]>([]);
  const [selectedEmployee, setSelectedEmployee] =
    useState<EmployeeDetail | null>(null);

  // Forms
  const [empForm, setEmpForm] = useState({
    employeeCode: "",
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    branchId: "",
    departmentId: "",
    designationId: "",
    employmentType: "FULL_TIME",
  });
  const [desigForm, setDesigForm] = useState({
    title: "",
    code: "",
    description: "",
  });
  // An empty date means today, which depends on the time zone.
  const [attForm, setAttForm] = useState({
    employeeId: "",
    date: "",
    status: "PRESENT",
    notes: "",
  });
  const [leaveForm, setLeaveForm] = useState({
    employeeId: "",
    leaveType: "ANNUAL",
    startDate: "",
    endDate: "",
    reason: "",
  });
  const leaveStart = leaveForm.startDate || today();
  const leaveEnd = leaveForm.endDate || leaveStart;
  const [docForm, setDocForm] = useState({
    title: "",
    documentType: "ID_PROOF",
    url: "",
  });
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docToDelete, setDocToDelete] = useState<EmployeeDocument | null>(null);

  useEffect(() => {
    let active = true;
    fetchHrData()
      .then((data) => {
        if (!active) return;
        setSession(data.shell);
        setBranches(data.meta.branches);
        setDepartments(data.meta.departments);
        setDesignations(data.designations);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load HR data");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [version]);

  async function openProfile(id: string) {
    try {
      const detail = await erpFetch<EmployeeDetail>(`hr/employees/${id}`);
      setSelectedEmployee(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load profile");
    }
  }

  async function handleCreateEmployee(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("hr/employees", {
        method: "POST",
        body: JSON.stringify({
          ...empForm,
          branchId: empForm.branchId || undefined,
          departmentId: empForm.departmentId || undefined,
          designationId: empForm.designationId || undefined,
          phone: empForm.phone || undefined,
          customFields: toCustomFieldValues(customFields, customInput),
        }),
      });
      setEmpForm({
        employeeCode: "",
        firstName: "",
        lastName: "",
        email: "",
        phone: "",
        branchId: "",
        departmentId: "",
        designationId: "",
        employmentType: "FULL_TIME",
      });
      setCustomInput({});
      reload();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create employee",
      );
    }
  }

  async function handleMoveEmployee(
    field: "branchId" | "departmentId",
    value: string,
  ) {
    if (!selectedEmployee) return;
    setError(null);
    try {
      const updated = await erpFetch<Employee>(
        `hr/employees/${selectedEmployee.id}`,
        { method: "PATCH", body: JSON.stringify({ [field]: value || null }) },
      );
      setSelectedEmployee({
        ...selectedEmployee,
        branch: updated.branch,
        department: updated.department,
      });
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to move employee");
    }
  }

  async function handleCreateDesignation(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("hr/designations", {
        method: "POST",
        body: JSON.stringify(desigForm),
      });
      setDesigForm({ title: "", code: "", description: "" });
      reload();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create designation",
      );
    }
  }

  async function handleRecordAttendance(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("hr/attendance", {
        method: "POST",
        body: JSON.stringify({ ...attForm, date: attForm.date || today() }),
      });
      setAttForm((prev) => ({ ...prev, notes: "" }));
      reload();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to record attendance",
      );
    }
  }

  async function handleCreateLeave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch("hr/leaves", {
        method: "POST",
        body: JSON.stringify({
          ...leaveForm,
          startDate: leaveStart,
          endDate: leaveEnd,
        }),
      });
      setLeaveForm((prev) => ({ ...prev, reason: "" }));
      reload();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to submit leave request",
      );
    }
  }

  async function handleLeaveDecision(id: string, action: "approve" | "reject") {
    setError(null);
    try {
      await erpFetch(`hr/leaves/${id}/${action}`, {
        method: "PATCH",
        body: JSON.stringify({
          reviewNotes:
            action === "approve" ? "Approved from HR console" : "Declined",
        }),
      });
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update leave");
    }
  }

  async function handleAddDocument(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEmployee) return;
    try {
      let uploadedFileId: string | undefined;
      if (docFile) {
        const formData = new FormData();
        formData.append("file", docFile);
        const uploadRes = await fetch("/api/files/upload", {
          method: "POST",
          body: formData,
        });
        const uploadData = await uploadRes.json().catch(() => ({}));
        if (!uploadRes.ok) {
          throw new Error(uploadData?.message ?? "File upload failed");
        }
        uploadedFileId = uploadData.id;
      }

      await erpFetch(`hr/employees/${selectedEmployee.id}/documents`, {
        method: "POST",
        body: JSON.stringify({
          title: docForm.title,
          documentType: docForm.documentType,
          fileId: uploadedFileId,
          url: docForm.url || undefined,
        }),
      });
      setDocForm({ title: "", documentType: "ID_PROOF", url: "" });
      setDocFile(null);
      await openProfile(selectedEmployee.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add document");
    }
  }

  async function handleDeleteDocument(docId: string) {
    setDocToDelete(null);
    if (!selectedEmployee) return;
    setError(null);
    try {
      await erpFetch(`hr/employees/${selectedEmployee.id}/documents/${docId}`, {
        method: "DELETE",
      });
      await openProfile(selectedEmployee.id);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete document",
      );
    }
  }

  return (
    <AppShell
      currentUser={session.currentUser}
      organizationName={session.organizationName}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              Human Resources
            </h1>
            <p className="text-sm opacity-70">
              Manage employees, designations, attendance, leave approvals, and
              documents.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["employees", "Employees", Users],
                ["designations", "Designations", Briefcase],
                ["attendance", "Attendance", Clock],
                ["leaves", "Leave Requests", CalendarCheck],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition ${
                  tab === key
                    ? "bg-foreground text-background border-transparent"
                    : "border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/5"
                }`}
              >
                <Icon size={16} />
                {label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400">
            {error}
          </div>
        )}

        {loading ? (
          <div className="panel p-8 text-center text-sm opacity-70">
            Loading HR workspace...
          </div>
        ) : (
          <>
            {tab === "employees" && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="panel p-5 lg:col-span-2 overflow-x-auto">
                  <h2 className="mb-4 text-base font-semibold">
                    Employee Directory ({employees.total})
                  </h2>
                  <PagedSection list={employees} name="employees">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-black/10 dark:border-white/10 text-xs uppercase opacity-60">
                        <tr>
                          <th className="py-2 pr-3">Code</th>
                          <th className="py-2 pr-3">Name</th>
                          <th className="py-2 pr-3">Department</th>
                          <th className="py-2 pr-3">Designation</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2 text-right">Profile</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/5 dark:divide-white/5">
                        {employees.items.map((emp) => (
                          <tr key={emp.id}>
                            <td className="py-2.5 pr-3 font-mono text-xs">
                              {emp.employeeCode}
                            </td>
                            <td className="py-2.5 pr-3 font-medium">
                              {emp.firstName} {emp.lastName}
                              <div className="text-xs opacity-60">
                                {emp.email}
                              </div>
                            </td>
                            <td className="py-2.5 pr-3">
                              {emp.department?.name ?? "—"}
                            </td>
                            <td className="py-2.5 pr-3">
                              {emp.designation?.title ?? "—"}
                            </td>
                            <td className="py-2.5 pr-3">
                              <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                                {emp.status}
                              </span>
                            </td>
                            <td className="py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => void openProfile(emp.id)}
                                className="rounded-md border border-black/10 dark:border-white/15 px-2.5 py-1 text-xs hover:bg-black/5 dark:hover:bg-white/5"
                              >
                                View
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </PagedSection>
                </div>

                <form
                  onSubmit={handleCreateEmployee}
                  className="panel p-5 space-y-3"
                >
                  <h2 className="flex items-center gap-2 text-base font-semibold">
                    <Plus size={16} /> Add Employee
                  </h2>
                  <input
                    required
                    placeholder="Employee Code (e.g. EMP-004)"
                    value={empForm.employeeCode}
                    onChange={(e) =>
                      setEmpForm({ ...empForm, employeeCode: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      placeholder="First name"
                      value={empForm.firstName}
                      onChange={(e) =>
                        setEmpForm({ ...empForm, firstName: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <input
                      required
                      placeholder="Last name"
                      value={empForm.lastName}
                      onChange={(e) =>
                        setEmpForm({ ...empForm, lastName: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                  </div>
                  <input
                    required
                    type="email"
                    placeholder="Work email"
                    value={empForm.email}
                    onChange={(e) =>
                      setEmpForm({ ...empForm, email: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                  />
                  <select
                    value={empForm.branchId}
                    onChange={(e) =>
                      setEmpForm({ ...empForm, branchId: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-background px-3 py-2 text-sm"
                  >
                    <option value="">Select Branch</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={empForm.departmentId}
                    onChange={(e) =>
                      setEmpForm({ ...empForm, departmentId: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-background px-3 py-2 text-sm"
                  >
                    <option value="">Select Department</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={empForm.designationId}
                    onChange={(e) =>
                      setEmpForm({ ...empForm, designationId: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-background px-3 py-2 text-sm"
                  >
                    <option value="">Select Designation</option>
                    {designations
                      .filter(({ isActive }) => isActive)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.title}
                        </option>
                      ))}
                  </select>
                  <CustomFieldInputs
                    fields={customFields}
                    values={customInput}
                    onChange={setCustomInput}
                  />
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
                  >
                    Create Employee
                  </button>
                </form>

                {selectedEmployee && (
                  <div className="panel p-5 lg:col-span-3 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-lg font-semibold">
                          {selectedEmployee.firstName}{" "}
                          {selectedEmployee.lastName} (
                          {selectedEmployee.employeeCode})
                        </h3>
                        <p className="text-xs opacity-70">
                          {selectedEmployee.email} ·{" "}
                          {selectedEmployee.designation?.title ?? "No title"} ·{" "}
                          {selectedEmployee.department?.name ?? "No department"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedEmployee(null)}
                        className="rounded-md border border-black/10 dark:border-white/15 px-2.5 py-1 text-xs"
                      >
                        Close
                      </button>
                    </div>

                    <div className="flex flex-wrap items-start justify-between gap-3 text-sm">
                      <dl className="flex min-w-0 flex-wrap gap-x-6 gap-y-2">
                        {(
                          [
                            [
                              "Status",
                              selectedEmployee.status.replaceAll("_", " "),
                            ],
                            [
                              "Employment type",
                              selectedEmployee.employmentType.replaceAll(
                                "_",
                                " ",
                              ),
                            ],
                            [
                              "Joined",
                              selectedEmployee.joiningDate &&
                                day(selectedEmployee.joiningDate),
                            ],
                            ["Phone", selectedEmployee.phone],
                            ["Address", selectedEmployee.address],
                            [
                              "Emergency contact",
                              selectedEmployee.emergencyContact,
                            ],
                          ] as const
                        ).map(([label, value]) => (
                          <div key={label} className="min-w-0">
                            <dt className="text-xs opacity-60">{label}</dt>
                            <dd className="break-words">{value || "—"}</dd>
                          </div>
                        ))}
                      </dl>
                      {canUpdate && (
                        <RecordEditor
                          key={selectedEmployee.id}
                          name={`${selectedEmployee.firstName} ${selectedEmployee.lastName}`}
                          path={`hr/employees/${selectedEmployee.id}`}
                          record={selectedEmployee}
                          fields={employeeFields(
                            designations,
                            selectedEmployee.designation,
                          )}
                          onSaved={() => {
                            void openProfile(selectedEmployee.id);
                            reload();
                          }}
                        />
                      )}
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                      <PlaceField
                        label="Branch"
                        disabled={!canUpdate}
                        options={branches}
                        current={selectedEmployee.branch}
                        value={selectedEmployee.branch?.id ?? ""}
                        onValueChange={(id) =>
                          void handleMoveEmployee("branchId", id)
                        }
                      />
                      <PlaceField
                        label="Department"
                        disabled={!canUpdate}
                        options={departments}
                        current={selectedEmployee.department}
                        value={selectedEmployee.department?.id ?? ""}
                        onValueChange={(id) =>
                          void handleMoveEmployee("departmentId", id)
                        }
                      />
                    </div>

                    <RecordCustomFields
                      key={selectedEmployee.id}
                      fields={customFields}
                      values={selectedEmployee.customFields}
                      path={`hr/employees/${selectedEmployee.id}`}
                      name={`${selectedEmployee.firstName} ${selectedEmployee.lastName}`}
                      canEdit={canUpdate}
                      onSaved={(values) =>
                        setSelectedEmployee({
                          ...selectedEmployee,
                          customFields: values,
                        })
                      }
                    />

                    <div className="grid gap-4 md:grid-cols-2">
                      <div>
                        <h4 className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                          <FileText size={15} /> Employee Documents (
                          {selectedEmployee.documents.length})
                        </h4>
                        <ul className="space-y-2 text-sm">
                          {selectedEmployee.documents.length === 0 ? (
                            <li className="opacity-60">No documents added.</li>
                          ) : (
                            selectedEmployee.documents.map((doc) => (
                              <li
                                key={doc.id}
                                className="flex items-center justify-between gap-3 rounded-lg border border-black/10 dark:border-white/10 px-3 py-2"
                              >
                                <div className="min-w-0 break-words">
                                  <div className="font-medium">{doc.title}</div>
                                  <div className="text-xs opacity-60">
                                    {[
                                      doc.documentType,
                                      // The address of a stored file is of no
                                      // use here, so its name is shown.
                                      doc.file ? doc.file.name : doc.url,
                                    ]
                                      .filter(Boolean)
                                      .join(" · ")}
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-3">
                                  {doc.file && access.can("files.read") && (
                                    <DownloadButton
                                      path={`files/${doc.file.id}/download`}
                                      fileName={doc.file.name}
                                      label={`Download ${doc.title}`}
                                      onError={setError}
                                    >
                                      Download
                                    </DownloadButton>
                                  )}
                                  {access.can("hr.delete") && (
                                    <button
                                      type="button"
                                      onClick={() => setDocToDelete(doc)}
                                      className="text-red-500 hover:opacity-80"
                                      aria-label={`Delete ${doc.title}`}
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                </div>
                              </li>
                            ))
                          )}
                        </ul>
                      </div>

                      <form onSubmit={handleAddDocument} className="space-y-2">
                        <h4 className="text-sm font-medium">Add Document</h4>
                        <input
                          required
                          placeholder="Document title (e.g. Offer Letter)"
                          value={docForm.title}
                          onChange={(e) =>
                            setDocForm({ ...docForm, title: e.target.value })
                          }
                          className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                        />
                        <input
                          required
                          placeholder="Type (e.g. CONTRACT, ID_PROOF)"
                          value={docForm.documentType}
                          onChange={(e) =>
                            setDocForm({
                              ...docForm,
                              documentType: e.target.value,
                            })
                          }
                          className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                        />
                        <input
                          placeholder="Document URL (optional)"
                          value={docForm.url}
                          onChange={(e) =>
                            setDocForm({ ...docForm, url: e.target.value })
                          }
                          className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                        />
                        <input
                          type="file"
                          accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.docx,.xlsx"
                          onChange={(e) =>
                            setDocFile(e.target.files?.[0] ?? null)
                          }
                          className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-1.5 text-xs"
                        />
                        <button
                          type="submit"
                          className="rounded-lg bg-foreground px-3 py-1.5 text-xs font-medium text-background"
                        >
                          Save Document
                        </button>
                      </form>
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === "designations" && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="panel p-5 lg:col-span-2">
                  <h2 className="mb-4 text-base font-semibold">
                    Designations ({designations.length})
                  </h2>
                  <div className="space-y-2">
                    {designations.map((d) => (
                      <div
                        key={d.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-black/10 dark:border-white/10 px-4 py-3 text-sm"
                      >
                        <div>
                          <div className="font-medium">
                            {d.title}{" "}
                            <span className="ml-1 font-mono text-xs opacity-60">
                              ({d.code})
                            </span>
                            {!d.isActive && (
                              <span className="ml-2 rounded-full border border-[var(--border-strong)] px-2 py-0.5 text-xs font-normal">
                                Inactive
                              </span>
                            )}
                          </div>
                          {d.description && (
                            <div className="text-xs opacity-60">
                              {d.description}
                            </div>
                          )}
                        </div>
                        <span className="text-xs opacity-70">
                          {d._count?.employees ?? 0} employees
                        </span>
                        {canUpdate && (
                          <RecordEditor
                            name={d.title}
                            path={`hr/designations/${d.id}`}
                            record={d}
                            fields={DESIGNATION_FIELDS}
                            onSaved={reload}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
                <form
                  onSubmit={handleCreateDesignation}
                  className="panel p-5 space-y-3"
                >
                  <h2 className="text-base font-semibold">Add Designation</h2>
                  <input
                    required
                    placeholder="Title (e.g. Product Manager)"
                    value={desigForm.title}
                    onChange={(e) =>
                      setDesigForm({ ...desigForm, title: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                  />
                  <input
                    required
                    placeholder="Code (e.g. PM-01)"
                    value={desigForm.code}
                    onChange={(e) =>
                      setDesigForm({ ...desigForm, code: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                  />
                  <textarea
                    placeholder="Description"
                    value={desigForm.description}
                    onChange={(e) =>
                      setDesigForm({
                        ...desigForm,
                        description: e.target.value,
                      })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
                  >
                    Create Designation
                  </button>
                </form>
              </div>
            )}

            {tab === "attendance" && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="panel p-5 lg:col-span-2 overflow-x-auto">
                  <h2 className="mb-4 text-base font-semibold">
                    Attendance Log ({attendance.total})
                  </h2>
                  <PagedSection list={attendance} name="attendance">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-black/10 dark:border-white/10 text-xs uppercase opacity-60">
                        <tr>
                          <th className="py-2 pr-3">Date</th>
                          <th className="py-2 pr-3">Employee</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/5 dark:divide-white/5">
                        {attendance.items.map((a) => (
                          <tr key={a.id}>
                            <td className="py-2.5 pr-3 font-mono text-xs">
                              {day(a.date)}
                            </td>
                            <td className="py-2.5 pr-3">
                              {a.employee.firstName} {a.employee.lastName}
                            </td>
                            <td className="py-2.5 pr-3 font-medium">
                              {a.status}
                            </td>
                            <td className="py-2.5 opacity-70">
                              {a.notes ?? "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </PagedSection>
                </div>

                <form
                  onSubmit={handleRecordAttendance}
                  className="panel p-5 space-y-3"
                >
                  <h2 className="text-base font-semibold">Record Attendance</h2>
                  <RecordSelect<Employee>
                    required
                    path="hr/employees"
                    label="employee"
                    placeholder="Select Employee"
                    value={attForm.employeeId}
                    onChange={(employeeId) =>
                      setAttForm({ ...attForm, employeeId })
                    }
                    describe={(employee) =>
                      `${employee.firstName} ${employee.lastName} (${employee.employeeCode})`
                    }
                    refreshKey={version}
                  />
                  <input
                    required
                    type="date"
                    value={attForm.date || today()}
                    onChange={(e) =>
                      setAttForm({ ...attForm, date: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                  />
                  <select
                    value={attForm.status}
                    onChange={(e) =>
                      setAttForm({ ...attForm, status: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-background px-3 py-2 text-sm"
                  >
                    <option value="PRESENT">PRESENT</option>
                    <option value="HALF_DAY">HALF_DAY</option>
                    <option value="ABSENT">ABSENT</option>
                    <option value="ON_LEAVE">ON_LEAVE</option>
                  </select>
                  <input
                    placeholder="Notes (optional)"
                    value={attForm.notes}
                    onChange={(e) =>
                      setAttForm({ ...attForm, notes: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
                  >
                    Save Attendance
                  </button>
                </form>
              </div>
            )}

            {tab === "leaves" && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="panel p-5 lg:col-span-2 space-y-3">
                  <h2 className="text-base font-semibold">
                    Leave Requests & Approvals ({leaves.total})
                  </h2>
                  <PagedSection list={leaves} name="leave requests">
                    {leaves.items.map((lv) => (
                      <div
                        key={lv.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-black/10 dark:border-white/10 p-4 text-sm"
                      >
                        <div>
                          <div className="font-medium">
                            {lv.employee.firstName} {lv.employee.lastName} ·{" "}
                            <span className="text-xs opacity-70">
                              {lv.leaveType}
                            </span>
                          </div>
                          <div className="text-xs opacity-70">
                            {day(lv.startDate)} → {day(lv.endDate)} ·{" "}
                            {lv.reason}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                              lv.status === "APPROVED"
                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                : lv.status === "REJECTED"
                                  ? "bg-red-500/15 text-red-600 dark:text-red-400"
                                  : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                            }`}
                          >
                            {lv.status}
                          </span>
                          {lv.status === "PENDING" && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleLeaveDecision(lv.id, "approve")
                                }
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white"
                              >
                                <Check size={13} /> Approve
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleLeaveDecision(lv.id, "reject")
                                }
                                className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1 text-xs font-medium text-white"
                              >
                                <X size={13} /> Reject
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </PagedSection>
                </div>

                <form
                  onSubmit={handleCreateLeave}
                  className="panel p-5 space-y-3"
                >
                  <h2 className="text-base font-semibold">
                    Submit Leave Request
                  </h2>
                  <RecordSelect<Employee>
                    required
                    path="hr/employees"
                    label="employee"
                    placeholder="Select Employee"
                    value={leaveForm.employeeId}
                    onChange={(employeeId) =>
                      setLeaveForm({ ...leaveForm, employeeId })
                    }
                    describe={(employee) =>
                      `${employee.firstName} ${employee.lastName} (${employee.employeeCode})`
                    }
                    refreshKey={version}
                  />
                  <select
                    value={leaveForm.leaveType}
                    onChange={(e) =>
                      setLeaveForm({ ...leaveForm, leaveType: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-background px-3 py-2 text-sm"
                  >
                    <option value="ANNUAL">ANNUAL</option>
                    <option value="SICK">SICK</option>
                    <option value="CASUAL">CASUAL</option>
                    <option value="UNPAID">UNPAID</option>
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      type="date"
                      value={leaveStart}
                      onChange={(e) =>
                        setLeaveForm({
                          ...leaveForm,
                          startDate: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                    <input
                      required
                      type="date"
                      value={leaveEnd}
                      onChange={(e) =>
                        setLeaveForm({ ...leaveForm, endDate: e.target.value })
                      }
                      className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                    />
                  </div>
                  <textarea
                    required
                    placeholder="Reason for leave"
                    value={leaveForm.reason}
                    onChange={(e) =>
                      setLeaveForm({ ...leaveForm, reason: e.target.value })
                    }
                    className="w-full rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
                  >
                    Submit Leave
                  </button>
                </form>
              </div>
            )}
          </>
        )}
      </div>
      {docToDelete && (
        <ConfirmDialog
          title={`Delete ${docToDelete.title}?`}
          confirmLabel="Delete document"
          onConfirm={() => void handleDeleteDocument(docToDelete.id)}
          onCancel={() => setDocToDelete(null)}
        >
          The document{docToDelete.file ? " and its file are" : " is"} removed
          from the employee. This cannot be undone.
        </ConfirmDialog>
      )}
    </AppShell>
  );
}
