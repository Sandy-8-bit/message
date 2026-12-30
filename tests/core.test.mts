import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import {
  normalize,
  phone,
  amount,
  date,
  slots,
  validateMap,
  resolve,
  payload,
  synthetic,
  type Template,
} from "../lib/model.ts";
import { parseSheet, openBook, review } from "../lib/excel.ts";
import { catalog, webhook, optOuts, outcome, report } from "../server/fast.ts";

const mobile = "9000000000";
const account = {
  waba_id: "10001",
  phone_number_id: "1234567",
  number: "910000000000",
  connection_status: "CONNECTED",
};
const template = {
  template_id: "99999999999999999999",
  message_id: 888,
  phone_number_id: account.phone_number_id,
  template_name: "fixture",
  category: "UTILITY",
  status: "Approved",
  language: "en_IN",
  var_count: 2,
  components: [
    { type: "HEADER", format: "DOCUMENT" },
    { type: "BODY", text: "Hello {{1}} {{1}}, {{2}}" },
    { type: "FOOTER", text: "Test only" },
    {
      type: "BUTTONS",
      buttons: [
        { type: "URL", text: "Open", url: "https://example.org/i/{{1}}" },
        { type: "QUICK_REPLY", text: "Reply" },
        { type: "PHONE_NUMBER", text: "Call", phone_number: "+910000000000" },
      ],
    },
  ],
};
const numbers = { success: true, data: [account] };
const details = {
  success: true,
  data: [{ ...account, templates: [template] }],
};
const t = {
  ...catalog(numbers, details).templates[0],
  id: "template",
  synced_at: "",
  label: "",
  active: true,
  mappings: {
    "header.document": { source: "media_url" },
    "body.1": { source: "name" },
    "body.2": { source: "amount", format: "inr" },
    "url.0": { source: "customer_id" },
    "reply.1": { source: "button_value" },
  },
} as Template;
test("GPay sources resolve as saved template text variables", () => {
  for (const source of ["gpay_no1", "gpay_no2"] as const) {
    const configured = { ...t, components: [{ type: "BODY", text: "Pay {{1}}" }], variables: 1, mappings: { "body.1": { source, value: "+919000000000" } } };
    const result = resolve(configured, { ...synthetic, phone: mobile }, []);
    assert.equal(result.params["body.1"], "+919000000000");
    assert.equal(validateMap(configured, []).some((slot) => slot.id === "body.1"), true);
  }
});
test("message preview can omit an image reference from displayed text", () => {
  const image = "private:00000000-0000-0000-0000-000000000000.jpg";
  const configured = { ...t, components: [{type: "HEADER", format: "IMAGE"}, {type: "BODY", text: "Hello {{1}}"}], variables: 1, mappings: {"header.image": {source: "upload" as const, value: image}, "body.1": {source: "name" as const}} };
  const result = resolve(configured, { ...synthetic, phone: mobile }, [], undefined, true);
  assert.equal(result.params["header.image"], image);
  assert.equal(result.rendered, `Hello ${synthetic.name}`);
  assert.match(resolve(configured, { ...synthetic, phone: mobile }, []).rendered, /private:/);
});
test("Fast2SMS sender numbers accept one leading plus, while IDs stay numeric", () => {
  const changed = (number: string) => ({
    ...numbers,
    data: [{ ...account, number }],
  });
  const expected = catalog(numbers, details);
  assert.deepEqual(catalog(changed("+" + account.number), details), expected);
  assert.throws(() => catalog(changed("++" + account.number), details));
  assert.throws(() =>
    catalog({ ...numbers, data: [{ ...account, phone_number_id: "+1" }] }, details),
  );
});

