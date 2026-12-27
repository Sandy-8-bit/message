import {
  admin,
  control,
  db,
  env,
  hosts,
  HttpError,
  limit,
  secret,
  session,
  unwrap,
} from "@/server/db";
import { sync, worker, upload, providerSetup, media } from "@/server/jobs";
import { digest, webhook, object, optOuts } from "@/server/fast";
import {
  check,
  normalize,
  resolve,
  phone,
  validateMap,
  type Row,
  type Template,
} from "@/lib/model";
import type { Json } from "@/lib/database.types";
import { NextRequest, after } from "next/server";

export const maxDuration = 60;
const uuid = (s: string) => {
  check(/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(s), "Invalid ID");
  return s;
};
const count = (v: unknown) => {
  check(
    typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5000,
    "Invalid total",
  );
  return v;
};
async function bytes(req: Request, max: number) {
  if (Number(req.headers.get("content-length")) > max)
    throw new HttpError(413, "Request too large");
  const reader = req.body?.getReader();
  const chunks = [];
  let length = 0;
  while (reader) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > max) {
      await reader.cancel();
      throw new HttpError(413, "Request too large");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
async function json(req: Request, max = 64000) {
  check(
    req.headers.get("content-type")?.split(";")[0] === "application/json",
    "JSON required",
  );
  try {
    return object(JSON.parse((await bytes(req, max)).toString("utf8")));
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw Error("Invalid JSON");
  }
}
async function pageAll<T>(
  page: (start: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
) {
  const result: T[] = [];
  for (let i = 0; ; i += 500) {
    const rows = unwrap(await page(i));
    result.push(...rows);
    if (rows.length < 500) return result;
  }
}
async function handle(req: NextRequest, parts: string[]) {
  const [root, id, action] = parts;
  const route = parts.join("/");
  const method = req.method;
  const post = method === "POST";
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL)
    throw new HttpError(401, "Configure Supabase and admin credentials");
  const client = db();
  if (root === "internal" || root === "webhooks") {
    if (!post) throw new HttpError(405, "POST required");
    if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production")
      throw new HttpError(403, "Production only");
    if (root === "internal") {
      secret(
        req.headers.get("authorization")?.replace(/^Bearer /, "") || "",
        "INTERNAL_WORKER_SECRET",
      );
      check(
        req.headers.get("authorization")?.startsWith("Bearer ") &&
          parts.length === 2,
      );
      if (id === "worker") return worker();
      if (id === "sync") return sync(true);
    } else if (id === "fast2sms" && parts.length === 3) {
      secret(action, "FAST2SMS_WEBHOOK_SECRET");
      const body = await json(req, 256000);
      const optedOut = optOuts(body);
      const events = webhook(body);
      return control("events", { events, optedOut });
    }
    throw new HttpError(404, "Unknown endpoint");
  }
  if (method !== "GET" && req.headers.get("origin") !== env("APP_URL"))
    throw new HttpError(403, "Origin mismatch");
  if (route === "login" && post) {
    const { email, password } = await json(req, 4096);
    check(
      typeof email === "string" &&
        email.length < 256 &&
        typeof password === "string" &&
        password.length < 1024,
      "Enter credentials",
    );
    await limit(
      "login:" + digest(req.headers.get("x-real-ip") || "local"),
      8,
      300,
    );
    const auth = await session(true);
    const result = await auth.auth.signInWithPassword({ email, password });
    if (!result.data.user || result.data.user.id !== env("ADMIN_USER_ID")) {
      if (result.data.user) await auth.auth.signOut({ scope: "local" });
      throw new HttpError(401, "Check admin email and password");
    }
    return true;
  }
  const user = await admin(true);
  const query = req.nextUrl.searchParams;
  if (method === "GET") {
    await limit("read", 300);
    if (route === "media-preview") {
      const value = query.get("image") || "";
      check(value.startsWith("private:"), "Private image required");
      return media(value, "image", true);
    }
    if (route === "config") {
      if (query.has("sync")) await sync(true).catch(() => false);
      const [settings, senders, suppressed] = await Promise.all([
        client
          .from("admin_config")
          .select("sender,synced_at,sync_error,default_image,gpay_no1,gpay_no2")
          .single(),
        client.from("senders").select("id,waba,connected,phone"),
        pageAll((i) =>
          client
            .from("suppressions")
            .select("phone")
            .order("phone")
            .range(i, i + 499),
        ),
      ]);
      return {
        ...unwrap(settings),
        senders: unwrap(senders),
        hosts: hosts(),
        suppressed: suppressed.map((r) => r.phone),
      };
    }
    if (route === "templates")
      return pageAll((i) =>
        client
          .from("templates")
          .select("*")
          .order("name")
          .order("id")
          .range(i, i + 499),
      );
    const page = Number(query.get("page") || 1);
    check(Number.isInteger(page) && page > 0 && page <= 100000);
    const start = (page - 1) * 50;
    const q = (query.get("q") || "")
      .trim()
      .slice(0, 100)
      .replace(/[^\p{L}\p{M}\d +_-]/gu, "")
      .replaceAll("_", "\\_");
    const state = query.get("state");
    if (route === "suppressions") {
      let list = client
        .from("suppressions")
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false });
      if (q) list = list.like("phone", "%" + q + "%");
      const r = await list.range(start, start + 49);
      return { rows: unwrap(r), total: r.count };
    }
    if (route === "campaigns") {
      let list = client
        .from("summary")
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false })
        .order("id");
      if (q) list = list.ilike("template", "%" + q + "%");
      if (state) list = list.eq("state", state);
      for (const key of ["from", "to"]) {
        const value = query.get(key);
        if (value) {
          check(/^\d{4}-\d{2}-\d{2}$/.test(value));
          const date = Date.parse(value + "T00:00:00+05:30");
          list =
            key === "from"
              ? list.gte("created_at", new Date(date).toISOString())
              : list.lt("created_at", new Date(date + 86400000).toISOString());
        }
      }
      const r = await list.range(start, start + 49);
      return { rows: unwrap(r), total: r.count };
    }
    if (root === "campaigns" && parts.length === 2)
      return unwrap(
        await client.from("summary").select("*").eq("id", uuid(id)).single(),
      );
    if (root === "campaigns" && action === "messages") {
      let list = client
        .from("messages")
        .select(
          "id,name,phone,status,attempts,updated_at,error,retryable,accepted_at,sent_at,delivered_at,read_at,failed_at,row_num",
          { count: "exact" },
        )
        .eq("campaign_id", uuid(id))
        .neq("status", "pending");
      if (q) list = list.or("phone.like.*" + q + "*,name.ilike.*" + q + "*");
      if (state) list = list.eq("status", state);
      const r = await list
        .order("updated_at", { ascending: query.get("sort") === "asc" })
        .order("id")
        .range(start, start + 49);
      return { rows: unwrap(r), total: r.count };
    }
    if (root === "messages" && parts.length === 2)
      return unwrap(
        await client
          .from("messages")
          .select(
            "rendered,attempts_list:attempts(num,state,created_at,finished_at,error,request_id,wamid,events(status,provider_at,received_at,anomaly))",
          )
          .eq("id", uuid(id))
          .neq("status", "pending")
          .single(),
      );
    throw new HttpError(404, "Unknown endpoint");
  }
  await limit("admin", 180);
  if (route === "logout" && post) {
    const { error } = await (
      await session(true)
    ).auth.signOut({ scope: "local" });
    check(!error, "Could not log out");
    return true;
  }
  if (route === "media" && post) {
    await limit("media", 12);
    const buffer = await bytes(req, 4000000);
    return upload(new Blob([new Uint8Array(buffer)]));
  }
  const p = await json(req, action === "recipients" ? 1500000 : 128000);
  if (route === "templates/sync" && post) {
    await limit("sync", 3);
    check(await sync(), "Sync in progress");
    return true;
  }
  if (route === "config" && method === "PATCH") {
    if (p.defaults === true) {
      check(typeof p.gpay_no1 === "string" && typeof p.gpay_no2 === "string" && typeof p.default_image === "string", "Invalid defaults");
      const gpay_no1 = p.gpay_no1 ? phone(p.gpay_no1) : null;
      const gpay_no2 = p.gpay_no2 ? phone(p.gpay_no2) : null;
      if (p.default_image) {
        check(p.default_image.startsWith("private:"), "Upload a default image");
        await media(p.default_image, "image");
        unwrap(await client.from("media").update({ expires_at: null }).eq("path", p.default_image.slice(8)).select("path").single());
      }
      unwrap(await client.from("admin_config").update({ default_image: p.default_image || null, gpay_no1, gpay_no2, admin_id: user.id }).eq("singleton", true));
      return true;
    }
    check(
      typeof p.sender === "string" &&
        unwrap(
          await client
            .from("senders")
            .select("id")
            .eq("id", p.sender)
            .eq("connected", true)
            .maybeSingle(),
        ),
      "Select a connected number",
    );
    unwrap(
      await client
        .from("admin_config")
        .update({ sender: p.sender, admin_id: user.id })
        .eq("singleton", true),
    );
    return true;
  }
  if (root === "templates" && method === "PATCH" && parts.length === 2) {
    const t = unwrap(
      await client.from("templates").select("*").eq("id", uuid(id)).single(),
    ) as unknown as Template;
    check(
      t.hash === p.hash &&
        typeof p.label === "string" &&
        p.label.length <= 100 &&
        typeof p.active === "boolean",
      "Refresh and review template",
    );
    t.mappings = p.mappings as Template["mappings"];
    if (t.mappings || p.active) {
      for (const f of validateMap(t, hosts())) {
        const m = t.mappings![f.id];
        if (["image", "document"].includes(f.type) && m.value)
          await media(m.value, f.type);
      }
    }
    if (p.active)
      check(
        t.approval === "APPROVED" &&
          unwrap(
            await client
              .from("senders")
              .select("id")
              .eq("id", t.sender)
              .eq("connected", true)
              .maybeSingle(),
          ),
        "Approval and connection required",
      );
    unwrap(
      await client
        .from("templates")
        .update({
          label: p.label.trim(),
          active: p.active,
          mappings: t.mappings as Json,
        })
        .eq("id", id)
        .eq("hash", t.hash)
        .eq("approval", t.approval)
        .select("id")
        .single(),
    );
    return true;
  }
  if (!post) throw new HttpError(405, "Unsupported method");
  if (route === "suppressions") {
    const mobile = phone(String(p.phone));
    if (p.remove === true)
      unwrap(await client.from("suppressions").delete().eq("phone", mobile));
    else {
      check(
        typeof p.reason === "string" &&
          p.reason.trim() &&
          p.reason.length <= 120,
        "Enter a reason",
      );
      unwrap(
        await client
          .from("suppressions")
          .upsert({ phone: mobile, reason: p.reason.trim() }),
      );
    }
    return true;
  }
  if (route === "campaigns") {
    providerSetup();
    await limit("draft", 12);
    await sync(true);
    return control("draft", {
      id: uuid(String(p.id)),
      template: uuid(String(p.template)),
      admin: user.id,
      total: count(p.total),
      hash: p.hash,
      mappings: object(p.mappings),
    });
  }
  if (root === "campaigns" && parts.length === 3) {
    uuid(id);
    if (action === "recipients") {
      check(
        Array.isArray(p.rows) &&
          p.rows.length >= 1 &&
          p.rows.length <= 200 &&
          Number.isInteger(p.chunk),
        "Invalid chunk",
      );
      const c = unwrap(
        await client
          .from("campaigns")
          .select("snapshot")
          .eq("id", id)
          .eq("state", "draft")
          .single(),
      );
      check(c?.snapshot, "Draft unavailable");
      const t = c.snapshot as unknown as Template;
      const fields = validateMap(t, hosts());
      const rows = p.rows
        .map((raw: Row) => {
          check(raw && typeof raw === "object", "Invalid recipient");
          const row = normalize(raw);
          const { params, rendered } = resolve(t, row, hosts(), fields);
          return {
            phone: row.phone,
            name: row.name,
            row_num: row.row,
            params,
            rendered,
          };
        })
        .sort((a, b) => a.row_num - b.row_num);
      check(
        Buffer.byteLength(JSON.stringify(rows)) < 3000000,
        "Resolved messages too large. Reduce constants.",
      );
      return control("append", { id, chunk: p.chunk, rows });
    }
    if (action === "confirm") {
      providerSetup();
      check(p.confirmed === true || p.consent === true, "Confirmation required");
      const result = await control("confirm", { id, total: count(p.total) });
      after(async () => { try { await worker(); } catch { console.error("Immediate dispatch failed; scheduled worker will retry."); } });
      return result;
    }
    if (action === "refresh-status") {
      const result = await control("refresh", { id });
      after(async () => { try { await worker(); } catch { console.error("Delivery status refresh failed; scheduled worker will retry."); } });
      return result;
    }
    if (action === "start-worker") {
      providerSetup();
      const campaign = unwrap(await client.from("campaigns").select("state").eq("id", id).single());
      check(["queued", "processing"].includes(campaign.state), "Campaign is not running");
      after(async () => { try { await worker(); } catch { console.error("Immediate dispatch failed; scheduled worker will retry."); } });
      return true;
    }
    if (action === "resume") {
      providerSetup();
      const result = await control("resume", { id });
      after(async () => { try { await worker(); } catch { console.error("Immediate dispatch failed; scheduled worker will retry."); } });
      return result;
    }
    if (["pause", "stop", "delete"].includes(action)) {
      const result = await client.rpc("campaign_action", { cid: id, action });
      if (result.error) {
        if (result.error.code === "P0001") throw Error(result.error.message);
        throw Error("Campaign action failed. Refresh and try again.");
      }
      return result.data;
    }
  }
  if (root === "messages" && action === "retry") {
    check(p.consent === true && Number.isInteger(p.attempt), "Confirm retry");
    return control("retry", { id: uuid(id), attempt: p.attempt });
  }
  throw new HttpError(404, "Unknown endpoint");
}
async function route(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> },
) {
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  try {
    const { path } = await ctx.params;
    return Response.json({ data: await handle(req, path) }, { headers });
  } catch (e) {
    const known = e instanceof HttpError;
    const safe =
      e instanceof Error &&
      e.constructor === Error &&
      !/https?:|supabase|fetch failed|token|secret|["<>]/i.test(e.message) &&
      e.message.length < 120;
    return Response.json(
      {
        error:
          known || safe
            ? e.message
            : "Request failed. Check settings and try again.",
      },
      { status: known ? e.status : 400, headers },
    );
  }
}
export { route as GET, route as POST, route as PATCH };
