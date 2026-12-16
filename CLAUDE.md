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
