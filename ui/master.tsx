"use client";
import { useState } from "react";
import Image from "next/image";
import { SourceDropdown } from "./source-dropdown";
import {
  available,
  slots,
  columns,
  resolve,
  synthetic,
  type Mapping,
  type Config,
  type Template,
  type Slot,
} from "@/lib/model";
import {
  useCatalog,
  useData,
  useAction,
  Modal,
  request,
  Feedback,
  Pages,
  Loading,
  time,
  Icon,
} from "./shared";

export default function Master() {
  const { config, templates, error } = useCatalog();
  const sync = useAction(
    () => request("templates/sync", {}),
    ["config", "templates"],
  );
  const [edit, set] = useState<Template>();
  const [q, search] = useState("");
  const [filters, filter] = useState<Record<string, string>>({});
  const [page, jump] = useState(1);
  if (error) return <Feedback error={error} />;
  if (!config || !templates) return <Loading />;
  const list = templates.filter(
    (t) =>
      [t.label, t.name, t.meta, t.provider]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase()) &&
      Object.entries(filters).every(
        ([k, v]) => !v || t[k as keyof Template] === v,
      ),
  );
  const current = Math.min(page, Math.ceil(list.length / 50) || 1);
  return (
    <>
      <header className="spread gap-5">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-brand mb-2">Messaging workspace</p>
          <h1 className="text-3xl">Master Templates</h1>
          <p className="note mt-2">Manage your approved messages and the details that bring them to life.</p>
        </div>
        <div className="bar"><span className="note">Last synced · {time(config.synced_at)}</span><button
          disabled={sync.isPending}
          className="primary shadow-sm"
          onClick={() => sync.mutate()}
        >
          <Icon name="sync" />
          {sync.isPending ? "Syncing…" : "Sync templates"}
        </button></div>
      </header>
      <Feedback
        error={
          sync.error ||
          (!sync.isSuccess && config.sync_error
            ? Error(config.sync_error)
            : null)
        }
        success={
          sync.isSuccess
            ? "Templates synchronized"
            : ""
        }
      />
      <section className="space-y-4">
        <div className="spread gap-3">
          <div><h2 className="text-lg">Template library <span className="ml-1 text-xs font-semibold text-brand bg-teal-50 px-2 py-1 rounded-full">{list.length}</span></h2><p className="note mt-1">Select a template to configure and preview it.</p></div>
        </div>
        <div className="panel p-4 bar gap-3">
          <input
            className="flex-1"
            aria-label="Search templates"
            placeholder="Search by name or ID"
            value={q}
            onChange={(e) => {
              search(e.target.value);
              jump(1);
            }}
          />
          {(["language", "category", "approval"] as const).map(
            (key) => (
              <SourceDropdown
                label={key} hideLabel
                value={filters[key] || ""}
                key={key}
                onChange={(value) => {
                  filter({ ...filters, [key]: value });
                  jump(1);
                }}
                options={[{value: "", label: `All ${key}`}, ...Array.from(new Set(templates.map((t) => t[key]))).map((v) => ({ value: v, label: v }))]}
              />
            ),
          )}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-4">
          {list.slice((current - 1) * 50, current * 50).map((t) => {
            const issue = available(t, config);
            const body = t.components.find((component) => component.type.toLowerCase() === "body")?.text;
            const number = config.senders.find((s) => s.id === t.sender)?.phone;
            return <article key={t.id} className="panel rounded-2xl p-5 flex flex-col gap-4 hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between gap-3">
                <div className="flex gap-3 min-w-0"><span className="size-10 grid place-items-center rounded-xl bg-teal-50 text-brand shrink-0"><Icon name="file" size={19} /></span><div className="min-w-0"><h3 className="font-semibold text-base break-words">{t.label || t.name}</h3><p className="note mt-0.5 break-all">{t.label ? t.name : `ID · ${t.provider}`}</p></div></div>
                <span className={`text-[11px] font-semibold rounded-full px-2.5 py-1 whitespace-nowrap ${t.approval === "APPROVED" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>{t.approval}</span>
              </div>
              <div className="flex flex-wrap gap-2 text-xs font-medium text-slate-600"><span className="bg-slate-100 rounded-md px-2 py-1">{t.language}</span><span className="bg-slate-100 rounded-md px-2 py-1">{t.category}</span></div>
              <div className="bg-[#f5f9f7] rounded-xl p-4 min-h-24 flex-1"><p className="text-[11px] uppercase tracking-wider font-semibold text-muted mb-2">Message</p><p className="text-[13px] leading-relaxed text-slate-600 whitespace-pre-wrap break-words line-clamp-3">{body || "No message text available."}</p></div>
              <div className="text-xs text-muted space-y-1 break-all"><p>Sender · {number ? `+${number}` : "Unavailable"}</p><p>Fast2SMS ID · {t.provider} &nbsp; / &nbsp; Meta ID · {t.meta}</p><p>Last synced · {time(t.synced_at)}</p></div>
              <div className="border-t border-line pt-4 space-y-3"><p className={`text-xs leading-relaxed font-medium ${issue ? "text-amber-800" : "text-brand"}`}>{issue || "Ready to send"}</p><div className="flex items-center justify-between gap-3"><Toggle t={t} config={config} /><button className="btn shrink-0" onClick={() => set(t)}>Edit / preview <span aria-hidden="true">↗</span></button></div></div>
            </article>;
          })}
        </div>
        {!list.length && (
          <div className="panel p-12 text-center text-muted">
            {templates.length
              ? "No matching templates"
              : "Connect a number and approved templates in Fast2SMS, then sync."}
          </div>
        )}
        <div className="spread py-2">
          <p className="note">
            Missing a template? Check its connection and approval in Fast2SMS.
          </p>
          <Pages total={list.length} page={current} set={jump} />
        </div>
      </section>
      <Defaults key={[config.default_image, config.gpay_no1, config.gpay_no2].join("|")} config={config} />
      {edit && (
        <Editor template={edit} config={config} close={() => set(undefined)} />
      )}
    </>
  );
}
function Defaults({ config }: { config: Config }) {
  const [image, setImage] = useState(config.default_image || "");
  const [no1, setNo1] = useState(config.gpay_no1 || "");
  const [no2, setNo2] = useState(config.gpay_no2 || "");
  const upload = useAction(async (file: File) => setImage(await request<string>("media", file)));
  const saveDefaults = useAction(() => request("config", { defaults: true, default_image: image, gpay_no1: no1, gpay_no2: no2 }, "PATCH"), ["config", "templates"]);
  return <section className="panel rounded-2xl p-5 sm:p-6 space-y-5">
    <div className="flex items-start gap-4"><span className="size-11 grid place-items-center rounded-xl bg-teal-50 text-brand shrink-0"><Icon name="master" size={21} /></span><div><h2 className="text-lg">Message defaults</h2><p className="note mt-1">Keep frequently used details ready for your templates.</p></div></div>
    <div className="grid lg:grid-cols-2 gap-4">
      <div className="rounded-xl border border-line bg-[#f9fbfa] p-4 space-y-3">
        <div><h3 className="font-semibold">Default image</h3><p className="note mt-1">A reusable image for template headers.</p></div>
        {image && <div className="rounded-lg bg-white border border-line p-2 inline-block"><ImagePreview value={image} /></div>}
        <label className="field">{image ? "Replace image" : "Choose an image"}
          <input className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-teal-100 file:text-teal-800 file:px-3 file:py-2 file:font-semibold file:cursor-pointer" type="file" accept="image/jpeg,image/png" disabled={upload.isPending} onChange={(e) => { const file = e.target.files?.[0]; if (file) upload.mutate(file); }} />
        </label>
        <div className="spread"><p className="note">{upload.isPending ? "Uploading…" : image ? "Image selected" : "No image selected"} · JPEG or PNG, up to 4 MB</p>{image && <button className="link" onClick={() => setImage("")}>Remove</button>}</div>
      </div>
      <div className="rounded-xl border border-line bg-[#f9fbfa] p-4 space-y-4">
        <div><h3 className="font-semibold">GPay numbers</h3><p className="note mt-1">Choose these as sources for message variables.</p></div>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="field">GPay No 1<input type="tel" value={no1} onChange={(e) => setNo1(e.target.value)} placeholder="10-digit mobile number" /></label>
          <label className="field">GPay No 2<input type="tel" value={no2} onChange={(e) => setNo2(e.target.value)} placeholder="10-digit mobile number" /></label>
        </div>
        <p className="note">Changes to these numbers automatically update templates that use them.</p>
      </div>
    </div>
    <Feedback error={upload.error || saveDefaults.error} success={saveDefaults.isSuccess ? "Defaults saved" : ""} />
    <div className="flex justify-end"><button className="primary" disabled={upload.isPending || saveDefaults.isPending} onClick={() => saveDefaults.mutate()}>Save defaults</button></div>
  </section>;
}
function save(t: Template) {
  return request(
    "templates/" + t.id,
    { label: t.label, hash: t.hash, mappings: t.mappings, active: t.active },
    "PATCH",
  );
}
function Toggle({ t, config }: { t: Template; config: Config }) {
  const toggle = useAction(
    () => save({ ...t, active: !t.active }),
    ["templates"],
  );
  return (
    <>
      <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-medium text-muted">
      <input
        type="checkbox"
        role="switch"
        className="peer sr-only"
        aria-label={"Enable " + t.name}
        checked={t.active}
        disabled={
          toggle.isPending ||
          (!t.active && !!available({ ...t, active: true }, config))
        }
        onChange={() => toggle.mutate()}
      />
      <span aria-hidden="true" className="relative w-8 h-[18px] rounded-full bg-slate-300 transition-colors peer-checked:bg-brand peer-disabled:opacity-50 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-teal-500 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:size-3.5 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:after:translate-x-3.5" />
      {t.active ? "Active" : "Inactive"}
      </label>
      <Feedback error={toggle.error} />
    </>
  );
}
function Editor({
  template,
  config,
  close,
}: {
  template: Template;
  config: Config;
  close: () => void;
}) {
  const [t, set] = useState(template);
  const [maps, update] = useState(() => {
    const result = { ...template.mappings };
    if (!result["header.image"] && config.default_image && template.components.some((c) => c.type.toLowerCase() === "header" && c.format?.toLowerCase() === "image")) result["header.image"] = { source: "upload", value: config.default_image };
    return result;
  });
  const submit = useAction(
    () => save({ ...t, mappings: unsupported ? null : maps }),
    ["templates"],
    close,
  );
  const upload = useAction(async ({ file, id }: { file: File; id: string }) => {
    const value = await request<string>("media", file);
    update((prev) => ({ ...prev, [id]: { source: "upload", value } }));
  });
  let fields: Slot[] = [];
  let unsupported = "";
  let message = "";
  let problem = "";
  try {
    fields = slots(t);
  } catch (e) {
    unsupported = (e as Error).message;
  }
  try {
    message = resolve(
      { ...t, mappings: maps },
      {
        ...synthetic,
        media_url:
          "private:00000000-0000-0000-0000-000000000000." +
          (fields.some((f) => f.type === "document") ? "pdf" : "jpg"),
      },
      config.hosts,
    ).rendered;
  } catch (e) {
    problem = (e as Error).message;
  }
  const busy = submit.isPending || upload.isPending;
  return (
    <Modal title={t.name + " · " + t.language} close={close} busy={busy}>
      <div className="bg-slate-50 p-4 rounded-lg space-y-3">
        {maps["header.image"]?.value && <ImagePreview value={maps["header.image"].value!} />}
        {t.components.map((c, i) => (
          <div key={i}>
            <p className="note font-bold">
              {c.type} {c.format}
            </p>
            <p className="whitespace-pre-wrap break-words">
              {c.text ||
                c.buttons
                  ?.map((b) =>
                    [b.type, b.text, b.url || b.phone_number].join(" "),
                  )
                  .join("\n")}
            </p>
          </div>
        ))}
      </div>
      <label className="field">
        Local display name
        <input
          maxLength={100}
          value={t.label || ""}
          placeholder={t.name}
          onChange={(e) => set({ ...t, label: e.target.value })}
        />
      </label>
      {unsupported ? (
        <p className="alert">{unsupported}</p>
      ) : (
        fields.map(({ id, type }) => {
          const m = maps[id];
          const media = ["document", "image"].includes(type);
          function change(next: Mapping) {
            update({ ...maps, [id]: next });
          }
          return (
            <div className="space-y-2" key={id}>
              <div className="field">
                <SourceDropdown
                  label={`${id} · ${type}`}
                  disabled={busy}
                  value={m?.source || ""}
                  onChange={(value) => {
                    const source = value as Mapping["source"];
                    change(source === "gpay_no1" || source === "gpay_no2"
                      ? { source, value: config[source] || "" }
                      : { source });
                  }}
                  options={[
                    ...Object.entries(columns).filter(([k]) => media ? k === "media_url" : !["media_url", "opt_in"].includes(k)).map(([value, label]) => ({ value, label })),
                    { value: "constant", label: "Constant" },
                    ...(type === "text" ? (["gpay_no1", "gpay_no2"] as const).map((key, index) => ({ value: key, label: `GPay No ${index + 1}${!config[key] && m?.source !== key ? " (set in Message defaults)" : ""}`, disabled: !config[key] && m?.source !== key })) : []),
                    ...(media ? [{ value: "upload", label: "Private upload" }] : []),
                  ]}
                />
              </div>
              {m?.source === "constant" && (
                <div className="space-y-2">
                <input
                  aria-label={"Constant for " + id}
                  className="w-full"
                  value={m.value || ""}
                  placeholder={
                    media
                      ? "HTTPS URL · " + config.hosts.join(", ")
                      : "Fixed value"
                  }
                  onChange={(e) => change({ ...m, value: e.target.value })}
                />
                </div>
              )}
              {m?.source === "upload" && (
                <>
                  {type === "image" && config.default_image && <button type="button" className="btn" onClick={() => change({ source: "upload", value: config.default_image! })}>Use default image</button>}
                  <input
                    type="file"
                    aria-label={"Upload " + type}
                    disabled={busy}
                    accept={type === "document" ? ".pdf" : ".jpg,.jpeg,.png"}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) upload.mutate({ id, file });
                    }}
                  />
                  <p className="note">
                    {upload.isPending
                      ? "Uploading…"
                      : m.value
                        ? m.value === config.default_image ? "Default image attached" : "Private file attached · replace within six days"
                        : "4 MB maximum"}
                  </p>
                </>
              )}
              {["amount", "due_date"].includes(m?.source) && (
                <SourceDropdown
                  label={"Format " + id} hideLabel
                  value={m.format || "plain"}
                  onChange={(value) =>
                    change({
                      ...m,
                      format: value as Mapping["format"],
                    })
                  }
                  options={[{value: "plain", label: m.source === "amount" ? "1250.00" : "YYYY-MM-DD"}, m.source === "amount" ? {value: "inr", label: "₹1,250.00"} : {value: "indian", label: "DD-MM-YYYY"}]}
                />
              )}
            </div>
          );
        })
      )}
      {!unsupported && (
        <div className="rounded-lg bg-teal-50 p-4 break-words whitespace-pre-wrap">
          <h2 className="mb-2">Sample preview</h2>
          {message || problem}
        </div>
      )}
      <label className="bar">
        <input
          type="checkbox"
          checked={t.active}
          disabled={!!unsupported}
          onChange={(e) => set({ ...t, active: e.target.checked })}
        />
        Active
      </label>
      <Feedback error={submit.error || upload.error} />
      <button
        disabled={
          busy || (!!problem && !unsupported) || (!!unsupported && t.active)
        }
        className="primary"
        onClick={() => submit.mutate()}
      >
        {submit.isPending ? "Saving…" : "Save template"}
      </button>
    </Modal>
  );
}
function ImagePreview({ value }: { value: string }) {
  const preview = useData<string>("media-preview?image=" + encodeURIComponent(value));
  if (!value.startsWith("private:")) return <p className="note">Image preview is available for private uploads.</p>;
  if (preview.error) return <p className="note">Image preview unavailable.</p>;
  return preview.data ? <Image src={preview.data} alt="Template header preview" width={600} height={400} unoptimized className="max-h-56 w-auto max-w-full rounded-lg object-contain" /> : <p className="note">Loading image preview…</p>;
}
