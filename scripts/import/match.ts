// Links imported lots to specific order lines.
//
// Master Records only says which customer a lot is for. For each such lot we look
// at that customer's orders for the same plant, earliest ship date first:
//   - same plant, same tray size or a bigger-cell size it will be upsized to (128s for
//     a 72 order): the lot's plugs fill those lines in date order. Trays beyond what
//     the orders need stay with the customer as extras.
//   - same plant, smaller-cell order than the lot (38s lot, 72 order): linked to the
//     earliest line, flagged to check.
//   - no order for that plant: left with the customer, flagged to check.
//   - several customers named on one lot: left alone, flagged to split by hand.
// Lots for Millgrove, "Orders" and "Stock" are left as they are.
// Only allocations still exactly as imported are touched, so running it again is safe.

type Db = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> };

const IMPORTED = "Imported from Master Records: intended customer";
const BY = "Auto-match";

export async function matchLots(db: Db): Promise<string> {
  const { rows: allocs } = await db.query(
    `SELECT a.id, a.lot_id, a.customer_id, c.name AS customer, t.lot_code, t.plant_id, t.initial_size, t.upsize_size,
            -- "Trays left" is mostly 0 in Master Records while lots are still growing,
            -- so use trays started (or upsized) unless a real count was recorded.
            NULLIF(COALESCE(NULLIF(t.trays_remaining, 0), CASE WHEN t.upsize_size IS NOT NULL THEN t.upsize_flats END, t.flats), 0) AS trays,
            (SELECT COUNT(*) FROM allocations a2 JOIN customers c2 ON c2.id = a2.customer_id
              WHERE a2.lot_id = a.lot_id AND c2.kind = 'customer') AS n_customers
       FROM allocations a
       JOIN customers c ON c.id = a.customer_id
       JOIN lots t ON t.id = a.lot_id
      WHERE c.kind = 'customer' AND a.order_line_id IS NULL AND a.trays IS NULL AND a.notes = $1
        AND t.status IN ('growing', 'saleable')
      ORDER BY t.started_on, t.id`,
    [IMPORTED],
  );

  // Trays each line still needs, updated as lots are linked.
  const { rows: lines } = await db.query(
    `SELECT l.id, s.customer_id, l.plant_id, l.size, s.target_date,
            CASE WHEN l.size ~ '^[0-9]+$' THEN l.qty_plugs::numeric / l.size::int END
              - COALESCE((SELECT SUM(a.trays) FROM allocations a WHERE a.order_line_id = l.id), 0) AS open
       FROM order_lines l JOIN shipments s ON s.id = l.shipment_id
      WHERE NOT l.cancelled
      ORDER BY s.target_date, l.id`,
  );
  for (const l of lines) l.open = l.open === null ? null : Math.max(0, Number(l.open));

  let exact = 0, partial = 0, sizeDiff = 0, noOrder = 0, noOrders = 0;
  const several = new Set<number>();
  const flag = async (lotId: number, reason: string) => {
    await db.query(
      `UPDATE lots SET needs_check = TRUE,
              check_reason = CASE WHEN check_reason IS NULL THEN $2 WHEN position($2 in check_reason) > 0 THEN check_reason ELSE check_reason || '; ' || $2 END
        WHERE id = $1`,
      [lotId, reason],
    );
  };
  const link = async (a: any, lineId: number, trays: number | null) => {
    const { rows } = await db.query(
      "INSERT INTO allocations (lot_id, order_line_id, trays, notes, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [a.lot_id, lineId, trays, `Auto-matched from ${a.customer}`, BY],
    );
    await db.query(
      "INSERT INTO change_log (changed_by, entity, entity_id, field, old_value, new_value, reason) VALUES ($1,'lot',$2,'grown for',$3,$4,$5)",
      [BY, a.lot_id, a.customer, `order line ${lineId}${trays === null ? "" : ` (${trays} trays)`}`, "Linked to the customer's order for the same plant"],
    );
    return rows[0].id;
  };

  const customersWithOrders = new Set(lines.map((l) => l.customer_id));

  for (const a of allocs) {
    if (Number(a.n_customers) > 1) {
      several.add(a.lot_id);
      await flag(a.lot_id, "Several customers named: split the trays with Grown for");
      continue;
    }
    if (!customersWithOrders.has(a.customer_id)) { noOrders++; continue; } // e.g. Wild by Design: orders kept elsewhere
    const samePlant = lines.filter((l) => l.customer_id === a.customer_id && l.plant_id === a.plant_id);
    const size = a.upsize_size ?? a.initial_size;
    const lotCells = /^\d+$/.test(size ?? "") ? Number(size) : null;
    // A lot can fill orders in its own tray size, or in a bigger-cell size once it's
    // upsized (128s become 72s or 38s). Trays are converted through plug counts.
    const fits = samePlant.filter((l) => lotCells !== null && /^\d+$/.test(l.size) && Number(l.size) <= lotCells);

    if (fits.length) {
      const trays = a.trays === null ? null : Number(a.trays);
      if (trays === null) {
        const line = fits.find((l) => (l.open ?? 0) > 0) ?? fits[0];
        await link(a, line.id, null);
        await flag(a.lot_id, "Tray count unknown");
      } else {
        let plugsLeft = trays * lotCells!;
        for (const line of fits) {
          if (plugsLeft <= 0.5) break;
          const cells = Number(line.size);
          const take = Math.min(plugsLeft / cells, line.open ?? 0);
          if (take <= 0.005) continue;
          await link(a, line.id, Math.round(take * 100) / 100);
          line.open -= take;
          plugsLeft -= take * cells;
        }
        const leftTrays = Math.round((plugsLeft / lotCells!) * 100) / 100;
        if (leftTrays > 0.005 && leftTrays < trays) {
          // Some trays went to orders; the rest stay with the customer as extras.
          await db.query("UPDATE allocations SET trays = $2, notes = 'Extras beyond the orders (auto-match)' WHERE id = $1", [a.id, leftTrays]);
          partial++; exact++;
          continue;
        }
        if (leftTrays > 0.005) {
          // The orders were already covered by earlier lots: link to the earliest anyway so it shows.
          const line = fits[0];
          await link(a, line.id, Math.round((trays * lotCells!) / Number(line.size) * 100) / 100);
          await flag(a.lot_id, "More trays than the orders need");
        }
      }
      await db.query("DELETE FROM allocations WHERE id = $1", [a.id]);
      exact++;
    } else if (samePlant.length) {
      const line = samePlant.find((l) => (l.open ?? 0) > 0) ?? samePlant[0];
      await link(a, line.id, null);
      await db.query("DELETE FROM allocations WHERE id = $1", [a.id]);
      await flag(a.lot_id, `Lot is in ${size ?? "?"}s but the order is for ${line.size}s: check which order it's for`);
      sizeDiff++;
    } else {
      await flag(a.lot_id, `No ${a.customer} order for this plant`);
      noOrder++;
    }
  }

  return [
    `Linking lots to orders: ${allocs.length} lot-customer links to review.`,
    `  ${exact} linked to that customer's orders for the same plant, in the same tray size or one it will be upsized to (${partial} of them with extra trays left over for the customer).`,
    `  ${sizeDiff} linked to an order for the same plant in a smaller-cell size than the lot, flagged to check.`,
    `  ${noOrder} have no order for that plant, flagged to check.`,
    `  ${several.size} name several customers, flagged so you can split the trays.`,
    `  ${noOrders} are for customers with no orders in the app (left as they are).`,
  ].join("\n");
}
