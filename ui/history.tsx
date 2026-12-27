"use client";
import { useState } from "react";
import Link from "next/link";
import { SourceDropdown } from "./source-dropdown";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import type { Database } from "@/lib/database.types";
import {
  poll,
  Icon,
  Pages,
  time,
  useData,
  useAction,
  request,
  useSearch,
  Modal,
  Feedback,
  Loading,
  consent,
} from "./shared";

type Campaign = Database["public"]["Views"]["summary"]["Row"];
type Tables = Database["public"]["Tables"];
type Message = Tables["messages"]["Row"];
type Attempt = Tables["attempts"]["Row"] & {
  events: Tables["events"]["Row"][];
};
type List<T> = { rows: T[]; total: number };
const statuses = [
  "queued",
  "processing",
  "accepted",
  "sent",
  "delivered",
  "read",
  "failed",
  "unknown",
  "skipped",
];
const states = [
  "queued",
  "processing",
  "paused",
  "completed",
  "completed_with_errors",
];
function running(state?: string | null) {
  return state === "processing" || state === "queued";
}
function title(v: string | null) {
  return v === "completed_with_errors" ? "Needs attention" : v?.replaceAll("_", " ");
}
function badge(v: string | null) {
  return (
    <span
      className={
        [
          "unknown",
          "failed",
          "paused",
          "completed_with_errors",
          "skipped",
        ].includes(v || "")
          ? "pill bg-amber-50 text-amber-900"
          : "pill"
      }
    >
      {title(v)}
    </span>
  );
}
function count(c: Campaign, key: string) {
  return Number((c.counts as Record<string, number>)?.[key] || 0);
}
function Progress({ c }: { c: Campaign }) {
  const done = (c.total || 0) - count(c, "queued") - count(c, "processing");
  return (
    <div className="min-w-28">
      <div className="spread text-xs mb-1">
        <b>
          {done} / {c.total}
        </b>
        <span>{Math.floor((done * 100) / c.total!)}%</span>
      </div>
      <div className="h-1.5 rounded-full bg-slate-200">
        <div
          style={{ width: (done * 100) / c.total! + "%" }}
          className="rounded-full h-full bg-brand"
        />
      </div>
    </div>
  );
}
function useFilters() {
  const [values, update] = useState<Record<string, string>>({});
  const [page, jump] = useState(1);
  const term = useSearch(values.q || "");
  function setValue(k: string, value: string) {
    update((previous) => ({ ...previous, [k]: value }));
    jump(1);
  }
  function change(k: string) {
    return (e: React.ChangeEvent<HTMLSelectElement | HTMLInputElement>) => {
      setValue(k, e.target.value);
    };
  }
  return {
    change,
    setValue,
    values,
    page,
    jump,
    options: new URLSearchParams({ ...values, q: term, page: String(page) }),
  };
}
export default function History() {
  const { change, setValue, values, page, jump, options } = useFilters();
  const list = useData<List<Campaign>>("campaigns?" + options);
  const active = list.data?.rows.some((c) => running(c.state));
  return (
    <>
      <header><h1>History</h1><p className="note mt-1">Review your campaigns and message delivery.</p></header>
      <section className="panel">
        <div className="bar p-4">
          <input
            type="search"
            className="flex-1"
            onChange={change("q")}
            placeholder="Search template"
            aria-label="Search template"
          />
          <SourceDropdown label="Campaign state" hideLabel value={values.state || ""} onChange={(value) => setValue("state", value)} options={[{value: "", label: "All states"}, ...states.map((s) => ({value: s, label: title(s) || s}))]} />
          <label>
            From <input type="date" onChange={change("from")} />
          </label>
          <label>
            To <input type="date" onChange={change("to")} />
          </label>
          <button
            className="btn"
            disabled={list.isFetching}
            onClick={() => list.refetch()}
          >
            <Icon name="sync" />
            Refresh
          </button>
        </div>
        <Feedback error={list.error} />
        {list.isLoading && <Loading />}
        {list.data && (
          <CampaignTable
            data={list.data}
            page={page}
            set={jump}
            active={!!active}
          />
        )}
      </section>
    </>
  );
}
function CampaignTable({
  data,
  page,
  set,
  active,
}: {
  data: List<Campaign>;
  page: number;
  set: (n: number) => void;
  active: boolean;
}) {
  const remove = useAction((id: string) => request(`campaigns/${id}/delete`, {}), ["campaigns"]);
  return (
    <>
      {active && <Monitor />}
      <Feedback error={remove.error} success={remove.isSuccess ? "Campaign history deleted." : ""} />
      <div className="divide-y divide-line">
        {data.rows.map((c) => (
          <article key={c.id} className="p-5 flex flex-wrap items-center gap-4 sm:gap-6">
            <div className="flex-1 min-w-52">
              <Link href={"/history/" + c.id} className="font-semibold text-base text-ink hover:text-brand">{c.template}</Link>
              <p className="note mt-1">{time(c.confirmed_at)} · {c.total} {c.total === 1 ? "recipient" : "recipients"}</p>
            </div>
            <div>{badge(c.state)}</div>
            <div className="bar text-sm">
              <span className="text-brand">{count(c, "delivered") + count(c, "read")} delivered</span>
              {(count(c, "failed") + count(c, "unknown") + count(c, "skipped")) > 0 && <span className="text-amber-800">{count(c, "failed") + count(c, "unknown") + count(c, "skipped")} need attention</span>}
            </div>
            <Link href={"/history/" + c.id} className="btn">View details</Link>
            {c.id && ["completed", "completed_with_errors"].includes(c.state || "") && <button className="link" disabled={remove.isPending} aria-label={`Delete history for ${c.template || "campaign"}`} onClick={() => { if (confirm("Permanently delete this campaign and its message history?")) remove.mutate(c.id!); }}>Delete</button>}
          </article>
        ))}
      </div>
      {!data.rows.length && (
        <p className="p-10 text-center">No matching campaigns.</p>
      )}
      <div className="spread p-4">
        <p className="note">Delivery counts include read messages.</p>
        <Pages page={page} set={set} total={data.total} />
      </div>
    </>
  );
}
function Monitor() {
  const refresh = useAction(() => Promise.resolve(), ["campaigns"]);
  const { mutate } = refresh;
  useEffect(() => {
    const id = setInterval(() => {
      if (!document.hidden) mutate(undefined);
    }, poll);
    return () => clearInterval(id);
  }, [mutate]);
  return null;
}
import { useEffect } from "react";
export function Detail({ id }: { id: string }) {
  const router = useRouter();
  const path = "campaigns/" + id;
  const summary = useData<Campaign>(path, poll);
  const c = summary.data;
  const [selected, select] = useState<Message>();
  const action = useAction(
    (key: string) => request(path + "/" + key, {}),
    ["campaigns", "messages"],
  );
  return (
    <>
      <Link href="/history" aria-label="Back to history" className="inline-grid place-items-center size-10 rounded-full border border-line bg-white text-ink hover:bg-slate-50 text-xl">←</Link>
      <Feedback
        error={summary.error || action.error}
        success={
          action.isSuccess && action.variables !== "refresh-status"
            ? action.variables === "resume"
              ? "Queue resumed"
              : action.variables === "pause" ? "Campaign paused." : action.variables === "stop" ? "Campaign stopped." : action.variables === "start-worker" ? "Worker requested. Watch the message statuses for the result." : "Report checks queued. Refresh later for updates."
            : ""
        }
      />
      {summary.isLoading && <Loading />}
      {c && (
        <>
          {running(c.state) && <Monitor />}
          <header className="spread">
            <div>
              <h1 className="break-all">{c.template}</h1>
              <p className="note">
                Sender ID {c.sender} · {time(c.confirmed_at)}
              </p>
            </div>
            <div className="bar">
              {badge(c.state)}
              {c.state === "paused" && (
                <button
                  disabled={action.isPending}
                  className="primary"
                  onClick={() => {
                    if (
                      confirm(
                        "Resume after correcting the issue? Queued sends may be charged.",
                      )
                    )
                      action.mutate("resume");
                  }}
                >
                  Resume
                </button>
              )}
              {running(c.state) && <button className="btn" disabled={action.isPending} onClick={() => action.mutate("pause")}>Pause</button>}
              {running(c.state) && <button className="btn" disabled={action.isPending} onClick={() => action.mutate("start-worker")}>Start worker</button>}
              {c.state === "paused" && <button className="btn" disabled={action.isPending} onClick={() => { if (confirm("Stop this campaign? Queued messages will not be sent. Messages already in flight may still be delivered.")) action.mutate("stop"); }}>Stop</button>}
              {["completed", "completed_with_errors"].includes(c.state || "") && <button className="btn" disabled={action.isPending} onClick={() => { if (confirm("Permanently delete this campaign and its message history?")) action.mutate("delete", { onSuccess: () => router.push("/history") }); }}>Delete history</button>}
              <button
                className="btn"
                disabled={action.isPending}
                onClick={() => action.mutate("refresh-status", { onSuccess: () => toast.success("Report checks queued. Refresh later for updates.") })}
              >
                <Icon name="sync" />
                {action.isPending ? "Updating…" : "Refresh status"}
              </button>
            </div>
          </header>
          {c.reason && <p className="alert">{c.reason}</p>}
          {running(c.state) && <p className="note">Queued means waiting for the worker; it does not yet mean Fast2SMS accepted the message. Already started sends can finish after pausing.</p>}
          <section className="panel p-5 space-y-5">
            <div className="spread">
              <h2>Dispatch progress</h2>
              <span className="note">
                Started {time(c.started_at)} · Finished {time(c.finished_at)}
              </span>
            </div>
            <Progress c={c} />
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                ["Waiting", count(c, "queued") + count(c, "processing")],
                ["Sent", count(c, "accepted") + count(c, "sent")],
                ["Delivered", count(c, "delivered") + count(c, "read")],
                ["Needs attention", count(c, "failed") + count(c, "unknown") + count(c, "skipped")],
              ].map(([label, value]) => <div key={label} className="rounded-lg bg-slate-50 p-4"><p className="note">{label}</p><b className="text-xl">{value}</b></div>)}
            </div>
          </section>
          <Messages
            id={id}
            select={select}
          />
          {selected && (
            <Timeline
              m={selected}
              close={() => select(undefined)}
              active={running(c.state)}
            />
          )}
        </>
      )}
    </>
  );
}
function Messages({
  id,
  select,
}: {
  id: string;
  select: (m: Message) => void;
}) {
  const { change, setValue, values, page, jump, options } = useFilters();
  const list = useData<List<Message>>(
    "campaigns/" + id + "/messages?" + options,
    poll,
  );
  return (
    <section className="panel">
      <div className="spread p-4">
        <h2>Recipients</h2>
        <div className="bar">
          <input
            type="search"
            aria-label="Search recipients"
            onChange={change("q")}
            placeholder="Search name or mobile"
          />
          <SourceDropdown label="Status" hideLabel value={values.state || ""} onChange={(value) => setValue("state", value)} options={[{value: "", label: "All statuses"}, ...statuses.map((k) => ({value: k, label: k}))]} />
          <SourceDropdown label="Sort by update time" hideLabel value={values.sort || "desc"} onChange={(value) => setValue("sort", value)} options={[{value: "desc", label: "Latest first"}, {value: "asc", label: "Oldest first"}]} />
        </div>
      </div>
      <Feedback error={list.error} />
      {list.isLoading && <Loading />}
      {list.data && (
        <>
          <div className="overflow-auto">
            <table>
              <thead>
                <tr>
                  {[
                    "Name",
                    "Mobile",
                    "Status",
                    "Updated",
                    "Error",
                  ].map((h) => (
                    <th key={h} className="capitalize">
                      {h.replace("_at", "")}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.data.rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <button className="link" onClick={() => select(r)}>
                        {r.name} ↗
                      </button>
                    </td>
                    <td>{r.phone}</td>
                    <td>{badge(r.status)}</td>
                    <td>{time(r.updated_at)}</td>
                    <td>{r.error || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="spread p-4">
            <p className="note">
              {list.data.total
                ? "Choose a name for message and attempt details."
                : "No matching recipients."}
            </p>
            <Pages page={page} set={jump} total={list.data.total} />
          </div>
        </>
      )}
    </section>
  );
}
function Timeline({
  m,
  close,
  active,
}: {
  m: Message;
  close: () => void;
  active: boolean;
}) {
  const info = useData<{ rendered: string; attempts_list: Attempt[] }>(
    "messages/" + m.id,
    active ? poll : false,
  );
  const retry = useAction(
    () =>
      request("messages/" + m.id + "/retry", {
        consent: true,
        attempt: m.attempts,
      }),
    ["campaigns", "messages"],
    close,
  );
  return (
    <Modal
      title={m.name + " · " + m.phone}
      close={close}
      busy={retry.isPending}
    >
      <Feedback error={info.error || retry.error} />
      {info.isLoading && <Loading />}
      {info.data && (
        <>
          <div className="whitespace-pre-wrap p-4 bg-teal-50 rounded-lg break-words">
            {info.data.rendered}
          </div>
          <h2>Attempt history</h2>
          {!info.data.attempts_list.length && (
            <p className="note">No send attempt recorded.</p>
          )}
          {info.data.attempts_list
            .sort((a, b) => b.num - a.num)
            .map((a) => (
              <div
                key={a.num}
                className="p-4 rounded-lg border border-line space-y-2 break-words"
              >
                <div className="spread">
                  <b>Attempt {a.num}</b>
                  {badge(a.state)}
                </div>
                <p className="note">
                  {time(a.created_at)} · {a.error}
                </p>
                {a.request_id && <p>Request ID · {a.request_id}</p>}
                {a.wamid && <p>Message ID · {a.wamid}</p>}
                {a.events
                  .sort((a, b) =>
                    String(a.provider_at || a.received_at).localeCompare(
                      String(b.provider_at || b.received_at),
                    ),
                  )
                  .map((v, i) => (
                    <div key={i} className="spread">
                      <span>
                        {v.status} {v.anomaly && "· conflicting"}
                      </span>
                      <span className="note">
                        {time(v.provider_at || v.received_at)} ·{" "}
                        {v.provider_at ? "provider" : "received"}
                      </span>
                    </div>
                  ))}
              </div>
            ))}
          {m.retryable && (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                retry.mutate();
              }}
            >
              <label className="bar">
                <input type="checkbox" required />I verified rejection.{" "}
                {consent}
              </label>
              <button disabled={retry.isPending} className="primary">
                Confirm retry
              </button>
            </form>
          )}
        </>
      )}
    </Modal>
  );
}
