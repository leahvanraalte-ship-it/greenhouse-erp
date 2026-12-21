// Shapes of the help text. Every language file (en.ts, later es.ts) must fill in all of these,
// so TypeScript points out anything a translation is missing.
//
// Little marks you can use inside any help sentence:
//   **words**            bold
//   [[term]]             an underlined word that explains itself (the term's own word is shown)
//   [[term|other words]] the same, showing other words
//   [[guide:lots|Lots]]  a link that opens another guide
//   {{Ctrl+F}}           keys to press, drawn as little key caps
// Translators: translate the words, keep the marks and the names inside [[ ]] and {{ }} as they are
// (key names like Ctrl, Enter, Esc stay in English because that's what's printed on the keyboard).

/** Pages and pop-ups that have a guide. */
export type GuideId =
  | "start" | "workbar" | "orders" | "newOrder" | "ship" | "grid" | "millgrove" | "todo" | "allocate" | "lots" | "newLot"
  | "transplant" | "logTrays" | "transplanting" | "leadtimes" | "names" | "fixNames" | "spray" | "sprayProducts" | "locations"
  | "reports" | "seasons" | "closeSeason" | "inventory" | "users" | "backups" | "restore" | "words";

/** Words that can be underlined anywhere in the app. */
export type TermId =
  | "lot" | "lotCode" | "plantCode" | "tray" | "plug" | "size" | "perCell" | "prop" | "allotted" | "covered" | "short" | "spare"
  | "grownFor" | "startBy" | "leadTime" | "grade" | "saleable" | "transplant" | "take" | "workDate" | "job" | "plugSeason"
  | "carryOver" | "closedSeason" | "trayLog" | "millgrove" | "flex" | "seedsPer" | "lotStatus" | "check" | "dateType"
  | "marked" | "combine" | "split" | "history" | "inventory" | "rotation" | "pcp" | "reEntry" | "licensed"
  | "acceptedName" | "otherNames" | "merge" | "role" | "permission" | "overAllotted" | "extras" | "location" | "stockPlants" | "lossReason"
  | "growingInfo" | "ph" | "ec" | "hardiness" | "backup" | "testRestore" | "safetyCopy";

/** Small "?" pop-ups next to a box or heading. */
export type TipId =
  | "ordersSeason" | "ordersGroupBy" | "ordersCoverage" | "ordersStartBy" | "ordersDates" | "ordersQtyTrays" | "ordersDateType"
  | "shipEverything" | "allocateHow" | "allocateFillEarliest" | "allocateAside" | "lotsSearch" | "lotsStatus" | "lotsMarked"
  | "workbar" | "todoWindow" | "todoLists" | "gridHow" | "leadtimesHow" | "namesHow" | "fixNamesHow"
  | "sprayRotation" | "sprayReEntry" | "sprayLicensed" | "sprayRemove" | "reportsRange" | "plugSalesCount"
  | "seasonsHow" | "permissionsLevels" | "newLotRow" | "transplantPart" | "logTraysKinds" | "lossReason" | "growingInfo" | "backupsHow" | "tabsSplit" | "plantCode" | "plantListHow" | "millgroveHow" | "millgroveYear" | "locationsHow";

export type Section = { heading: string; body: string[] };
export type KeyRow = { keys: string; does: string };

export type Guide = {
  title: string;
  /** One or two sentences: what this page is for. */
  intro: string;
  sections: Section[];
  keys?: KeyRow[];
  /** Other guides worth a look. */
  related?: GuideId[];
};

export type HelpText = {
  ui: {
    help: string; helpTitle: string; close: string; search: string; searchPlaceholder: string; noMatches: string;
    keys: string; keysNote: string; seeAlso: string; allGuides: string; moreInGuide: string; whatIsThis: string; backTo: string;
  };
  terms: Record<TermId, { word: string; means: string }>;
  tips: Record<TipId, { text: string; guide?: GuideId }>;
  guides: Record<GuideId, Guide>;
};
