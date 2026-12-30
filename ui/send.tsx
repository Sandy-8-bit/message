"use client";
import { useState, useMemo, useRef, useEffect } from "react";
import { SourceDropdown } from "./source-dropdown";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Workbook } from "exceljs";
import { openBook, parseSheet, review } from "@/lib/excel";
import {
  check,
  available,
  resolve,
  type Row,
  type Template,
  type Config,
  type Field,
} from "@/lib/model";
import {
  request,
  useCatalog,
  useAction,
  useData,
  Icon,
  Modal,
  Pages,
  Feedback,
  Loading,
} from "./shared";

export default function Send() {
  const { config, templates, error } = useCatalog();
  if (!config || !templates)
    return error ? <Feedback error={error} /> : <Loading />;
  return (
    <>
      {error && <Feedback error={error} />}
      <Composer config={config} templates={templates} />
    </>
  );
}
function Composer({
  config,
  templates,
}: {
  config: Config;
  templates: Template[];
}) {
  const [template, setTemplate] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [book, setBook] = useState<Workbook>();
  const [file, setFile] = useState("");
  const [sheet, pick] = useState("");
  const [version, reset] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const parse = useAction(async (index: string) => {
    pick(index);
    return parseSheet(book!.worksheets[+index], book!);
  });
  const [data, setData] = useState<ReturnType<typeof parseSheet>>();
  const load = useAction(async (file: File) => {
    setData(undefined);
    setBook(undefined);
    pick("");
    setFile("");
    parse.reset();
    reset((v) => v + 1);
    const wb = await openBook(file);
    setBook(wb);
    setFile(file.name);
    if (wb.worksheets.length === 1) {
      pick("0");
      setData(parseSheet(wb.worksheets[0], wb));
    }
  });
  const current = templates.find(
    (t) => t.id === template && !available(t, config),
  );
  const blocked = useMemo(
    () => new Set(config.suppressed),
    [config.suppressed],
  );
  const rows = useMemo(
    () => review(data?.rows || [], current, config.hosts, blocked),
    [data, current, config.hosts, blocked],
  );
  const ready = templates.filter((t) => !available(t, config));
  return (
    <>
      <div className="spread gap-4">
        <h1>Send Messages</h1>
        <div className="bar ml-auto">
          <SourceDropdown
            className="w-64 max-w-full" label="WhatsApp template" hideLabel
            value={current?.id || ""}
            onChange={setTemplate}
            options={[{value: "", label: ready.length ? "Choose an approved template" : "No active templates"}, ...templates.filter((t) => t.active).map((t) => ({value: t.id, label: `${t.label || t.name} · ${t.language}${available(t, config) ? " — " + available(t, config) : ""}`, disabled: !!available(t, config)}))]}
          />
          <button className="btn" disabled={!current} onClick={() => setShowPreview(true)}><Icon name="bubble" size={16} />Message preview</button>
          <input
            type="file"
            aria-label="Excel file"
            ref={input}
            className="hidden"
            accept=".xlsx"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) load.mutate(f);
              e.target.value = "";
            }}
          />
          <button className="btn" disabled={load.isPending} onClick={() => input.current?.click()}>
            <Icon name="upload" size={16} />
            {load.isPending ? "Reading…" : file ? "Replace Excel" : "Upload Excel"}
          </button>
          {book && book.worksheets.length > 1 && (
              <SourceDropdown label="Worksheet" hideLabel placeholder="Choose sheet"
                value={sheet}
                onChange={(value) => {
                  setData(undefined);
                  reset((v) => v + 1);
                  parse.mutate(value, {
                    onSuccess: (v) =>
                      setData(v as ReturnType<typeof parseSheet>),
                  });
                }}
                options={book.worksheets.map((w, i) => ({ value: String(i), label: w.name }))}
              />
          )}
        </div>
      </div>
      {!ready.length && <p className="note">Sync and enable an approved template in <Link className="link" href="/master">Settings</Link>.</p>}
      <Feedback error={load.error || parse.error || (config.sync_error ? Error(config.sync_error) : null)} />
      <Recipients
        key={version}
        rows={rows}
        rawRows={data?.rows || []}
        editRow={(row, field, value) => setData((previous) => previous && ({
          ...previous,
          rows: previous.rows.map((item) => item.row === row ? { ...item, [field]: value } : item),
        }))}
        fields={data?.fields || []}
        template={current}
        config={config}
      />
      {showPreview && current && (
        <Modal title="Message preview" close={() => setShowPreview(false)}>
          <p className="note">{current.label || current.name} · {current.language}</p>
          <div className="bg-[#eef5f1] p-5 rounded-lg">
            <div className="whitespace-pre-wrap break-words bg-white rounded-xl rounded-tl-none shadow-sm p-4 leading-relaxed space-y-3">
              {current.components.map((component, index) => {
                const isImage = component.type.toLowerCase() === "header" && component.format?.toLowerCase() === "image";
                if (isImage) {
                  const mapping = current.mappings?.["header.image"];
                  return mapping?.value ? <MessageImage key={index} value={mapping.value} /> : <p className="note" key={index}>Image will be provided for each recipient.</p>;
                }
                if (component.buttons) return <div className="space-y-2" key={index}>{component.buttons.map((button, i) => <div className="border-t border-line pt-2 text-brand font-medium" key={i}>{button.text}</div>)}</div>;
                if (component.text) return <p key={index}>{component.text}</p>;
                if (component.format?.toLowerCase() === "document") return <p className="note" key={index}>Document attachment</p>;
                return null;
              })}
            </div>
          </div>
          <p className="note">Placeholders are filled with recipient values when messages are sent.</p>
        </Modal>
      )}
    </>
  );
}
function MessageImage({ value }: { value: string }) {
  return value.startsWith("private:") ? <PrivateMessageImage value={value} /> : <PreviewImage src={value} />;
}
function PrivateMessageImage({ value }: { value: string }) {
  const preview = useData<string>("media-preview?image=" + encodeURIComponent(value));
  if (preview.error) return <p className="note mb-3">Image preview unavailable.</p>;
  if (!preview.data) return <p className="note mb-3">Loading image…</p>;
  return <PreviewImage src={preview.data} />;
}
function PreviewImage({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? <p className="note mb-3">Image preview unavailable.</p> : <Image src={src} alt="Message header" width={600} height={400} unoptimized className="mb-3 max-h-64 w-full rounded-lg object-contain" onError={() => setFailed(true)} />;
}
function MobileInput({ row, value, save }: { row: number; value: string; save: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  return <input type="tel" aria-label={`Mobile for row ${row}`} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => { if (draft !== value) save(draft); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />;
}
function Recipients({
  rows,
  rawRows,
  editRow,
  fields,
  template,
  config,
}: {
  rows: Row[];
  rawRows: Row[];
  editRow: (row: number, field: "name" | "amount" | "phone", value: string) => void;
  fields: Field[];
  template?: Template;
  config: Config;
}) {
  const [excluded, setExcluded] = useState(new Set<number>());
  const [term, search] = useState("");
  const [filter, setFilter] = useState("");
  const [area, setArea] = useState("");
  const [sort, order] = useState("row");
  const [page, jump] = useState(1);
  const [size, resize] = useState(5000);
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  const [confirm, ask] = useState(false);
  const [progress, stage] = useState("");
  const router = useRouter();
  const [submission, identify] = useState("");
  const confirmed = useRef(false);
  useEffect(() => {
    function warn(e: BeforeUnloadEvent) {
      if (rows.length && !confirmed.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [rows]);
  const eligible = useMemo(() => rows.filter((r) => !r.issue), [rows]);
  const chosen = useMemo(
    () => eligible.filter((r) => !excluded.has(r.row) && (!area || r.area?.trim().toLocaleLowerCase() === area)),
    [eligible, excluded, area],
  );
  const areas = useMemo(() => {
    const values = new Map<string, string>();
    for (const row of rows) if (row.area?.trim()) values.set(row.area.trim().toLocaleLowerCase(), row.area.trim());
    return [...values].sort((a, b) => a[1].localeCompare(b[1]));
  }, [rows]);
  const duplicates = rows.filter((r) => r.issue === "Duplicate").length;
  const active = chosen[0];
  const filtered = useMemo(() => {
    const list = rows.filter((r) => {
      if (area && r.area?.trim().toLocaleLowerCase() !== area) return false;
      if (
        ![r.name, r.phone, r.customer_id]
          .join(" ")
          .toLowerCase()
          .includes(term.toLowerCase())
      )
        return false;
      if (
        (filter === "valid" && r.issue) ||
        (filter === "invalid" && !r.issue) ||
        (filter === "duplicates" && r.issue !== "Duplicate") ||
        (filter === "selected" && (r.issue || excluded.has(r.row))) ||
        (filter === "unselected" && !r.issue && !excluded.has(r.row))
      )
        return false;
      if (
        ((min || max) && !r.amount) ||
        (min && !(Number(r.amount) >= Number(min))) ||
        (max && !(Number(r.amount) <= Number(max)))
      )
        return false;
      return true;
    });
    const key = sort.replace("-", "") as Field;
    return list.sort(
      (a, b) =>
        (sort.startsWith("-") ? -1 : 1) *
        (sort === "row"
          ? a.row - b.row
          : String(a[key] || "").localeCompare(String(b[key] || ""), "en-IN", {
              numeric: true,
            })),
    );
  }, [term, rows, filter, sort, excluded, min, max, area]);
  const current = Math.min(
    page,
    Math.max(1, Math.ceil(filtered.length / size)),
  );
  const visible = filtered.slice((current - 1) * size, current * size);
  const rawByRow = useMemo(() => new Map(rawRows.map((row) => [row.row, row])), [rawRows]);
  function select(list: Row[], yes: boolean) {
    const next = new Set(excluded);
    list.forEach((r) => {
      if (!r.issue) {
        if (yes) next.delete(r.row);
        else next.add(r.row);
      }
    });
    setExcluded(next);
  }
  const submit = useAction(async () => {
    check(template && chosen.length, "Select recipients and template");
    const id = submission;
    check(id, "Reopen the confirmation dialog");
    const total = chosen.length;
    const required = new Set<string>(
      Object.values(template.mappings || {}).map((m) => m.source),
    );
    const recipients = chosen.map((row) => {
      return Object.fromEntries(
        Object.entries(row).filter(
          ([key]) =>
            ["row", "phone", "name", "opt_in"].includes(key) ||
            required.has(key),
        ),
      );
    });
    if (progress.startsWith("Confirming")) {
      await request("campaigns/" + id + "/confirm", { confirmed: true, total });
      confirmed.current = true;
      ask(false);
      router.replace("/history/" + id);
      return;
    }
    stage("Creating draft…");
    await request("campaigns", {
      id,
      total,
      template: template.id,
      hash: template.hash,
      mappings: template.mappings,
    });
    const path = "campaigns/" + id;
    for (let i = 0; i < total; i += 100) {
      stage("Validating " + i + " of " + total + "…");
      await request(path + "/recipients", {
        chunk: i / 100,
        rows: recipients.slice(i, i + 100),
      });
    }
    stage("Confirming…");
    await request(path + "/confirm", { confirmed: true, total });
    confirmed.current = true;
    ask(false);
    router.replace("/history/" + id);
  });
  const reset = () => jump(1);
  const rendered =
    active && template ? resolve(template, active, config.hosts).rendered : "";
  const all =
    visible.some((r) => !r.issue) &&
    visible.every((r) => r.issue || !excluded.has(r.row));
  return (
    <div className="space-y-5">
      <section className="panel overflow-hidden">
        <div className="p-5 space-y-4">
          <div className="spread">
            <div className="bar">
              <h2 className="bar"><Icon name="people" />Recipients</h2>
              {!!rows.length && <div className="bar text-[13px] tabular-nums">
                <b>{rows.length} total</b>
                <button type="button" className="text-amber-800 underline" aria-pressed={filter === "duplicates"} onClick={() => { setFilter(filter === "duplicates" ? "" : "duplicates"); search(""); setMin(""); setMax(""); jump(1); }}>{duplicates} duplicates</button>
              </div>}
            </div>
            <div className="bar">
              <span className="text-brand font-semibold">{chosen.length.toLocaleString()} selected</span>
              <button className="primary" disabled={!rendered || submit.isPending || submit.isSuccess} onClick={() => {
                identify(crypto.randomUUID());
                stage("");
                submit.reset();
                ask(true);
              }}><Icon name="send" size={17} />Review &amp; send</button>
            </div>
          </div>
          {!!rows.length && (
            <>
              <div className="bar">
                <input
                  className="flex-1"
                  aria-label="Search recipients"
                  placeholder="Search name, mobile or ID"
                  value={term}
                  onChange={(e) => {
                    search(e.target.value);
                    reset();
                  }}
                />
                <SourceDropdown
                  label="Filter" hideLabel
                  value={filter}
                  onChange={(value) => {
                    setFilter(value);
                    reset();
                  }}
                  options={[{value: "", label: "All rows"}, ...["valid", "invalid", "duplicates", "selected", "unselected"].map((k) => ({ value: k, label: k }))]}
                />
                {fields.includes("area") && <SourceDropdown label="Area" hideLabel value={area} onChange={(value) => { setArea(value); reset(); }} options={[{ value: "", label: "All areas" }, ...areas.map(([value, label]) => ({ value, label }))]} />}
                <SourceDropdown
                  label="Sort" hideLabel
                  value={sort}
                  onChange={(value) => {
                    order(value);
                    reset();
                  }}
                  options={[{value: "row", label: "Excel order"}, ...["name", "phone", "amount", "due_date"].flatMap((k) => ["", "-"].map((prefix) => ({value: prefix + k, label: `${k.replace("_", " ")} ${prefix ? "↓" : "↑"}`})))]}
                />
                {fields.includes("amount") && (
                  <>
                    {[min, max].map((value, i) => (
                      <input
                        key={i}
                        className="w-28"
                        aria-label={i ? "Maximum amount" : "Minimum amount"}
                        type="number"
                        placeholder={i ? "Max ₹" : "Min ₹"}
                        value={value}
                        onChange={(e) => {
                          (i ? setMax : setMin)(e.target.value);
                          reset();
                        }}
                      />
                    ))}
                  </>
                )}
                <button
                  className="link ml-auto"
                  onClick={() => select(eligible, false)}
                >
                  Clear selection
                </button>
              </div>
            </>
          )}
        </div>
        <div className="overflow-auto border-y border-line max-h-[70vh]">
          <table>
            <thead className="sticky top-0">
              <tr>
                <th>
                  <input
                    type="checkbox"
                    checked={all}
                    disabled={!visible.some((r) => !r.issue)}
                    aria-label="Select eligible on current page"
                    onChange={(e) => select(visible, e.target.checked)}
                  />
                </th>
                {[
                  "Row",
                  "Name",
                  "Mobile",
                  "Amount",
                  "Due date",
                  ...(fields.includes("area") ? ["Area"] : []),
                  ...(fields.includes("customer_id") ? ["STB No / User ID"] : []),
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.row}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={"Select row " + r.row}
                      checked={!r.issue && !excluded.has(r.row)}
                      disabled={!!r.issue}
                      onChange={(e) => select([r], e.target.checked)}
                    />
                  </td>
                  <td>{r.row}</td>
                  <td><input aria-label={`Name for row ${r.row}`} value={rawByRow.get(r.row)?.name || ""} onChange={(e) => editRow(r.row, "name", e.target.value)} /></td>
                  <td><MobileInput key={`${r.row}:${rawByRow.get(r.row)?.phone || ""}`} row={r.row} value={rawByRow.get(r.row)?.phone || ""} save={(value) => editRow(r.row, "phone", value)} /></td>
                  <td><input aria-label={`Amount for row ${r.row}`} value={rawByRow.get(r.row)?.amount || ""} onChange={(e) => editRow(r.row, "amount", e.target.value)} /></td>
                  <td>{r.due_date}</td>
                  {fields.includes("area") && <td>{r.area}</td>}
                  {fields.includes("customer_id") && <td>{r.customer_id}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!visible.length && (
          <div className="py-16 text-center">
            <div className="size-12 grid place-items-center mx-auto bg-slate-100 rounded-full text-muted mb-3">
              <Icon name="people" size={23} />
            </div>
            <b>{rows.length ? "No matches" : "No recipients yet"}</b>
            <p className="note mt-1">
              {rows.length
                ? "Adjust your filters."
                : "Import a workbook to review recipients."}
            </p>
          </div>
        )}
        {!!rows.length && (
          <div className="items-end flex p-4">
            {/* <span className="note">Page checkbox selects this page only</span> */}
            <div className="bar">
              <span className="note">Rows per page</span>
              <SourceDropdown label="Page size" hideLabel opensUp value={String(size)} onChange={(value) => { resize(+value); reset(); }} options={[50, 100, 500, 1000, 5000].map((value) => ({ value: String(value), label: value.toLocaleString() }))} />
              <Pages page={current} total={filtered.length} set={jump} size={size} />
            </div>
          </div>
        )}
      </section>
      {confirm && template && (
        <Modal
          title="Confirm WhatsApp send"
          className="max-w-sm"
          busy={submit.isPending}
          close={() => ask(false)}
        >
          <p className="text-base leading-relaxed">
            Send <strong>{template.label || template.name}</strong> to <strong>{chosen.length.toLocaleString()} {chosen.length === 1 ? "person" : "people"}</strong>?
          </p>
          {area && <p className="note">Area: {areas.find(([value]) => value === area)?.[1]}</p>}
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!submit.isPending && !submit.isSuccess) {
                e.currentTarget.querySelector("button")!.disabled = true;
                submit.mutate();
              }
            }}
          >
            <Feedback error={submit.error} />
            {submit.isError && (
              <p className="note">
                Check{" "}
                <Link className="link" href={"/history/" + submission}>
                  campaign history
                </Link>{" "}
                if confirmation was interrupted. Retry here with the same
                submission ID.
              </p>
            )}
            <button className="primary w-full" disabled={submit.isPending}>
              {submit.isPending
                ? progress
                : "Confirm"}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
