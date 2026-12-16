# Notes for anyone (or any Claude) changing this app

## Help rule (Leah, Dec 16 2026)
Every new feature or screen updates its in-app help **in the same change**:
- its guide, "?" tips and underlined words in `web/src/help/en.ts` (the only place help text lives; written in plain greenhouse language for people not comfortable with computers);
- a new tab gets an entry in `TAB_GUIDES` in `web/src/main.tsx`; a new pop-up gets `help="…"` on its `<Modal>`;
- keyboard shortcuts go in the guide's keys table, never as hints on the page (no `<kbd>` on screens).

Before merging, both must pass:
```
npm run check        # TypeScript: catches missing guides, tips and words
npm run check-help   # catches key hints on pages, pop-ups without a guide, broken help links
```

## Trays or plugs (Leah, Dec 16 2026)
Every count a person reads or types must say whether it's trays or plugs. Use `<Unit of="trays" />` /
`<Unit of="plugs" />` from `web/src/parts.tsx` (green tag = trays, blue tag = plugs) beside every count
input and in every count column heading; in sentences write the word ("3 trays of 72", never "3 × 72").
Orders, shipping and sales reports work in plugs; floor work (lots, transplanting, tray log, allocating,
inventory) works in trays. Boxes that take plugs also accept trays with a t (`parseQty` in NewOrder.tsx:
"5t") and show the other unit under the box with `<OtherUnit />`.
