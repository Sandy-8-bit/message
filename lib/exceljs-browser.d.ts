declare module "exceljs/dist/exceljs.min.js" {
  const browser: Pick<typeof import("exceljs"), "Workbook">;
  export default browser;
}
