import { createHash } from "node:crypto";
import { check, phone, type Component } from "../lib/model.ts";

export function digest(data: unknown) {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}
export function ref(v: unknown) {
  check(typeof v === "string" || Number.isSafeInteger(v), "Missing identifier");
  check(/^[\w.:=+/-]{1,512}$/.test(String(v)), "Invalid identifier");
  return String(v);
}
function numeric(v: unknown) {
  const id = ref(v);
  check(/^\d+$/.test(id), "Expected numeric ID");
  return id;
}
function words(v: unknown) {
  check(typeof v === "string" && /^[\w -]{1,512}$/.test(v), "Missing metadata");
  return v;
}
export type ObjectData = Record<string, unknown>;
export function object(v: unknown): ObjectData {
  check(v && typeof v === "object" && !Array.isArray(v), "Expected object");
  return v as ObjectData;
}
export function records(v: unknown) {
  check(Array.isArray(v), "Expected list");
  return v.map(object);
}
function list(v: ObjectData) {
  check(
    v.success === true && !v.next && !v.pagination && !v.paging && !v.has_more,
    "Incomplete response",
  );
  return records(v.data);
}
export function catalog(numbers: ObjectData, details: ObjectData) {
  const senders = list(numbers).map((s) => ({
    id: numeric(s.phone_number_id),
    waba: numeric(s.waba_id),
    phone: numeric(
      typeof s.number === "string" ? s.number.replace(/^\+/, "") : s.number,
    ),
    connected: words(s.connection_status).toUpperCase() === "CONNECTED",
  }));
  const groups = list(details);
  check(
    senders.length &&
      groups.length === senders.length &&
      new Set(groups.map((g) => numeric(g.phone_number_id))).size ===
        groups.length,
    "Incomplete account list",
  );
  const templates = groups.flatMap((g) => {
    const sender = numeric(g.phone_number_id);
    check(
      senders.some((s) => s.id === sender && s.waba === numeric(g.waba_id)),
      "Account mismatch",
    );
    return records(g.templates).map((t) => {
      check(numeric(t.phone_number_id) === sender, "Sender mismatch");
      const components = records(t.components).map((c) => {
        const type = words(c.type).toUpperCase();
        const part: Component = { type };
        if (c.format) part.format = words(c.format).toUpperCase();
        if (c.text != null) {
          check(typeof c.text === "string");
          part.text = c.text;
        }
        if (type === "BUTTONS")
          part.buttons = records(c.buttons).map((b) => {
            check(typeof b.text === "string");
            const button: {
              type: string;
              text: string;
              url?: string;
              phone_number?: string;
            } = { type: words(b.type).toUpperCase(), text: b.text };
            if (b.url) {
              check(
                typeof b.url === "string" &&
                  !/[?&](?:token|access_token|signature|x-amz-signature|sig)=/i.test(
                    b.url,
                  ),
                "Remove signed links from approved URLs",
              );
              button.url = b.url;
            }
            if (b.phone_number) button.phone_number = ref(b.phone_number);
            return button;
          });
        return part;
      });
      check(
        Array.isArray(t.components) &&
          t.components.length &&
          Number.isInteger(Number(t.var_count)) &&
          t.var_count != null,
        "Incomplete template",
      );
      const definition = {
        sender,
        meta: numeric(t.template_id),
        provider: numeric(t.message_id),
        name: words(t.template_name),
        language: words(t.language),
        category: words(t.category),
        variables: Number(t.var_count),
        components,
      };
      return {
        ...definition,
        approval: words(t.status).toUpperCase(),
        hash: digest(definition),
      };
    });
  });
  return { senders, templates };
}
export async function fast(path: string, body?: object, timeout = 8000) {
  const key = process.env.FAST2SMS_API_KEY;
  check(key, "Set FAST2SMS_API_KEY");
  const response = await fetch("https://www.fast2sms.com/dev/" + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: key, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeout),
    redirect: "error",
    cache: "no-store",
  });
  const raw = await response.text();
  check(raw.length < 6000000, "Response too large");
  // Preserve long unquoted integer IDs before JSON.parse rounds them.
  const data = object(
    JSON.parse(
      raw.replace(
        /("(?:waba_id|phone_number_id|template_id|message_id|recipient_id|number|id)"\s*:\s*)(\d{15,})(?=\s*[,}])/g,
        '$1"$2"',
      ),
    ),
  );
  const retry = response.headers.get("Retry-After") || "";
  const delay =
    Number(retry) || Math.ceil((Date.parse(retry) - Date.now()) / 1000) || 0;
  return { data, status: response.status, delay };
}
export async function get(path: string) {
  const r = await fast(path, undefined, 12000);
  check(r.status === 200, "Provider unavailable");
  return r.data;
}
export function outcome(
  { status, data, delay }: Awaited<ReturnType<typeof fast>>,
  num: number,
) {
  const request = data.request_id ? ref(data.request_id) : undefined;
  const first = Array.isArray(data.messages)
    ? object(data.messages[0] || {})
    : {};
  const wamid = first.id ? ref(first.id) : undefined;
  if (
    status >= 200 &&
    status < 300 &&
    data.success !== false &&
    data.return !== false &&
    data.messaging_product === "whatsapp" &&
    wamid &&
    request &&
    Array.isArray(data.messages) &&
    data.messages.length === 1 &&
    (!first.message_status || first.message_status === "accepted")
  ) {
    return { state: "accepted", wamid, request };
  }
  if (!wamid && !request && (data.success === false || data.return === false)) {
    if (status === 429)
      return {
        state: "rejected",
        delay: Math.max(
          delay,
          Math.ceil(2 ** Math.min(num, 10) * 5 + Math.random() * 4),
        ),
        error: "Rate limited",
      };
    if ([400, 401, 402, 403, 404, 422].includes(status))
      return {
        state: "blocked",
        pause: "Check credentials, wallet, template and sender",
        error: "Rejected HTTP " + status,
      };
  }
  if (status >= 500 && status < 600 && !wamid && !request)
    return {
      state: "unknown",
      pause: "Provider unavailable. Verify the attempt before resuming",
      error: "Provider HTTP " + status,
    };
  return {
    state: "unknown",
    request,
    wamid,
    error: "Unverified response",
    pause: "Verify provider response before resuming",
  };
}
export type Correlation = {
  request: string;
  phone: string;
  sender: string;
  wamid?: string;
};
function event(
  sender: string,
  waba: string,
  v: ObjectData,
  request?: string,
  wamid?: string,
) {
  const status = words(v.status).toLowerCase();
  check(
    ["accepted", "sent", "delivered", "read", "failed"].includes(status) &&
      (request || wamid),
    "Invalid event",
  );
  let time;
  if (v.timestamp != null && v.timestamp !== "") {
    check(
      /^\d{10}$/.test(String(v.timestamp)) &&
        Number(v.timestamp) * 1000 < Date.now() + 300000,
      "Invalid timestamp",
    );
    time = new Date(Number(v.timestamp) * 1000).toISOString();
  }
  const value = {
    sender,
    waba,
    phone: phone(String(v.recipient_id)),
    status,
    request,
    wamid,
    time,
  };
  return { ...value, key: digest(value) };
}
// META DIRECT may send inbound messages on the same callback as statuses.
// Discard text after testing explicit keywords, including quick reply labels.
export function optOuts(data: ObjectData) {
  const blocked = records(data.entry).flatMap((entry) =>
    records(entry.changes).flatMap((change) => {
      const value = object(change.value);
      if (!value.messages) return [];
      return records(value.messages).flatMap((message) => {
        const text =
          message.type === "text"
            ? object(message.text).body
            : message.type === "button"
              ? object(message.button).text
              : undefined;
        if (
          typeof text !== "string" ||
          !/^(STOP|UNSUBSCRIBE|OPT OUT)$/i.test(text.trim())
        )
          return [];
        return [
          {
            waba: numeric(entry.id),
            sender: numeric(object(value.metadata).phone_number_id),
            phone: phone(String(message.from)),
          },
        ];
      });
    }),
  );
  check(blocked.length <= 100, "Too many opt-outs");
  return blocked;
}
export function webhook(data: ObjectData) {
  check(data.object === "whatsapp_business_account", "Expected META DIRECT");
  const events = records(data.entry).flatMap((e) =>
    records(e.changes).flatMap((c) => {
      const value = object(c.value);
      check(
        c.field === "messages" && value.messaging_product === "whatsapp",
        "Unsupported callback",
      );
      const sender = numeric(object(value.metadata).phone_number_id);
      if (!value.statuses && records(value.messages).length) return [];
      return records(value.statuses).map((v) =>
        event(sender, numeric(e.id), v, undefined, ref(v.id)),
      );
    }),
  );
  check(
    events.length <= 100 && (events.length > 0 || optOuts(data).length > 0),
    "Expected delivery statuses",
  );
  return events;
}
export function report(data: ObjectData, job: Correlation, waba: string) {
  return list(data).map((v) => {
    const request = ref(v.fast2sms_request_id ?? v.request_id);
    const wamid = v.fast2sms_request_id ? ref(v.request_id) : undefined;
    check(
      request === job.request &&
        numeric(v.phone_number_id) === job.sender &&
        phone(String(v.recipient_id)) === job.phone &&
        (!wamid || !job.wamid || job.wamid === wamid),
      "Report mismatch",
    );
    return event(job.sender, waba, v, request, wamid);
  });
}
