// npm run check-help: makes sure the in-app help keeps up with the screens.
// Fails (exit 1) when:
//   - a help sentence points at a word or guide that doesn't exist ([[term]], [[guide:id]])
//   - a page still shows keyboard hints (<kbd>) instead of keeping them in its guide
//   - a pop-up (<Modal>) has no guide (help="...")
// Missing guides for tabs, tips and words are already caught by `npm run check` (TypeScript),
// because every id is typed in web/src/help/types.ts.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { LANGUAGES } from "../web/src/help/index.ts";
import type { GuideId, HelpText, TermId } from "../web/src/help/types.ts";

const problems: string[] = [];

// 1. Marks inside the help text.
for (const [lang, t] of Object.entries(LANGUAGES) as [string, HelpText][]) {
  const sentences: [string, string][] = [];
  for (const [id, g] of Object.entries(t.guides)) {
    sentences.push([`${lang} guide ${id} intro`, g.intro]);
    for (const s of g.sections) for (const b of s.body) sentences.push([`${lang} guide ${id} "${s.heading}"`, b]);
  }
  for (const [id, tip] of Object.entries(t.tips)) sentences.push([`${lang} tip ${id}`, tip.text]);
  for (const [where, text] of sentences) {
    for (const m of text.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)) {
      const ref = m[1];
      if (ref.startsWith("guide:")) { if (!(ref.slice(6) in t.guides)) problems.push(`${where}: no guide "${ref.slice(6)}"`); }
      else if (!(ref in t.terms)) problems.push(`${where}: no word "${ref}" in terms`);
    }
    if ((text.match(/\*\*/g) ?? []).length % 2) problems.push(`${where}: a ** bold mark isn't closed`);
  }
  for (const id of Object.keys(t.guides) as GuideId[]) if (!t.guides[id].title || !t.guides[id].intro) problems.push(`${lang} guide ${id}: needs a title and intro`);
  for (const id of Object.keys(t.terms) as TermId[]) if (!t.terms[id].means) problems.push(`${lang} word ${id}: needs an explanation`);
}

// 2 and 3. The screens themselves.
const dir = "web/src";
for (const f of readdirSync(dir).filter((n) => n.endsWith(".tsx"))) {
  const src = readFileSync(join(dir, f), "utf8");
  src.split("\n").forEach((line, i) => {
    if (/<kbd>/.test(line)) problems.push(`${f}:${i + 1}: keyboard hint on the page; put it in the page's guide (web/src/help/en.ts) instead`);
    if (/<Modal\b/.test(line) && !/\bhelp=/.test(line) && !/function Modal|import/.test(line)) {
      problems.push(`${f}:${i + 1}: pop-up without a guide; add help="…" (and a guide in web/src/help/en.ts if it needs its own)`);
    }
  });
}

if (problems.length) {
  console.error(`Help needs updating (${problems.length}):\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log("Help is up to date.");
