import { db, control, unwrap, hosts, env, setting } from "./db";
import {
  catalog,
  get,
  fast,
  ref,
  report,
  outcome,
  type Correlation,
} from "./fast";
import {
  check,
  payload,
  validateMedia,
  validateMap,
  type Template,
} from "@/lib/model";
import { setTimeout as sleep } from "node:timers/promises";

export async function sync(stale = false) {
  const now = new Date();
  const client = db();
  let query = client
    .from("admin_config")
    .update({ sync_until: new Date(+now + 55000).toISOString() })
    .or("sync_until.is.null,sync_until.lt." + now.toISOString());
  if (stale)
    query = query.or(
      "synced_at.is.null,synced_at.lt." + new Date(+now - 300000).toISOString(),
    );
  if (!unwrap(await query.select("singleton")).length) return false;
  try {
    const [numbers, templates] = await Promise.all(
      ["number", "template"].map((type) =>
        get("dlt_manager/whatsapp?type=" + type),
      ),
    );
    const synced = catalog(numbers, templates);
    await control("sync", synced);
    const connected = synced.senders.filter((sender) => sender.connected);
    if (connected.length === 1)
      unwrap(await client.from("admin_config").update({ sender: connected[0].id }).eq("singleton", true));
    return true;
  } catch {
    const message =
      "Sync failed. Verify Fast2SMS credentials, sender and response format.";
    await client
      .from("admin_config")
      .update({ sync_until: null, sync_error: message })
      .eq("singleton", true);
    throw Error(message);
  }
}
export async function upload(file: Blob) {
  const buf = Buffer.from(await file.arrayBuffer());
  const ext =
    buf.subarray(0, 5).toString() === "%PDF-"
      ? "pdf"
      : buf.subarray(0, 3).toString("hex") === "ffd8ff"
        ? "jpg"
        : buf.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
          ? "png"
          : "";
  check(ext && buf.length <= 4000000, "Use PDF, PNG or JPEG up to 4 MB");
  const path = crypto.randomUUID() + "." + ext;
  const client = db();
  unwrap(await client.from("media").insert({ path }));
  unwrap(
    await client.storage
      .from("headers")
      .upload(path, buf, {
        contentType:
          ext === "pdf"
            ? "application/pdf"
            : ext === "png"
              ? "image/png"
              : "image/jpeg",
      }),
  );
  return "private:" + path;
}
async function cleanup() {
  const client = db();
  const expired = unwrap(
    await client
      .from("media")
      .select("path")
      .lt("expires_at", new Date().toISOString())
      .limit(50),
  );
  if (!expired.length) return;
  const paths = expired.map((v) => v.path);
  unwrap(await client.storage.from("headers").remove(paths));
  for (const path of paths)
    unwrap(
      await client
        .from("templates")
        .update({ active: false, mappings: null })
        .contains("mappings", {
          ["header." + (path.endsWith(".pdf") ? "document" : "image")]: {
            value: "private:" + path,
          },
        }),
    );
  unwrap(await client.from("media").delete().in("path", paths));
}
export async function media(link: string, type: string, sign = false) {
  validateMedia(link, type, hosts());
  if (link.startsWith("private:")) {
    const path = link.slice(8);
    const client = db();
    const row = unwrap(
      await client.from("media").select("expires_at").eq("path", path).single(),
    );
    check(
      row && (row.expires_at === null || Date.parse(row.expires_at) > Date.now() + 86400000),
      "Upload fresh media",
    );
    if (sign)
      return unwrap(
        await client.storage.from("headers").createSignedUrl(path, 86400),
      ).signedUrl;
    return link;
  }
  const r = await fetch(link, {
    method: "HEAD",
    redirect: "error",
    signal: AbortSignal.timeout(4000),
  });
  const size = Number(r.headers.get("content-length"));
  check(
    r.ok &&
      size > 0 &&
      size <= (type === "image" ? 5 : 10) * 1000000 &&
      (type === "image" ? /^image\/(jpeg|png)$/ : /^application\/pdf$/).test(
        r.headers.get("content-type") || "",
      ),
    "Check media size and content type",
  );
  return link;
}
export function providerSetup() {
  env("FAST2SMS_API_KEY");
  const version = env("FAST2SMS_API_VERSION");
  check(/^v\d{1,2}\.\d$/.test(version), "Check API version");
  check(
    process.env.VERCEL_ENV === undefined ||
      process.env.VERCEL_ENV === "production",
    "Production deployment only",
  );
  return version;
}
type Job = {
  template: Template;
  params: Record<string, string>;
  phone: string;
  num: number;
};
async function send(job: Job, version: string) {
  const { template: t, params, phone } = job;
  try {
    for (const field of validateMap(t, hosts())) {
      if (["document", "image"].includes(field.type))
        params[field.id] = await media(params[field.id], field.type, true);
    }
  } catch {
    return {
      state: "failed",
      error: "Media or configuration unavailable",
      pause: "Check media, hosts and storage",
    };
  }
  try {
    const result = await fast(
      "whatsapp/" + version + "/" + ref(t.sender) + "/messages",
      payload(t, phone, params),
    );
    return outcome(result, job.num);
  } catch {
    return {
      state: "unknown",
      pause: "Verify provider connectivity and logs",
      error: "Uncertain send. Check provider logs.",
    };
  }
}
async function reconcile(until: number) {
  if (Date.now() >= until) return;
  const jobs = await control<Correlation[]>("reports");
  if (!jobs.length) return;
  const senders = unwrap(await db().from("senders").select("id,waba"));
  for (const j of jobs) {
    if (Date.now() > until) break;
    const account = senders.find((s) => s.id === j.sender);
    if (!account) continue;
    try {
      const data = await fast(
        "whatsapp/" + encodeURIComponent(ref(j.request)),
        undefined,
        3500,
      );
      if (data.status === 429) break;
      if (data.status === 200)
        await control("events", { events: report(data.data, j, account.waba) });
    } catch {
      /* The reports transaction has already set the next check. */
    }
    await sleep(1000);
  }
}
export async function worker() {
  const version = providerSetup();
  check(
    !process.env.VERCEL_ENV || new URL(env("APP_URL")).protocol === "https:",
    "Configure HTTPS origin",
  );
  const token = crypto.randomUUID();
  const until = Date.now() + 35000;
  const batch = setting("WORKER_BATCH", 3, 1, 5);
  const rate = setting("SEND_PER_SECOND", 1, 1, 10);
  const max = setting("MAX_ATTEMPTS", 3, 1, 6);
  const lease = setting("LEASE_SECONDS", 120, 90, 600);
  if (
    !(await control("lock", {
      token,
      hours: setting("DRAFT_HOURS", 24, 1, 168),
    }))
  )
    return false;
  try {
    await cleanup().catch(() => {
      console.warn("Temporary media cleanup deferred");
    });
    while (Date.now() < until) {
      const jobs = await control<{ id: string; token: string }[]>("claim", {
        token,
        size: Math.min(batch, rate),
        lease,
      });
      if (!jobs.length) break;
      const results = await Promise.allSettled(
        jobs.map(async (item) => {
          const job = await control<Job | null>("start", {
            ...item,
            worker: token,
          });
          if (!job) return;
          const outcome = await send(job, version);
          await control("result", { ...item, ...outcome, max });
        }),
      );
      check(
        results.every((r) => r.status === "fulfilled"),
        "Worker interrupted. Check leases.",
      );
      await sleep(1000);
    }
    await reconcile(until + 8000);
    return true;
  } finally {
    await control("unlock", { token });
  }
}