test("Validation, consent, fixed-point money and dates", () => {
  for (const n of [mobile, "91" + mobile, "+91" + mobile])
    assert.equal(phone(n), "+91" + mobile);
  for (const n of [
    "0000000000",
    "091" + mobile,
    "+91 " + mobile,
    "5" + mobile.slice(1),
    "1e9",
    "++91" + mobile,
  ])
    assert.throws(() => phone(n));
  assert.throws(() => normalize(synthetic));
  assert.throws(() => normalize({ ...synthetic, phone: mobile }));
  assert.equal(amount("0001.2"), "1.20");
  assert.equal(amount("-20"), "-20.00");
  for (const v of ["1.222", "1e3", ",5"]) assert.throws(() => amount(v));
  assert.equal(date("29-02-2024"), "2024-02-29");
  assert.throws(() => date("2023-02-29"));
});
test("service messages accept negative or nonnumeric amounts and validate currency formatting", () => {
  const service = { ...t, components: [{ type: "BODY", text: "Hello {{1}}" }], variables: 1, mappings: { "body.1": { source: "name" as const } } };
  const currency = { ...service, mappings: { "body.1": { source: "amount" as const, format: "inr" as const } } };
  const plain = { ...service, mappings: { "body.1": { source: "amount" as const } } };
  for (const value of ["-20", "not available"]) {
    const row = { row: 2, name: "Example", phone: mobile, amount: value };
    assert.equal(review([row], service, [], new Set())[0].issue, undefined);
    assert.equal(review([row], plain, [], new Set())[0].issue, undefined);
  }
  assert.equal(resolve(currency, normalize({ row: 2, name: "Example", phone: mobile, amount: "-20" }), []).params["body.1"], "-₹20.00");
  assert.equal(review([{ row: 2, name: "Example", phone: mobile, amount: "not available" }], currency, [], new Set())[0].issue, "Invalid amount");
});
test("Real ExcelJS workbook round-trip, 5000 rows, formulas, duplicates, blocked numbers and overflow", async () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Test");
  sheet.addRow([
    " NAME ",
    "Phone Number",
    "Amount",
    "Due Date",
    "Customer ID",
    "Opt In",
  ]);
  for (let i = 0; i < 5000; i++)
    sheet.addRow(["Fixture", 9000000000 + i, 123.45, 45292, "0001", "YES"]);
  const buffer = await book.xlsx.writeBuffer();
  const wb = await openBook(new File([buffer], "test.xlsx"));
  const rows = parseSheet(wb.worksheets[0], wb).rows;
  const result = review(rows, undefined, [], new Set());
  assert.equal(result.filter((r) => !r.issue).length, 5000);
  assert.equal(result[4999].row, 5001);
  assert.equal(result[0].customer_id, "0001");
  assert.equal(result[0].due_date, "2024-01-01");
  sheet.addRow(["Too many", mobile]);
  assert.throws(() => parseSheet(sheet, book));
  const small = book.addWorksheet("2");
  small.addRow(["Name", "Mobile"]);
  small.addRow(["A", { formula: "1+2" }]);
  small.addRow([]);
  small.addRow(["B", { formula: "1+2", result: 9000000000 }]);
  small.addRow(["C", "+919000000000"]);
  const parsed = parseSheet(small, book);
  const checked = review(parsed.rows, undefined, [], new Set());
  assert.ok(checked[0].issue);
  assert.equal(checked[1].row, 4);
  assert.equal(checked[1].issue, undefined);
  assert.equal(checked[2].issue, "Duplicate");
  assert.equal(
    review(parsed.rows, undefined, [], new Set(["+919000000000"]))[1].issue,
    "Suppressed",
  );
  await assert.rejects(openBook(new File(["bad"], "bad.xlsx")));
});
test("Component validation, formatting and exact button positions", () => {
  assert.equal(t.meta, template.template_id);
  assert.throws(() => catalog(numbers, { ...details, next: "page" }));
  assert.throws(() => catalog(numbers, { success: true, data: [] }));
  assert.throws(() =>
    slots({ ...t, components: [{ type: "HEADER", format: "VIDEO" }] }),
  );
  assert.throws(() => validateMap({ ...t, mappings: {} }, []));
  const row = normalize({
    ...synthetic,
    phone: mobile,
    opt_in: "YES",
    media_url: "https://assets.example.org/test.pdf",
  });
  const hosts = ["assets.example.org"];
  assert.throws(() => resolve(t, row, []));
  assert.throws(() =>
    resolve(t, { ...row, customer_id: "https://bad.example" }, hosts),
  );
  const value = resolve(t, row, hosts);
  assert.match(value.rendered, /Sample Customer Sample Customer/);
  assert.match(value.rendered, /1,250.00/);
  const data = payload(t, row.phone, value.params);
  assert.equal(data.to, "91" + mobile);
  assert.deepEqual(
    data.template.components.map((c) => [
      c.type,
      c.index,
      c.sub_type,
      c.parameters.length,
    ]),
    [
      ["header", undefined, undefined, 1],
      ["body", undefined, undefined, 2],
      ["button", "0", "url", 1],
      ["button", "1", "quick_reply", 1],
    ],
  );
});
test("Provider outcomes distinguish rejection from ambiguous HTTP success", () => {
  const response = { status: 200, delay: 0, data: {} };
  assert.equal(outcome(response, 1).state, "unknown");
  assert.equal(
    outcome({ ...response, status: 503, data: { success: false } }, 1).state,
    "unknown",
  );
  const rejected = outcome(
    { status: 429, delay: 98, data: { success: false } },
    2,
  );
  assert.equal(rejected.state, "rejected");
  assert.equal(rejected.delay, 98);
  const ok = outcome(
    {
      ...response,
      data: {
        messaging_product: "whatsapp",
        messages: [{ id: "wamid.one" }],
        request_id: "a",
      },
    },
    1,
  );
  assert.equal(ok.request, "a");
  assert.equal(ok.wamid, "wamid.one");
  assert.equal(ok.state, "accepted");
});
test("Callbacks and authenticated reports correlate the same recipient", () => {
  const data = {
    object: "whatsapp_business_account",
    entry: [
      {
        id: account.waba_id,
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: account,
              statuses: [
                {
                  id: "wamid.one",
                  timestamp: "1700000000",
                  status: "delivered",
                  recipient_id: "91" + mobile,
                },
              ],
            },
          },
        ],
      },
    ],
  };
  assert.deepEqual(webhook(data), webhook(data));
  const inbound = {
    object: data.object,
    entry: [
      {
        id: account.waba_id,
        changes: [
          {
            field: "messages",
            value: {
              metadata: account,
              messaging_product: "whatsapp",
              messages: [
                { type: "text", from: "91" + mobile, text: { body: " STOP " } },
              ],
            },
          },
        ],
      },
    ],
  };
  assert.deepEqual(webhook(inbound), []);
  assert.deepEqual(optOuts(inbound), [
    {
      waba: account.waba_id,
      sender: account.phone_number_id,
      phone: "+91" + mobile,
    },
  ]);
  assert.equal(webhook(data)[0].phone, "+91" + mobile);
  assert.throws(() => webhook({}));
  const job = {
    sender: account.phone_number_id,
    phone: "+91" + mobile,
    request: "a",
    wamid: "wamid.one",
  };
  const response = {
    success: true,
    data: [
      {
        request_id: "wamid.one",
        fast2sms_request_id: "a",
        recipient_id: "91" + mobile,
        phone_number_id: job.sender,
        status: "accepted",
        timestamp: null,
      },
    ],
  };
  assert.equal(report(response, job, account.waba_id)[0].time, undefined);
  assert.throws(() =>
    report(response, { ...job, sender: "1" }, account.waba_id),
  );
});

