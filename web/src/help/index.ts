// Which language the help is shown in. Only English for now.
// To add Spanish: copy en.ts to es.ts, translate the words (keep the marks), import it here,
// add it to LANGUAGES, and let each person pick it (e.g. a "Language" choice in their menu).
import { en } from "./en.ts";
import type { HelpText } from "./types.ts";

export const LANGUAGES: Record<string, HelpText> = { en };
let current = "en";

export function setHelpLanguage(code: string) { if (LANGUAGES[code]) current = code; }
export function helpText(): HelpText { return LANGUAGES[current] ?? en; }
export type { GuideId, TermId, TipId } from "./types.ts";
