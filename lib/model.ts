export const columns = {
  name: "Name",
  phone: "Mobile Number",
  amount: "Amount",
  due_date: "Due Date",
  customer_id: "STB No / User ID",
  area: "Area",
  media_url: "Media URL",
  button_value: "Button Value",
  opt_in: "Opt In",
};
export type Field = keyof typeof columns;
export type Row = Partial<Record<Field, string>> & {
  row: number;
  issue?: string;
};
export type Button = {
  type: string;
  text: string;
  url?: string;
  phone_number?: string;
};
export type Component = {
  type: string;
  format?: string;
  text?: string;
  buttons?: Button[];
};
export type Mapping = {
  source: Field | "constant" | "upload" | "gpay_no1" | "gpay_no2";
  value?: string;
  format?: "inr" | "indian" | "iso" | "plain";
};
export type Template = {
  id: string;
  sender: string;
  name: string;
  label: string;
  language: string;
  category: string;
  provider: string;
  meta: string;
  approval: string;
  components: Component[];
  hash: string;
  mappings: Record<string, Mapping> | null;
  active: boolean;
  synced_at: string;
  variables: number;
};
export type Config = {
  sender: string;
  default_image: string | null;
  gpay_no1: string | null;
  gpay_no2: string | null;
  senders: { id: string; phone: string; connected: boolean; waba: string }[];
  synced_at: string;
  sync_error: string;
  hosts: string[];
  suppressed: string[];
};
export function check(
  condition: unknown,
  message = "Invalid input",
): asserts condition {
  if (!condition) throw new Error(message);
}
export function phone(value: string) {
  const digits = value.trim().replace(/^\+?91(?=\d{10}$)/, "");
  check(/^[6-9]\d{9}$/.test(digits), "Invalid Indian mobile");
  return "+91" + digits;
}
export function date(value: string) {
  const named = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}), (\d{4})$/i.exec(value);
  if (named) {
    const month = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(named[1].toLowerCase()) + 1;
    value = `${named[3]}-${String(month).padStart(2, "0")}-${named[2].padStart(2, "0")}`;
  }
  const parts = value.split("-");
  if (parts[0].length === 2) parts.reverse();
  const iso = parts.join("-");
  check(
    /^\d{4}-\d{2}-\d{2}$/.test(iso) &&
      Number.isFinite(Date.parse(iso)) &&
      new Date(iso).toISOString().slice(0, 10) === iso,
    "Invalid due date",
  );
  return iso;
}
export function amount(value: string) {
  check(/^-?\d{1,13}(\.\d{1,2})?$/.test(value), "Invalid amount");
  const negative = value.startsWith("-");
  const [whole, fraction = ""] = (negative ? value.slice(1) : value).split(".");
  return (negative ? "-" : "") + whole.replace(/^0+(?=\d)/, "") + "." + fraction.padEnd(2, "0");
}
export function normalize(row: Row) {
  check(
    Number.isInteger(row.row) &&
      row.row > 0 &&
      row.row <= 1048576 &&
      !row.issue,
    "Unsupported cell",
  );
  const r: Row = { row: row.row };
  for (const key of Object.keys(columns) as Field[]) {
    const value = row[key] ?? "";
    check(
      typeof value === "string" &&
        value.length <= 1024 &&
        !/[\r\n\t]/.test(value),
      "Invalid " + columns[key],
    );
    r[key] = value.trim();
  }
  check(r.name && r.name.length <= 150, "Name required");
  r.phone = phone(r.phone!);
  r.opt_in = r.opt_in?.toUpperCase();
  check(
    !r.opt_in || r.opt_in === "YES",
    r.opt_in === "NO" ? "Opted out" : "Expected YES or NO",
  );
  if (r.amount) {
    try { r.amount = amount(r.amount); } catch { /* Keep text for templates that do not require a numeric amount. */ }
  }
  if (r.due_date) r.due_date = date(r.due_date);
  return { ...r, phone: r.phone, name: r.name };
}
export type Slot = {
  id: string;
  type: "text" | "image" | "document" | "url" | "quick_reply";
  part: string;
  index: number;
};
export function slots(t: Template) {
  const list: Slot[] = [];
  const seen = new Set();
  for (const c of t.components) {
    const part = c.type.toLowerCase();
    check(!seen.has(part), "Repeated component");
    seen.add(part);
    if (part === "buttons") {
      check(c.buttons?.length, "Empty buttons");
      c.buttons.forEach((b, index) => {
        const kind = b.type.toLowerCase();
        check(b.text && !b.text.includes("{{"), "Invalid button");
        if (kind === "quick_reply")
          list.push({
            id: "reply." + index,
            type: "quick_reply",
            part: "button",
            index,
          });
        else if (kind === "url") {
          check(
            b.url &&
              /^https:\/\/[^/{}]+\//.test(b.url) &&
              !new URL(b.url).username,
            "Unsupported URL",
          );
          if (/[{}]/.test(b.url)) {
            check(
              /^[^{}]+\{\{1\}\}$/.test(b.url),
              "Only URL suffix {{1}} supported",
            );
            list.push({
              id: "url." + index,
              type: "url",
              part: "button",
              index,
            });
          }
        } else
          check(
            kind === "phone_number" && b.phone_number,
            kind === "payment_request" ? "Payment request buttons are not supported by the configured Fast2SMS integration. Use a supported template or confirm the required API format with Fast2SMS." : "Unsupported button " + kind,
          );
      });
      continue;
    }
    check(["header", "body", "footer"].includes(part), "Unsupported " + part);
    const kind = c.format?.toLowerCase() || "text";
    if (part === "header" && (kind === "image" || kind === "document")) {
      list.push({ part, type: kind, index: 0, id: "header." + kind });
      continue;
    }
    check(kind === "text" && c.text, "Unsupported " + kind);
    const keys = [
      ...new Set([...c.text.matchAll(/\{\{(\d+)\}\}/g)].map((m) => m[1])),
    ].sort((a, b) => +a - +b);
    check(
      !/[{}]/.test(c.text.replace(/\{\{\d+\}\}/g, "")) &&
        (part !== "footer" || !keys.length),
      "Unsupported placeholder",
    );
    keys.forEach((key, index) => {
      check(String(index + 1) === key, "Nonsequential variables");
      list.push({ id: part + "." + key, part, index, type: "text" });
    });
  }
  check(seen.has("body"), "Body unavailable");
  const body = list.filter((f) => f.part === "body").length;
  check(t.variables >= body, "Provider variable count mismatch");
  return list;
}
export function validateMedia(value: string, type: string, hosts: string[]) {
  if (/^private:[\da-f-]{36}\.(pdf|jpg|png)$/.test(value)) {
    check(
      (type === "document") === value.endsWith(".pdf"),
      "Incorrect media type",
    );
    return;
  }
  check(/^https:\/\//.test(value), "HTTPS media required");
  const u = new URL(value);
  check(
    hosts.includes(u.hostname) &&
      !u.username &&
      !u.password &&
      !u.port &&
      !u.search &&
      !u.hash &&
      (type === "image" ? /\.(jpg|jpeg|png)$/i : /\.pdf$/i).test(u.pathname),
    "Use an approved direct image or PDF host",
  );
}
export function validateMap(t: Template, hosts: string[]) {
  const fields = slots(t);
  check(
    t.mappings &&
      typeof t.mappings === "object" &&
      !Array.isArray(t.mappings) &&
      Object.keys(t.mappings).length === fields.length,
    "Review mappings",
  );
  for (const { id, type } of fields) {
    const m = t.mappings[id];
    check(
      m &&
        typeof m === "object" &&
        Object.keys(m).every((key) =>
          ["source", "format", "value"].includes(key),
        ),
      "Choose a mapping for " + id,
    );
    check(
      m.value === undefined ||
        (typeof m.value === "string" &&
          ["constant", "upload", "gpay_no1", "gpay_no2"].includes(m.source)),
      "Unexpected fixed value",
    );
    check(
      (m && Object.hasOwn(columns, m.source)) ||
        m?.source === "constant" ||
        m?.source === "upload" || m?.source === "gpay_no1" || m?.source === "gpay_no2",
      "Map " + id,
    );
    check(
      !m.format ||
        m.format === "plain" ||
        (m.source === "amount" && m.format === "inr") ||
        (m.source === "due_date" && ["indian", "iso"].includes(m.format)),
      "Invalid format",
    );
    if (type === "image" || type === "document") {
      check(
        ["media_url", "constant", "upload"].includes(m.source),
        "Choose media",
      );
      if (m.source !== "media_url") validateMedia(m.value || "", type, hosts);
    } else
      check(
        !["media_url", "upload", "opt_in"].includes(m.source),
        "Invalid source",
      );
    if (["gpay_no1", "gpay_no2"].includes(m.source)) check(type === "text", "GPay numbers require a text variable");
    if (["constant", "upload", "gpay_no1", "gpay_no2"].includes(m.source)) param(m, {}, type, hosts);
  }
  return fields;
}
function param(m: Mapping, r: Partial<Row>, type: string, hosts: string[]) {
  const fixed = ["constant", "upload", "gpay_no1", "gpay_no2"].includes(m.source);
  let value = (fixed ? m.value : r[m.source as Field])?.trim();
  check(
    typeof value === "string" &&
      value &&
      value.length <= 1024 &&
      !/[\r\n\t]|\{\{|\}\}/.test(value),
    "Check " + (columns[m.source as Field] || "constant"),
  );
  if (type === "image" || type === "document") {
    check(
      (m.source === "upload") === value.startsWith("private:"),
      "Invalid media source",
    );
    validateMedia(value, type, hosts);
  }
  if (type === "url")
    check(/^[\w~-][\w.~-]{0,199}$/.test(value), "Unsafe URL suffix");
  if (type === "quick_reply")
    check(new TextEncoder().encode(value).length <= 128, "Reply too long");
  if (m.format === "inr") {
    const normalized = amount(value);
    const negative = normalized.startsWith("-");
    const [whole, fraction] = (negative ? normalized.slice(1) : normalized).split(".");
    value = (negative ? "-" : "") + "₹" + Number(whole).toLocaleString("en-IN") + "." + fraction;
  }
  if (m.format === "indian") value = value.split("-").reverse().join("-");
  return value;
}
export function resolve(
  t: Template,
  r: Row,
  hosts: string[],
  fields = validateMap(t, hosts),
  omitImageFromText = false,
) {
  const params: Record<string, string> = {};
  for (const f of fields)
    params[f.id] = param(t.mappings![f.id], r, f.type, hosts);
  const rendered = t.components
    .map(
      (c) =>
        (omitImageFromText && c.type.toLowerCase() === "header" && c.format?.toLowerCase() === "image") ? "" :
        c.buttons
          ?.map(
            (b, i) =>
              b.text +
              " " +
              (b.url?.replace("{{1}}", () => params["url." + i]) ||
                b.phone_number ||
                params["reply." + i] ||
                ""),
          )
          .join("\n") ||
        c.text?.replace(
          /\{\{(\d+)\}\}/g,
          (_, n) => params[c.type.toLowerCase() + "." + n],
        ) ||
        (params["header." + c.format?.toLowerCase()] || "").split("/").pop(),
    )
    .filter((part) => !omitImageFromText || part !== "")
    .join("\n\n");
  check(!rendered.includes("{{"), "Unresolved parameters");
  check(rendered.length <= 12000, "Message too long");
  return { params, rendered };
}
export function payload(
  t: Template,
  to: string,
  params: Record<string, string>,
) {
  const components: {
    type: string;
    sub_type?: string;
    index?: string;
    parameters: object[];
  }[] = [];
  for (const f of slots(t)) {
    const value = params[f.id];
    check(value, "Missing value");
    if (f.part === "button") {
      components.push({
        type: "button",
        sub_type: f.type,
        index: String(f.index),
        parameters: [{ type: "payload", payload: value }],
      });
    } else {
      let part = components.find((x) => x.type === f.part);
      if (!part) {
        part = { type: f.part, parameters: [] };
        components.push(part);
      }
      part.parameters.push(
        f.type === "text"
          ? { type: "text", text: value }
          : { type: f.type, [f.type]: { link: value } },
      );
    }
  }
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: to.slice(1),
    type: "template",
    template: { name: t.name, language: { code: t.language }, components },
  };
}
export function available(t: Template, config: Config) {
  if (t.sender !== config.sender) return "Other sender";
  if (!config.senders.some((s) => s.id === t.sender && s.connected))
    return "Disconnected";
  if (t.approval !== "APPROVED") return t.approval;
  try {
    slots(t);
  } catch (e) {
    return (e as Error).message;
  }
  if (!t.mappings) return "Review mappings";
  try {
    validateMap(t, config.hosts);
  } catch (e) {
    return (e as Error).message;
  }
  if (!t.active) return "Disabled";
  return "";
}
export const synthetic: Row = {
  row: 2,
  name: "Sample Customer",
  phone: "0000000000",
  amount: "1250.00",
  due_date: "2030-04-15",
  customer_id: "0001",
  button_value: "sample",
  opt_in: "NO",
};
