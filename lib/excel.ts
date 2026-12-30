import type { Worksheet, Cell, Workbook } from "exceljs";
import {
  check,
  columns,
  type Field,
  type Row,
  synthetic,
  normalize,
  resolve,
  validateMap,
  type Template,
} from "./model.ts";

export const cap = Number(process.env.NEXT_PUBLIC_MAX_MB) || 5;
export async function sample() {
  const { Workbook } = (await import("exceljs/dist/exceljs.min.js")).default;
  const book = new Workbook();
  const sheet = book.addWorksheet("Example only");
  sheet.columns = Object.entries(columns).map(([key, header]) => ({
    key,
    header,
    width: 22,
  }));
  sheet.addRow(synthetic);
  sheet.addRow({
    ...synthetic,
    name: "Synthetic Example",
    customer_id: "0002",
    phone: "0000000001",
  });
  sheet.getRow(1).font = { bold: true };
  const url = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()]));
  const link = document.createElement("a");
  link.download = "recipients.xlsx";
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export async function openBook(file: File) {
  check(
    /\.xlsx$/i.test(file.name) && file.size <= cap * 1048576,
    "Choose an .xlsx file up to " + cap + " MB",
  );
  const { Workbook } = (await import("exceljs/dist/exceljs.min.js")).default;
  const book = new Workbook();
  try {
    const bytes = await file.arrayBuffer();
    const view = new DataView(bytes);
    check(view.getUint32(0, true) === 0x04034b50, "Use an Excel workbook");
    let size = 0;
    for (let i = 0; i < bytes.byteLength - 46; i++) {
      if (view.getUint32(i, true) === 0x02014b50) {
        const name = new TextDecoder().decode(
          bytes.slice(i + 46, i + 46 + view.getUint16(i + 28, true)),
        );
        check(
          !/vbaProject|\/externalLinks\/|macroSheets/i.test(name),
          "Remove macros and external connections",
        );
        size += view.getUint32(i + 24, true);
        check(size < 80000000, "Workbook expands beyond limit");
      }
    }
    await book.xlsx.load(bytes, {
      ignoreNodes: [
        "hyperlinks",
        "drawing",
        "legacyDrawing",
        "dataValidations",
        "conditionalFormatting",
        "picture",
        "extLst",
      ],
    });
    check(book.worksheets.length);
    return book;
  } catch {
    throw Error("Cannot open workbook. Use a smaller, unencrypted .xlsx file.");
  }
}
function read(cell: Cell, key?: Field, epoch = false) {
  let v = cell.value;
  if (v && typeof v === "object" && ("formula" in v || "sharedFormula" in v)) {
    check(v.result != null, "Formula without cached value");
    v = v.result;
  }
  if (v == null) return "";
  if (key === "due_date") {
    if (typeof v === "number") {
      check(
        Number.isInteger(v) && v > 0 && (epoch || v !== 60),
        "Invalid date serial",
      );
      v = new Date((v - (epoch ? 24107 : v < 60 ? 25568 : 25569)) * 86400000);
    }
    if (v instanceof Date) {
      check(
        v.getUTCHours() + v.getUTCMinutes() + v.getUTCSeconds() === 0,
        "Expected date only",
      );
      return v.toISOString().slice(0, 10);
    }
  }
  check(
    typeof v === "string" || (typeof v === "number" && key !== "name"),
    "Unsupported cell",
  );
  return String(v).trim();
}
export function parseSheet(sheet: Worksheet, book: Workbook) {
  const headers = new Map<number, Field>();
  const rows: Row[] = [];
  let started = false;
  let unpaid = false;
  sheet.eachRow((line) => {
    if (
      !line.values ||
      !Object.values(line.values).some((v) => v != null && String(v).trim())
    )
      return;
    if (!started) {
      const headings = new Set<string>();
      line.eachCell((cell) => headings.add(read(cell).toLowerCase()));
      unpaid = (headings.has("customer name") || headings.has("user name")) && headings.has("mobile number") && (headings.has("area") || ["balance amount", "expiry date"].every((h) => headings.has(h)));
      line.eachCell((cell, i) => {
        const h = read(cell).toLowerCase();
        if (!h) return;
        const aliases: Record<string, Field> = { "customer id": "customer_id", "customer name": "name", "user name": "name", ...(unpaid ? { "balance amount": "amount", "expiry date": "due_date" } as const : {}) };
        const key = aliases[h] || (["phone", "phone number", "mobile"].includes(h)
          ? "phone"
          : (Object.keys(columns) as Field[]).find(
              (k) => columns[k].toLowerCase() === h,
            ));
        if (!key && unpaid) return;
        check(key, "Unexpected header " + h);
        check(
          !Array.from(headers.values()).includes(key),
          "Duplicate header " + h,
        );
        headers.set(i, key);
      });
      started = true;
      return;
    }
    check(rows.length < 5000, "Over 5,000 rows. Split the workbook first.");
    const row: Row = { row: line.number };
    line.eachCell((cell, i) => {
      const key = headers.get(i);
      try {
        if (!key && unpaid) return;
        check(key, "Missing column heading");
        row[key] = read(cell, key, book.properties.date1904);
      } catch (e) {
        row.issue = (e as Error).message;
      }
    });
    rows.push(row);
  });
  const fields = [...headers.values()];
  check(
    fields.includes("name") && fields.includes("phone"),
    "Name and Mobile Number headers required",
  );
  check(rows.length, "No recipients in worksheet");
  return { rows, fields };
}
export function review(
  rows: Row[],
  template: Template | undefined,
  hosts: string[],
  blocked: Set<string>,
) {
  const seen = new Set<string>();
  const fields = template ? validateMap(template, hosts) : [];
  return rows.map((raw) => {
    try {
      const row = normalize(raw);
      check(!blocked.has(row.phone), "Suppressed");
      if (template) resolve(template, row, hosts, fields);
      check(!seen.has(row.phone), "Duplicate");
      seen.add(row.phone);
      return row as Row;
    } catch (e) {
      return { ...raw, issue: (e as Error).message };
    }
  });
}