test("unpaid-list columns map to recipient fields", () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Unpaid");
  sheet.addRow(["Customer Name", "STB No / User ID", "CAN / CAF ID", "Mobile Number", "Plan Amount", "Balance Amount", "Expiry Date"]);
  sheet.addRow(["Example", "0012", "ignored", "+919000000000", 500, 250, "Jan 9, 2024"]);
  const parsed = parseSheet(sheet, book);
  const row = review(parsed.rows, undefined, [], new Set())[0];
  assert.equal(row.name, "Example");
  assert.equal(row.customer_id, "0012");
  assert.equal(row.amount, "250.00");
  assert.equal(row.due_date, "2024-01-09");
  assert.equal(row.issue, undefined);
  assert.throws(() => date("Feb 30, 2024"));
});

test("STB No / User ID is available from a standard workbook", () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Recipients");
  sheet.addRow(["Name", "Mobile Number", "STB No / User ID"]);
  sheet.addRow(["Example", "+919000000000", "0012"]);
  const parsed = parseSheet(sheet, book);
  const row = review(parsed.rows, undefined, [], new Set())[0];
  assert.equal(row.customer_id, "0012");
  assert.equal(row.issue, undefined);
});

test("customer lists preserve areas and ignore other export columns", () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Customers");
  sheet.addRow(["Customer Name", "Mobile Number", "Area", "Account Status"]);
  sheet.addRow(["Example", "+919000000000", "North", "Active"]);
  const parsed = parseSheet(sheet, book);
  assert.ok(parsed.fields.includes("area"));
  const row = review(parsed.rows, undefined, [], new Set())[0];
  assert.equal(row.area, "North");
  assert.equal(row.issue, undefined);
});

test("customer list export recognizes User Name and Area", () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Customers");
  sheet.addRow(["User Name", "STB No / User ID", "CAN / CAF ID", "MSO / ISP", "PP User ID", "CIN", "Mobile Number", "Address", "Area", "Balance Amount", "Discount Amount", "Created Date/Time", "Status"]);
  sheet.addRow(["Example", "0012", "", "", "", "", "+919000000000", "", "North", -20, 0, "", "Active"]);
  const parsed = parseSheet(sheet, book);
  const row = review(parsed.rows, undefined, [], new Set())[0];
  assert.equal(row.name, "Example");
  assert.equal(row.area, "North");
  assert.equal(row.amount, "-20.00");
  assert.equal(row.issue, undefined);
});
