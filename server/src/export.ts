// Excel export: Plug Program grid, Orders and Lots, so the data can always leave the app.
import ExcelJS from "exceljs";
import { buildGrid, floorLots, shortDate, type GridLine } from "../../shared/plugProgram.ts";

type Row = Record<string, any>;

const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const supplier = (code: string | null, month: string | null) =>
  !code ? "" : !month ? code : `${code} · ${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
const numOrNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
/** "2027-03-08" -> a real Excel date (no time zone shift). */
const xlDate = (d: string | null) => (d ? new Date(`${d.slice(0, 10)}T00:00:00Z`) : null);

export async function buildWorkbook(lines: Row[], lots: Row[], internal: Set<string>, millgrove: boolean): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();

  // ---------- Plug Program ----------
  const grid = buildGrid(lines as GridLine[], floorLots(lots as any, internal), { millgrove });
  const ws = wb.addWorksheet("Plug Program", { views: [{ state: "frozen", xSplit: 2, ySplit: 2 }] });
  const head1 = ["Variety", "Size", ...grid.columns.map((c) => c.customer), "Total plugs", "Trays needed", "Trays on floor", "Trays to start"];
  const head2 = ["", "", ...grid.columns.map((c) => shortDate(c.target_date)), "", "", "", ""];
  ws.addRow(head1).font = { bold: true };
  ws.addRow(head2).font = { italic: true };
  grid.columns.forEach((c, i) => {
    if (c.customer_kind === "internal") { ws.getCell(1, i + 3).fill = fill("FFE1F0E5"); ws.getCell(2, i + 3).fill = fill("FFE1F0E5"); }
  });
  for (const g of grid.groups) {
    const gr = ws.addRow([g.genus]);
    gr.font = { bold: true };
    gr.eachCell({ includeEmpty: true }, (c) => { c.fill = fill("FFEEF4EF"); });
    for (const r of g.rows) {
      const vals: (string | number | null)[] = [r.plant, r.size];
      for (const c of grid.columns) {
        const cells = r.cells.get(c.shipment_id);
        vals.push(cells ? cells.reduce((s, x) => s + x.line.qty_plugs, 0) : null);
      }
      vals.push(r.plugs, r.traysNeeded, r.traysOnFloor || null, r.traysToStart);
      const row = ws.addRow(vals);
      if ((r.traysToStart ?? 0) > 0) row.getCell(head1.length).fill = fill("FFFCE8D4");
      grid.columns.forEach((c, i) => {
        const cells = r.cells.get(c.shipment_id);
        if (!cells) return;
        const cell = row.getCell(i + 3);
        if (c.customer_kind === "internal") cell.fill = fill("FFF3F8F4");
        const note = cells.map((x) => [x.line.status && `Status: ${x.line.status}`, x.line.production_notes].filter(Boolean).join(" · ")).filter(Boolean).join("\n");
        if (note) cell.note = note;
      });
    }
  }
  const tot = ws.addRow(["Totals", "", ...grid.columns.map((c) => c.plugs), grid.plugs, grid.traysNeeded, grid.traysOnFloor, grid.traysToStart]);
  tot.font = { bold: true };
  ws.getColumn(1).width = 38;
  ws.getColumn(2).width = 7;
  for (let i = 3; i <= head1.length; i++) { ws.getColumn(i).width = 11; ws.getColumn(i).numFmt = "#,##0.##"; }

  // ---------- Orders ----------
  const wo = wb.addWorksheet("Orders", { views: [{ state: "frozen", ySplit: 1 }] });
  wo.columns = [
    { header: "Customer", key: "customer", width: 22 },
    { header: "Ship target", key: "target_date", width: 12, style: { numFmt: "mmm d, yyyy" } },
    { header: "Date type", key: "date_kind", width: 12 },
    { header: "Plant", key: "plant", width: 38 },
    { header: "Size", key: "size", width: 7 },
    { header: "Prop", key: "prop_method", width: 6 },
    { header: "Plugs", key: "qty_plugs", width: 9 },
    { header: "Trays needed", key: "trays_needed", width: 12 },
    { header: "Plugs allotted", key: "plugs_covered", width: 13 },
    { header: "Status", key: "status", width: 10 },
    { header: "Supplier", key: "supplier", width: 18 },
    { header: "Notes", key: "production_notes", width: 40 },
    { header: "Cancelled", key: "cancelled", width: 10 },
  ];
  for (const l of lines) {
    if (!millgrove && l.customer_kind === "internal") continue;
    wo.addRow({
      ...l, target_date: xlDate(l.target_date), trays_needed: numOrNull(l.trays_needed), plugs_covered: numOrNull(l.plugs_covered),
      supplier: supplier(l.supplier, l.supplier_month), cancelled: l.cancelled ? "Yes" : "",
    });
  }
  wo.getRow(1).font = { bold: true };
  wo.autoFilter = { from: "A1", to: "M1" };

  // ---------- Lots ----------
  const wl = wb.addWorksheet("Lots", { views: [{ state: "frozen", ySplit: 1 }] });
  wl.columns = [
    { header: "Lot", key: "lot_code", width: 16 },
    { header: "Plant", key: "plant", width: 38 },
    { header: "Started", key: "started_on", width: 12, style: { numFmt: "mmm d, yyyy" } },
    { header: "Method", key: "method", width: 10 },
    { header: "Supplier", key: "supplier", width: 18 },
    { header: "Size", key: "initial_size", width: 7 },
    { header: "Trays started", key: "flats", width: 12 },
    { header: "Trays left", key: "trays_remaining", width: 10 },
    { header: "Location", key: "location", width: 10 },
    { header: "Status", key: "status", width: 10 },
    { header: "Saleable", key: "saleable_on", width: 12, style: { numFmt: "mmm d, yyyy" } },
    { header: "Grown for", key: "grown_for", width: 34 },
    { header: "Needs check", key: "needs_check", width: 11 },
    { header: "Notes", key: "notes", width: 40 },
  ];
  for (const t of lots) {
    wl.addRow({
      ...t, started_on: xlDate(t.started_on), saleable_on: xlDate(t.saleable_on), supplier: supplier(t.supplier, t.supplier_month),
      flats: numOrNull(t.flats), trays_remaining: numOrNull(t.trays_remaining), needs_check: t.needs_check ? "Yes" : "",
      grown_for: (t.allocations as Row[]).map((a) => (a.plugs ? `${a.label} (${Number(a.plugs)} plugs)` : a.plants ? `${a.label} (${Number(a.plants)} plants)` : a.trays ? `${a.label} (${Number(a.trays)} trays)` : a.label)).join("; "),
    });
  }
  wl.getRow(1).font = { bold: true };
  wl.autoFilter = { from: "A1", to: "N1" };

  return Buffer.from(await wb.xlsx.writeBuffer());
}
