// All the app's help, in English. This is the ONLY place help words live, so it can be
// checked, kept up to date and translated (copy this file to es.ts and translate the words).
// See types.ts for the little marks (**bold**, [[term]], {{keys}}).
//
// When you add or change a screen: update its guide here in the same change.
// `npm run check-help` fails if a tab has no guide or a [[term]] / tip is missing.
import type { HelpText } from "./types.ts";

export const en: HelpText = {
  ui: {
    help: "Help",
    helpTitle: "Help for this page (F1 or ?)",
    close: "Close",
    search: "Search help",
    searchPlaceholder: "Type a word, e.g. transplant, ship, password",
    noMatches: "Nothing in the help matches that yet. Ask Leah, and it can be added.",
    keys: "Keyboard keys",
    keysNote: "You never have to use these: everything can be done with the mouse too. They're for speed once you know the page.",
    seeAlso: "See also",
    allGuides: "All guides",
    moreInGuide: "More in the guide",
    whatIsThis: "What is this?",
    backTo: "Back",
  },

  // ---------------------------------------------------------------------------------------------
  // Words. Shown when someone points at or taps an underlined word, and listed in "Words we use".
  terms: {
    lot: { word: "lot", means: "One batch of plants started together: the same variety, started on the same day, the same way (seed, cuttings or split). Every lot gets its own lot code and tag." },
    lotCode: { word: "lot code", means: "The lot's name on its tag, like ECHIMA-26-007: the [[plantCode|plant code]], the year it was started, and a number for that plant and year. It's printed on the tag with a QR code. Type it anywhere to find the lot. Lots made before Dec 2026 keep their old codes, like L-0123." },
    plantCode: { word: "plant code", means: "A short code for a plant, built like our SKUs but without the size: 4 letters of the genus, then letters of the cultivar (or the species if there's no cultivar). ECHIMA = Echinacea- Magnus, ACHIMI = Achillea millefolium. Each plant has its own, and it starts every new lot code." },
    tray: { word: "tray", means: "One plug tray (flat). Half and quarter trays are fine: 1.5 or 0.25." },
    plug: { word: "plug", means: "One cell of a plug tray, the unit customers order. A 72 tray holds 72 plugs." },
    size: { word: "size", means: "The tray size, named by how many cells it has: 288, 128, 72, 50, 38, 32, 24, 18. FLEX means Millgrove takes any size." },
    perCell: { word: "per cell", means: "How many seeds or cuttings go in each cell, e.g. 2/cell. It comes from the #/ column of the Plant List." },
    prop: { word: "prop code", means: "How a plant is started: s = seed, c = cuttings, b = both (seed or cuttings, you choose), sp = split." },
    allotted: { word: "allotted", means: "Trays of a lot set aside for an order. You allot them on the Allocate screen or with \"Grown for\" on a lot." },
    covered: { word: "covered", means: "An order line with enough plugs allotted (or already shipped) to fill it." },
    short: { word: "short", means: "An order line that doesn't have enough plugs allotted yet. The number tells you how many are missing." },
    spare: { word: "spare", means: "Trays of a lot not allotted to any order yet. Spare trays can be given to an order that's short." },
    grownFor: { word: "grown for", means: "Which orders or customers a lot's trays are allotted to." },
    startBy: { word: "start by", means: "The last day you can start (seed, stick or split) and still have the plugs saleable by the ship date. It comes from your own lead time history." },
    leadTime: { word: "lead time", means: "How many weeks from starting a lot to it being saleable. The app learns it from past lots, by plant, method, size and start month." },
    grade: { word: "grade", means: "How much history a lead time is based on. A = lots of records for this exact plant, E = only a rough guess from similar plants. F = not enough to say." },
    saleable: { word: "saleable", means: "Ready to ship: rooted and good enough to sell." },
    transplant: { word: "transplant", means: "Moving plugs up into a bigger size, e.g. seeded in 128s, moved up into 38s for the order." },
    take: { word: "expected take", means: "The share of seeds expected to come up (germination), e.g. 90%. The app allows for it when working out how many plugs a seed tray will give." },
    workDate: { word: "work date", means: "The day you're entering work for. It's today unless you change it, for example to enter last week's paper tags." },
    job: { word: "job", means: "What you're doing right now: Everything (normal), Seeding, Sticking cuttings or Transplanting. Picking a job opens the quickest screen for it." },
    plugSeason: { word: "plug season", means: "December 1 to November 30. Reports, rankings and the Orders season picker use it." },
    carryOver: { word: "carries over", means: "Unfinished orders, lots with trays and planned to-dos move into the next plug season by themselves, so delayed jobs aren't lost." },
    closedSeason: { word: "closed season", means: "A plug season that has been counted and closed. Its finished records can be looked at but not changed. A closed season can be reopened." },
    trayLog: { word: "tray log", means: "The dated list of what happened to a lot's trays: shipped, dumped, potted up, moved, counted. It keeps \"Trays left\" right." },
    millgrove: { word: "Millgrove", means: "Our own retail side. Millgrove orders are internal: they show on Orders (you can hide them) and are flexible on tray size." },
    flex: { word: "FLEX", means: "Millgrove's size: any tray size is fine, but the seeds or cuttings per plug still matter." },
    seedsPer: { word: "#/", means: "The Plant List column that says how many seeds or cuttings go in each cell or plug for this plant, e.g. 2per." },
    lotStatus: { word: "status", means: "Where a lot is at: growing, saleable, shipped, dumped, potted up or closed. \"On the floor\" means growing or saleable." },
    check: { word: "check", means: "A yellow flag on something the app wasn't sure about (often from the old spreadsheets). Point at it to see why. Fix it with Update." },
    dateType: { word: "date type", means: "How firm a ship date is: Fixed (that day), Window (around then, say the range in the note), After last frost, or Not set." },
    marked: { word: "marked", means: "Lots ticked so you can change several at once (dump, pot up, move, status)." },
    combine: { word: "combine", means: "Putting trays from several lots of the same variety into one transplant job. They become one lot." },
    split: { word: "split off", means: "When only part of a lot is transplanted, the moved trays become a new lot and the rest stay in the old one." },
    history: { word: "history", means: "Every change to a record: who, when, the old and new value, and why." },
    inventory: { word: "inventory count", means: "Walking the floor and counting the trays left in each lot. The app corrects each lot to your count and shows the differences." },
    rotation: { word: "rotation group", means: "The chemical group of a pesticide (the number on the label). Using the same group again and again lets pests build resistance, so the app warns you." },
    pcp: { word: "PCP#", means: "The product's registration number from the label (Pest Control Products number)." },
    reEntry: { word: "re-entry", means: "How many hours after a spray before people can go back into the area without protection. It's on the label." },
    licensed: { word: "licensed", means: "Holds a pesticide applicator licence. Every spray needs a licensed person, either spraying or with the person who sprayed." },
    acceptedName: { word: "accepted name", means: "The one correct name for a plant, written \"Genus species- Cultivar\" (e.g. Echinacea purpurea- White Swan)." },
    otherNames: { word: "other names", means: "Former names, old spellings and synonyms. Any of them still finds the plant." },
    merge: { word: "merge", means: "Joining two records that are really the same plant. Everything moves onto the one you keep, and the other name becomes one of its other names." },
    role: { word: "role", means: "A person's kind of job in the app: Administrator, Owner, Grower, Sales or Staff. The role decides what they can see and change." },
    permission: { word: "permission", means: "Whether a role can change something (Edit), only look at it (View), or not see it at all (None)." },
    overAllotted: { word: "over-allotted", means: "More trays given to orders than the lot has (or is expected to give). Lower one of the numbers on Allocate, or fix the lot's trays." },
    extras: { word: "extras", means: "Trays grown on purpose beyond what's ordered, for safety or for later sale." },
    growingInfo: { word: "growing info", means: "What a plant likes while it grows: pH and EC ranges, day and night temperatures, light, hardiness zones and notes. Filled in per plant on the Plant names tab." },
    ph: { word: "pH", means: "How acid or alkaline the growing mix or water is. Below 7 is acid, above 7 is alkaline. Most perennials like about 5.8 to 6.5." },
    ec: { word: "EC", means: "Electrical conductivity: how much fertilizer salt is in the mix or water, in mS/cm. Higher means more feed; too high burns roots." },
    hardiness: { word: "hardiness zone", means: "The coldest and warmest climate zones where the plant survives winter outdoors (e.g. 3 to 8). Use the same zone system as on your plant tags." },
    stockPlants: { word: "stock plants", means: "Plugs kept to grow on as mother plants (for cuttings or divisions). They leave plug inventory." },
    backup: { word: "backup", means: "A full copy of everything in the app (orders, lots, spray records, people) saved as one file. The app makes one every night and keeps 30 days of them." },
    testRestore: { word: "test", means: "Testing a backup copy loads it into a throw-away database and counts what's inside. It proves the copy would really work, and it never changes the app's data." },
    safetyCopy: { word: "safety copy", means: "A backup the app makes by itself just before a restore, so the restore can be undone by restoring the safety copy." },
    lossReason: { word: "loss reason", means: "Why trays were dumped: disease, pest damage, heat or cold damage, didn't root or germinate, cleanup cull, or other (with a note). It's kept with the tray log so losses can be added up by cause later." },
    location: { word: "location", means: "Where a lot sits: a house, a bench or a range like R12. It's recorded when the lot is started and when it's moved. The list of places is on the Locations page." },
  },

  // ---------------------------------------------------------------------------------------------
  // Small "?" pop-ups. Keep each one short: two or three sentences.
  tips: {
    locationsHow: { text: "The one list of places that lots and spray records pick from. Rename a place here and the new name shows everywhere. A place you no longer use can be **switched off**: it leaves the pick lists but stays on old records.", guide: "locations" },
    ordersSeason: { text: "Which [[plugSeason]] to show (Dec 1 to Nov 30). Unfinished orders from earlier seasons [[carryOver|carry over]] and show a \"from 2025-26\" tag.", guide: "orders" },
    ordersGroupBy: { text: "**Customer and ship date** shows each shipment with its lines, the way a packing list reads. **Variety** shows every order for one plant together, handy for planning a crop.", guide: "orders" },
    ordersCoverage: { text: "Whether lots on the floor are [[allotted]] to fill each line: **Covered**, **Short** or **Not started**.", guide: "orders" },
    ordersStartBy: { text: "Only lines not yet covered. Shows the ones whose [[startBy|start by]] date is overdue, this week, or coming up.", guide: "leadtimes" },
    ordersDates: { text: "Only orders shipping between these two dates. Leave one blank for \"from\" or \"until\". **All dates** clears both.", guide: "orders" },
    ordersQtyTrays: { text: "Type plugs (360) or trays: **5t** means 5 trays of the line's size.", guide: "newOrder" },
    ordersDateType: { text: "Type **f** Fixed, **w** Window, **a** After last frost or **n** Not set. For a window, say the range in the note.", guide: "newOrder" },
    shipEverything: { text: "Ticked: every line is filled in with what's left to ship. Just change the few that went out short (0 for a line that didn't go). Unticked: type only the lines that went.", guide: "ship" },
    allocateHow: { text: "Each column is a lot, each row an order (earliest first). Type how many trays of that lot go to that order. The lot's \"left\" number at the top updates as you type.", guide: "allocate" },
    allocateFillEarliest: { text: "Gives this lot's spare trays to the earliest orders that are short, in ship date order. Point at the button first to see what it would do.", guide: "allocate" },
    allocateAside: { text: "Adds a row so you can hold trays for a customer, for Stock, or for orders in general, without picking one order line.", guide: "allocate" },
    lotsSearch: { text: "Type any words: plant, lot code, supplier, size, customer, place or notes, e.g. **echinacea 38 darwin**. Every word has to match.", guide: "lots" },
    lotsStatus: { text: "**On the floor** shows lots still growing or saleable. Pick **All** to see shipped, dumped and potted-up lots too.", guide: "lots" },
    lotsMarked: { text: "Tick lots to change several at once: dump them, pot them up, move them or change their status.", guide: "lots" },
    workbar: { text: "The [[workDate|work date]] is the day new entries are dated (change it to enter old paper tags). The [[job]] opens the quickest screen for what you're doing. Both go back to today and Everything each morning.", guide: "workbar" },
    todoWindow: { text: "How far ahead to look, in weeks. Plants with orders shipping in that time that still need plugs are listed.", guide: "todo" },
    todoLists: { text: "Your own work lists. Add what you plan to start, mark it done when it's done, and it can become a lot.", guide: "todo" },
    millgroveHow: { text: "Every plant [[millgrove|Millgrove]] might grow this season, like the Millgrove sheet in Liner Sales. Type the amounts (gallons) under each month. Status and trays fill in from Allocate.", guide: "millgrove" },
    millgroveYear: { text: "A rough number of gallons for the whole year, split up among the months later. Or **STOCK** (enough stock over winter, not growing it), **TBS** (dividing gallons in winter, nothing to do on the plug program) or **??**.", guide: "millgrove" },
    gridHow: { text: "Every variety and size down the side, every shipment across the top. Click a number to add that plant to a to do list or open the order line.", guide: "grid" },
    leadtimesHow: { text: "Pick a plant, how it's started and the size, and the app shows how long it usually takes, and the last day to start for a ship date.", guide: "leadtimes" },
    growingInfo: { text: "What this plant likes: [[ph]] and [[ec]] ranges, temperatures in °C, light and [[hardiness|hardiness zones]]. Leave anything you don't know blank. Every change is kept under **Show changes**.", guide: "names" },
    plantCode: { text: "The start of every new [[lotCode|lot code]] for this plant. Change it only if it's wrong: lots already made keep the old code, and the old code is kept so no other plant can ever use it.", guide: "names" },
    plantListHow: { text: "**Prop** is how we usually start the plant: seed, cuttings, both or split. The [[seedsPer|#/]] is how many seeds, cuttings or splits end up in each finished plug, for each size. Orange boxes are sizes still missing a number.", guide: "names" },
    namesHow: { text: "Each plant has one [[acceptedName|accepted name]] and any number of [[otherNames|other names]]. Renaming or merging keeps all the history.", guide: "names" },
    fixNamesHow: { text: "Each row has a suggested name. Change it if needed, press Enter to save and go to the next one.", guide: "fixNames" },
    sprayRotation: { text: "The app looks at the last two sprays for the same kind of problem. If the same [[rotation|group]] was used, it warns you so pests don't build resistance. It's a warning only: you can still save.", guide: "spray" },
    sprayReEntry: { text: "Hours before people can go back in without protection (from the label). With a start time, the app shows when the area is safe again.", guide: "spray" },
    sprayLicensed: { text: "If nobody who sprayed is [[licensed]], pick the licensed person who was with them.", guide: "spray" },
    sprayRemove: { text: "Spray records are never really deleted. It stays in the log shaded red with your reason, and no longer counts in reports or warnings.", guide: "spray" },
    reportsRange: { text: "Pick a time range and everything on the page follows it. Plug season ranges run Dec 1 to Nov 30.", guide: "reports" },
    plugSalesCount: { text: "**Ordered** counts plugs by ship date on the order. **Shipped** counts what actually went out. **Auto** uses shipped for the past and ordered for the future.", guide: "reports" },
    seasonsHow: { text: "Close a season after it's over: check open orders, count the floor, check to-dos, then close. Nothing is deleted and it can be reopened.", guide: "closeSeason" },
    tabsSplit: { text: "Shows two tabs at once, one on each side. Drag a tab onto the left or right half of the page to choose what shows where. The side you're working in has a green outline.", guide: "start" },
    backupsHow: { text: "Green means copies are being made and the last [[testRestore|test]] passed. Test the newest copy about once a month: it changes nothing.", guide: "backups" },
    permissionsLevels: { text: "**Edit** can see and change it. **View** can only look. **None** hides it. Single actions are **Yes** or **No**. The Owner always has everything.", guide: "users" },
    newLotRow: { text: "Fill one row per lot, like a spreadsheet. Pick boxes let you type a few letters. Enter moves to the next box.", guide: "newLot" },
    transplantPart: { text: "Using only some of the trays? The trays you move up become a new lot (split off) and the rest stay where they are.", guide: "transplant" },
    lossReason: { text: "Pick what killed or spoiled the trays. **Cleanup cull** is for weak, leftover or extra trays you don't need. **Other** needs a short note saying why.", guide: "logTrays" },
    logTraysKinds: { text: "Type the first letter: **s** shipped, **d** dumped, **p** potted up, **k** [[stockPlants|stock plants]], **m** moved, **c** counted.", guide: "logTrays" },
  },

  // ---------------------------------------------------------------------------------------------
  // Guides: the longer "how to" for each page, opened with the Help button or F1.
  guides: {
    start: {
      title: "Getting around the app",
      intro: "The basics that work the same on every page.",
      sections: [
        { heading: "Signing in and switching people", body: [
          "Everyone has their own username and password. Your name and [[role]] are at the bottom of the menu on the left.",
          "Sharing a computer? Click your name (bottom left), then **Switch user**. The app asks whether to sign you out. If you stay signed in, you can switch back later without your password.",
          "**Change my password** is in the same menu. If someone gave you a temporary password, the app asks you to pick your own the first time.",
        ] },
        { heading: "Pages", body: [
          "The menu down the left side lists the pages, grouped into Orders, Growing, Plants and Office. You only see the ones your role is allowed to use. If something's missing, ask Leah.",
          "**+ New lot** (top of the menu) opens the Lots page with a new row ready to fill in.",
        ] },
        { heading: "Tabs: several pages open at once", body: [
          "Like a web browser, the app can keep several pages open at once. They're the **tabs** in the light row across the top. Click a tab to go back to it: it's just as you left it, with the same search, filters and row picked.",
          "Clicking a page name in the menu changes the tab you're on. To open a page in a **new tab** instead, hold Ctrl while you click its name, or click it with the mouse wheel. The **+** at the end of the row opens another tab of the page you're on, handy for two different searches on Lots.",
          "Close a tab with its **×** (or a click with the mouse wheel). The last tab can't be closed.",
          "Drag a tab along the row to put the tabs in another order.",
          "When one page opens another (**Open in Allocate** from a lot, or a start-by date opening Lead times), it opens in its own tab, so the page you came from is still there.",
          "Your tabs are remembered on this computer: the next time you sign in here, the same pages are open.",
        ] },
        { heading: "Side by side (split screen)", body: [
          "**Side by side** (at the right end of the tab row) shows two tabs at once, one on the left and one on the right, e.g. Orders on the left and Allocate on the right. Click it again (**One page**) to go back to one page.",
          "The side you're working in has a green outline. Clicking anywhere in a side makes it the one you're working in. Clicking a tab, or a page name in the menu, changes the side you're working in.",
          "In the tab row, a small mark on a tab shows which side it's showing on: dark on the left half for the left side, dark on the right half for the right side.",
          "You can also **drag a tab** down onto the page: drop it on the left or the right half to show it there. Dropping a tab on the side it isn't on swaps the two sides.",
          "Drag the bar between the two sides to make one wider. Double-click the bar to make them even again.",
          "With two sides open, **Open in Allocate** and start-by dates open on the other side, so you can see both at once.",
          "Keyboard keys and Esc only work on the side you're working in.",
        ] },
        { heading: "Trays or plugs?", body: [
          "Every count in the app says whether it's [[tray|trays]] or [[plug|plugs]], with a small coloured tag next to the box or column heading: **green \"trays\"** or **blue \"plugs\"**.",
          "Orders, shipping and the order side of reports are in **plugs**, because that's what customers order. Day-to-day work on the floor (lots, transplanting, the tray log, allocating, inventory counts) is in **trays**.",
          "Where you type plugs (new orders, changing an order line, shipping), you can type trays instead by adding a t: **5t** = 5 trays of that line's size. The other unit shows under the box, e.g. \"= 360 plugs\" or \"= 5 trays of 72\", so you can check it.",
        ] },
        { heading: "Pick boxes (type to pick)", body: [
          "Boxes for plants, customers, suppliers and places are pick boxes: type a few letters and the list narrows. Use the arrow keys or the mouse to choose, then Enter or Tab.",
          "Several words work: **ech whi** finds Echinacea purpurea- White Swan. Old spellings and former names find the plant too.",
          "Not in the list? Some boxes offer **+ Add …** at the bottom so you can add a new one on the spot. Likely misspellings are flagged.",
          "In those boxes a new name you typed is never wiped: if you move on without adding it, it stays in the box, shaded red, until you add it or pick another name. Enter (or the right arrow at the end of the name) opens the add form.",
        ] },
        { heading: "Typing dates", body: [
          "Date boxes understand short ways of writing a date: **t** today, **y** yesterday, **-2** two days ago, **12/14**, **dec 14** or **14 dec**. A little note under the box shows the date it understood.",
          "Ship dates look ahead (dec 14 means the next Dec 14). Work dates look back (the most recent one).",
        ] },
        { heading: "Searching", body: [
          "Pages with a list have the same big search box, with a magnifying glass and a green outline: Orders, Plug Program, Millgrove, To do, Allocate, Lots, Locations, Plant names and Spray records.",
          "Type any words that are on the row, in any order: plant, customer, size, supplier, lot code, notes and so on. Every word has to match, so **echinacea 38 cbv** finds Echinacea in 38s for CBV. Capitals don't matter.",
          "Press **Ctrl+F** on any of those pages to jump straight into its search box. Press Ctrl+F again while you're in it to use the browser's own find, which looks for a word anywhere on the screen. On pages with no list (Reports, Seasons, Backups), Ctrl+F is the browser's find straight away.",
          "**Esc** or the **×** in the box clears the search.",
        ] },
        { heading: "Help", body: [
          "A small **?** next to a box explains it. An [[lot|underlined word]] explains itself when you point at it or tap it.",
          "The **Help** button at the bottom of the menu (or F1) opens the guide for the page you're on. Use the search box at the top of the guide to look up anything.",
        ] },
        { heading: "Working together", body: [
          "The app refreshes by itself, so you see others' changes within a few seconds.",
          "If someone else has the same record open, you'll see their name at the top of it. If they save first, the app tells you and shows their change before you save yours.",
          "Every change is kept in the [[history]] with who did it and why.",
        ] },
      ],
      keys: [
        { keys: "F1 or ?", does: "Open the guide for this page" },
        { keys: "Ctrl+F", does: "Jump to the page's search box (again: the browser's own find)" },
        { keys: "Esc (in a search box)", does: "Clear the search" },
        { keys: "W", does: "Jump to the work date box" },
        { keys: "Tab or Enter", does: "Next box" },
        { keys: "Shift+Tab", does: "Back one box" },
        { keys: "Alt+↓ or F4", does: "Show the whole list in a pick box" },
        { keys: "Esc", does: "Put back what was in a box, or close a pop-up" },
        { keys: "Ctrl+Enter", does: "Save, in most forms" },
        { keys: "Alt+1 to Alt+9", does: "Go to the 1st to 9th tab, counting from the left" },
        { keys: "Ctrl+click a page name", does: "Open that page in a new tab" },
      ],
      related: ["workbar", "words"],
    },

    workbar: {
      title: "The work bar (date and job)",
      intro: "The thin bar under the tabs. It sets the day you're entering work for, and the job you're doing.",
      sections: [
        { heading: "Work date", body: [
          "New lots, transplants and tray log entries are dated with the [[workDate|work date]]. It's today unless you change it.",
          "Entering old paper tags? Set the date to that day (type **dec 9** or **-3**) and everything you enter is dated that day. The bar turns a different colour so you don't forget, and **Back to today** puts it right.",
          "Each person has their own work date, and it goes back to today every morning.",
        ] },
        { heading: "Job", body: [
          "**Seeding** and **Sticking cuttings** open the new lot row on Lots, ready to type.",
          "**Transplanting** opens the Transplanting screen: find the lot from its tag, then record the move up.",
          "**Everything** is the normal app. Clicking any tab also goes back to Everything.",
        ] },
      ],
      keys: [
        { keys: "W", does: "Jump to the work date" },
        { keys: "↑ / ↓", does: "In the date box: a day earlier or later" },
        { keys: "Enter", does: "From the date, on to the job" },
        { keys: "n, s, c, t", does: "In the job box: Everything, Seeding, Cuttings, Transplanting" },
      ],
      related: ["lots", "transplanting"],
    },

    orders: {
      title: "Orders",
      intro: "Every customer order, its lines, and whether lots are growing to fill each line. You can add orders, change them and ship them here.",
      sections: [
        { heading: "Reading the list", body: [
          "Each shaded row is one shipment: the customer, the ship date and its [[dateType|date type]]. The lines under it are the plants on that shipment.",
          "**Shipped** shows plugs already gone out. **Allotted from lots** shows whether the line is [[covered]], [[short]] or not started.",
          "**Start by** shows the last day to start the crop so it's ready by the ship date. Red means it's overdue. Click it to see the lead time behind it.",
          "A line with a 🔒 has plugs shipped: its quantity can't drop below what's gone out.",
          "Order quantities are in plugs. When you change a line's quantity you can type trays with a t (**5t**); the box shows what it comes to.",
        ] },
        { heading: "Finding orders", body: [
          "**Plug season** picks the season (Dec 1 to Nov 30). Unfinished orders from last season still show, tagged \"from 2025-26\".",
          "**Group by** switches between shipments (Customer and ship date) and plants (Variety A-Z).",
          "**Ships from … to** shows only orders between two dates. **All dates** clears it.",
          "**Search** takes any words on the line: plant, customer, size, supplier, ship date, notes. **Coverage** and **Start by** narrow it to what needs work.",
          "Tick **Show Millgrove** or **Show cancelled** to include those. The app remembers your choices for next time.",
        ] },
        { heading: "Adding an order", body: [
          "Click **+ New order**. See [[guide:newOrder|New order]] for how the form works.",
          "To add more plants to a shipment that's already there, click **+ Add lines** on its shaded row.",
        ] },
        { heading: "Changing an order", body: [
          "**Edit** on a line changes the plugs or notes (the status fills in by itself). A change in plugs needs a short reason (e.g. \"customer added 2 trays\").",
          "**Cancel this line** (in Edit) takes it off the order and frees any lots allotted to it. **Put this line back** undoes it.",
          "**Edit date** on the shaded row moves the whole shipment.",
          "**History** shows every change to the line.",
        ] },
        { heading: "Shipping", body: [
          "When a truck goes, click **Ship this order** on the shipment row. See [[guide:ship|Shipping an order]].",
        ] },
      ],
      keys: [
        { keys: "N", does: "New order" },
      ],
      related: ["newOrder", "ship", "allocate", "leadtimes"],
    },

    newOrder: {
      title: "New order",
      intro: "Type a whole order from the keyboard: customer, ship date, then one line per plant, like a spreadsheet.",
      sections: [
        { heading: "Top of the order", body: [
          "**Customer**: type a few letters and pick. A new customer can be added on the spot (if your role allows it).",
          "**Ship date**: type it any short way (dec 14, 12/14). If the customer already has orders, their dates show underneath: click one to add these lines to that shipment.",
          "**Date type**: **f** Fixed, **w** Window, **a** After last frost, **n** Not set. Use the note for things like \"any time in April\".",
        ] },
        { heading: "Lines", body: [
          "One line per plant: **Plant**, **Size**, **Plugs**, [[prop|Prop]] and **Notes**.",
          "Plugs can be typed as trays: **5t** = 5 trays of that size.",
          "Enter on the last box of a line starts the next line.",
          "A plant name that looks like another one, or doesn't follow \"Genus species- Cultivar\", gets a warning so mistakes are caught before they're saved.",
        ] },
        { heading: "Saving", body: [
          "Lines go onto the customer's existing order for that date if there is one; otherwise a new shipment is made.",
          "Ctrl+Shift+Enter saves and starts a fresh order right away, handy when typing a pile of orders.",
        ] },
      ],
      keys: [
        { keys: "Tab or Enter", does: "Next box" },
        { keys: "← (at the start of a box)", does: "Back to the box before, like a spreadsheet" },
        { keys: "→ (at the end of a box)", does: "On to the next box (on a new name not in the list yet, it opens the add form instead)" },
        { keys: "Shift+Tab", does: "Back to the box before" },
        { keys: "Enter (last box of a line)", does: "Start a new line" },
        { keys: "Ctrl+Enter", does: "Save the order" },
        { keys: "Ctrl+Shift+Enter", does: "Save and start another order" },
        { keys: "Esc", does: "Close without saving" },
      ],
      related: ["orders", "names"],
    },

    ship: {
      title: "Shipping an order",
      intro: "Record what went out on the truck. The plugs come off the lots grown for the order, so the floor count stays right.",
      sections: [
        { heading: "Shipping everything", body: [
          "**Ship everything that's left** is ticked to start with: every line is filled in. If a few went out short, change just those (0 for a line that didn't go). Then click **Ship**.",
        ] },
        { heading: "Shipping part of an order", body: [
          "Untick **Ship everything that's left** and type the plugs for only the lines that went. Blank lines stay on the order for next time.",
          "Counted trays instead? Type them with a t: **12t** = 12 trays of that line's size. The plugs it works out to show under the box.",
          "**Already shipped** shows what went on earlier trucks. Click **Ship more** on Orders for the next load.",
        ] },
        { heading: "Where the plugs come from", body: [
          "**Comes off these lots** shows which lots each line is taken from: first the lots [[allotted]] to it, then [[spare]] trays of the same or a bigger size.",
          "Plugs can never ship without a lot. If there aren't enough on the floor, the line turns red and can't ship until the lots are checked (on Lots) or you ship fewer.",
        ] },
        { heading: "After shipping", body: [
          "Shipped plugs are locked on the order. Changing them later needs a permission. The ship date defaults to the [[workDate|work date]].",
        ] },
      ],
      keys: [
        { keys: "↑ / ↓ or Enter", does: "Move between lines" },
        { keys: "Alt+E", does: "Tick or untick Ship everything that's left" },
        { keys: "Ctrl+Enter", does: "Ship" },
        { keys: "Esc", does: "Close without shipping" },
      ],
      related: ["orders", "lots"],
    },

    grid: {
      title: "Plug Program",
      intro: "The big picture, like the old Plug Program sheet: every variety and size down the side, every shipment across the top.",
      sections: [
        { heading: "Reading it", body: [
          "Each number is plugs ordered for that shipment. Click a number and pick **Add to to do list** or **Open the order line**.",
          "**Trays on floor** counts growing or saleable lots for those orders, plus unlinked lots of the same plant and size. **Trays to start** is what's still needed.",
          "The line at the top adds it all up: plugs, trays needed, on the floor, and still to start.",
        ] },
        { heading: "Adding to a to do list", body: [
          "Click a number, then **Add to to do list**. Pick **Seeding**, **Cuttings** or **Splitting** at the top (it starts on the list that matches the line's [[prop|prop code]]).",
          "It shows the same ways to start as To do (e.g. 1×128 at 2 per cell), worked out for this plant's orders shipping up to the one you clicked, after [[spare]] trays and jobs already on a list. Change the week or type your own way (it starts as the first suggestion, e.g. the order's own size for cuttings), then press **Add** on the way you want.",
          "**+1 extra tray** adds a tray of [[extras]] to every way at once; press it again for more, or **−** to take one off. When the plant has no extras, or less than a tray's worth, the button turns green and a yellow note suggests adding one.",
          "The **#/ per plug** in the orders table (how many plants end up in each finished plug, from Plant List Reference) can be changed: click it and type a new number. The app asks **Remember for this plant and size** (saves it for next time) or **Just this time** (only for this job). Seeding 3 per cell and splitting down to 2 per plug at transplant is fine: the app counts plants, so it adds up.",
          "**Already on the to-do list** at the top shows every job for the plant: which list, how many trays of what size, the week, and who it's for. So you don't add it twice. Even if the orders are covered, you can still add a job for [[extras]].",
        ] },
        { heading: "Adding Millgrove at the same time", body: [
          "If [[millgrove|Millgrove]] needs the same plant in the same month as the order you clicked, **Add Millgrove too?** shows it already ticked. Otherwise it shows Millgrove's next month, not ticked.",
          "On the **Seeding** list, each Millgrove month shows what it adds in seed trays, e.g. **Adds about 1 tray of 128 at 3 per cell**, worked out from Millgrove's plugs and its #/ per plug. Type more plugs for [[extras]]. The job itself is still added as trays of 128 or 288 with seeds per cell, from the ways to start below, and you pick 38s or 50s later, when you transplant.",
          "On the **Cuttings** (or **Splitting**) list, cuttings go straight into their final tray, so you pick Millgrove's tray (38, 50 or 72) and how many trays. The app suggests enough trays (e.g. **3 trays of 38**) and offers the other size as a button (e.g. **2 trays of 50**). It doesn't decide 38s or 50s for you. In 72s, **Double up (2 per gallon)** is ticked, so it suggests twice the plugs.",
          "**Show later Millgrove months** lists the rest. Tick as many as you like.",
          "The green tag adds it up, e.g. **In 38s: 5 trays (2 trays for customers, 3 trays for Millgrove)**, and the ways to start below are worked out for all of it together.",
          "You can also click a Millgrove number: it starts with that month ticked and the customer orders in the same month.",
        ] },
        { heading: "Plants grown from seed or cuttings (b)", body: [
          "For a plant with [[prop|prop code]] **b**, the app first checks the to-do lists. If the plant is already on the Seeding or Cuttings list, it asks whether to add this to that list.",
          "It also lists the lots of that plant on the floor, so you can see right away if cuttings could come from them.",
          "If it's on neither list, it starts on **Cuttings** when there are lots of the plant, and on **Seeding** when there are none. You can always switch, and Cuttings is always there (gallons aren't in the app yet, so it can't see those).",
        ] },
        { heading: "Status", body: [
          "The small coloured letter beside a number is that line's status, with the same colours as Liner Sales. The key above the table shows them all.",
          "Statuses fill in **by themselves** from the lots allotted to the line: **s** seeded, **c** cuttings stuck, **sp** split, **tp** transplanted, **st** stock plants available (the lot is stock plants), **r** ready, and **d** done once the whole line has shipped. If a line has lots at different stages, it shows the one furthest behind.",
          "No letter means nothing is started yet.",
          "**r** means ready: every lot allotted to the line is saleable. To mark them, click the status letter's box. It asks **Mark saleable?** and lists the lots; Yes marks them saleable in Lots too. Lots already saleable or shipped are left alone.",
          "You can't type a status by hand. The only one you set yourself is ready, through **Mark saleable?**. The line's window shows its status but doesn't change it.",
        ] },
        { heading: "Narrowing it", body: [
          "**Search** takes any words: plant, size, customer or notes. Type exact ship dates in **Ship from** and **to** (e.g. jan 5, 3/15) to see only orders shipping in between. **All dates** clears them.",
          "Pick orders straight from the table, like \"Show selected order group\" in Liner Sales: click a customer's heading to select it, drag across headings (or Shift+click) to select a run of them, or Ctrl+click to add one. Then press **Show selected orders**. Double-click a heading to show just that order. **Show all orders** brings everything back.",
          "Click **Seed**, **Cuttings** or **Split** above the table to show only those varieties. Seed also shows varieties marked **b** (both), and so does Cuttings. **All** shows everything.",
        ] },
      ],
      keys: [
        { keys: "Shift+click a heading", does: "Select every order between the last one picked and this one" },
        { keys: "Ctrl+click a heading", does: "Add or remove one order from the selection" },
        { keys: "Space (on a heading)", does: "Add or remove that order" },
        { keys: "Enter (on a heading)", does: "Show the selected orders (or just this one)" },
      ],
      related: ["orders", "todo"],
    },

    millgrove: {
      title: "Millgrove",
      intro: "[[millgrove|Millgrove]]'s own plug needs for the season, like the \"Millgrove 2027\" sheet in Liner Sales. Sales and growers type the amounts; everyone else can look.",
      sections: [
        { heading: "Reading it", body: [
          "One row per plant. Every plant is listed, even with no amounts yet, because amounts are often added later. Only plants with amounts show on Plug Program, To do and Allocate.",
          "**Year** is a rough number of gallons for the whole year. It can also say **STOCK** (we have enough stock over winter, so we're not growing it), **TBS** (dividing gallons in winter: separate from the plug program, it's a reminder of how we're growing it) or **??**. STOCK and TBS rows are greyed.",
          "**Feb** to **Jun** and **Additional** are the gallons Millgrove needs ready by the 1st of that month (Additional = Jul 1). **Total** adds them up.",
          "Beside each amount is its status letter, and under it the trays [[allotted]] to it on Allocate, e.g. **4 trays of 50**. Nobody types these: they come from Allocate and the lots.",
        ] },
        { heading: "Typing amounts", body: [
          "Click a box and type. It saves when you leave the box. Clear a box to take the amount off (not possible while trays are allotted to it: take them off on Allocate first).",
          "Notes, **Supplier** timing (e.g. Darwin Oct.) and the Year work the same way.",
          "**Add a plant** puts a plant on the list that isn't there yet.",
          "**+ to do** under an amount opens the same Add to to-do list window as Plug Program, with that month ticked.",
        ] },
        { heading: "Things that need a look", body: [
          "A **!** beside the Total means the months don't add up to the Year (or a STOCK plant has amounts). Point at it to see the numbers.",
          "An amount changed after it was first entered turns orange and says what it **was**, until someone presses **Dealt with**. So whoever plans the work sees the change. A new amount added to a month that already had others is flagged the same way. Changes made in the order line window count too.",
          "**Needs a look** shows only these rows.",
        ] },
      ],
      keys: [
        { keys: "Enter or ↓", does: "Same column, next plant" },
        { keys: "↑", does: "Same column, plant above" },
        { keys: "← / →", does: "Next box left or right (from the start or end of what's typed)" },
        { keys: "Esc", does: "Put back what was there" },
      ],
      related: ["grid", "todo", "allocate"],
    },
    todo: {
      title: "To do",
      intro: "Your work lists for seeding, cuttings, splitting and transplanting, and what still needs starting.",
      sections: [
        { heading: "What needs starting", body: [
          "Lists plants with orders shipping within your window (e.g. 16 weeks) that still need plugs, after [[spare]] trays on the floor and jobs already on a list are taken off.",
          "It's sorted by [[startBy|start by]], so the most urgent are at the top. Grade A to E shows how sure that date is.",
          "Tick **Also later orders that must start within this time** to include crops with a long lead time.",
          "Click a plant to see its orders and ways to start it (e.g. 1×128 at 2 per cell), then add it to the list. You can type your own way, and it's remembered for that plant.",
          "**+1 extra tray** adds [[extras]] to every way at once. If the plant has few or no extras, a yellow note suggests adding a tray.",
          "At the top you see what's **already on the to-do list** for that plant and who it's for. If [[millgrove|Millgrove]] needs the plant in the same month, **Add Millgrove too?** lets you add it to the same job (see the Plug Program guide).",
        ] },
        { heading: "Your lists", body: [
          "Pick **Seeding**, **Cuttings**, **Splitting** or **Transplanting** at the top. **+ Add to list** adds a job by hand.",
          "The search box above the list finds jobs by plant, size, supplier, customer or notes. It searches the list you're on and the jobs shown (Planned, Done, …).",
          "Each job shows the week it's planned for and what it's for. Mark it **Done** when the work is done: seeding and cuttings become lots.",
          "The Done window leaves the orders blank, so you can allot the trays yourself later on the Allocate screen. **Fill earliest first** fills them in for you if you want.",
          "You can also add jobs straight from the Plug Program: click a number and pick **Add to to do list**.",
          "**Print list** gives a paper copy for the greenhouse.",
        ] },
        { heading: "Transplanting list", body: [
          "Shows lots that need moving up into a bigger size for the orders they're [[grownFor|grown for]].",
        ] },
      ],
      related: ["lots", "leadtimes", "allocate"],
    },

    allocate: {
      title: "Allocate",
      intro: "Decide which lot's trays go to which order, one plant at a time.",
      sections: [
        { heading: "Picking a plant", body: [
          "The list on the left shows plants. **Needs attention** shows the ones that are [[short]], [[overAllotted|over-allotted]] or flagged to [[check]]. Pick **All plants** to see the rest.",
          "Tags on each plant say what's up: short, trays spare, to check.",
        ] },
        { heading: "The table", body: [
          "Each row is an order, earliest ship date first. Each column is a lot on the floor, with its trays, lot code and status at the top.",
          "Type how many trays of that lot go to that order (quarters are fine: 1.5, 0.25). It saves when you move to another box.",
          "The **left** number at the top of a lot updates as you type. Red means more is given out than the lot has.",
          "**Given / needs** on each row shows trays given to the order out of the trays it still needs, e.g. **5/4 trays**. Dark green means it has [[extras]] (the +1 says how many), light green means exactly covered, orange means [[short]].",
          "The bar above the table adds it up: extras given out and to how many orders, orders still short, and trays on the floor not given to anyone yet. Handy for checking there are enough extras to go around.",
          "A small tag like **128 → 38** means the lot needs transplanting into the order's size. It's added to To do > Transplanting.",
          "Seed lots allow for [[take|expected germination]], so one tray may cover a little less than a full tray of plugs.",
        ] },
        { heading: "Millgrove", body: [
          "[[millgrove|Millgrove]] rows are shaded green and count in plugs, since Millgrove takes any tray size. Untick **Show Millgrove** on the left to hide them.",
          "Who gets shorted when there isn't enough is up to you. The app never decides it.",
          "**How many plugs per gallon?** The first time you give Millgrove trays of a 72s lot, the app shows the lot again (its trays of 72 and seeds or cuttings per cell) next to Millgrove's #/ per gallon, and offers **1**, **2 (double up)** or **3 (triple up)** plugs per gallon. Each choice shows the plants per gallon, whether that reaches the #/, and how many gallons your trays fill. The app picks the smallest number that reaches the #/; if the lot already has enough per cell, 1 is enough and you don't need to double up. A choice that doesn't reach the #/ can't be picked; if the lot really has more per cell than it says, fix it on the lot.",
          "With 2 or 3 per gallon, the order only counts as covered once each gallon has its plugs (twice or three times the plugs of 72). The box then shows **×2 per gallon** (or ×3). Click that to change your answer.",
        ] },
        { heading: "Quick ways", body: [
          "**Fill earliest** gives a lot's spare trays to the earliest short orders. Point at it first to see what it would do.",
          "**Set trays aside** adds a row to hold trays for a customer, Stock or Orders in general.",
          "Tick **Hide orders already covered** to see only what still needs trays.",
        ] },
      ],
      keys: [
        { keys: "↑ ↓ ← →", does: "Move between boxes" },
        { keys: "Enter", does: "Down to the next order" },
        { keys: "Esc", does: "Undo the box you're typing in" },
      ],
      related: ["lots", "orders"],
    },

    lots: {
      title: "Lots",
      intro: "Every lot, entered once: what was started, when, how many trays, where it is and who it's for. It replaces the Master Records sheet.",
      sections: [
        { heading: "Adding a lot", body: [
          "The row at the top is for a new lot. See [[guide:newLot|Adding a lot]].",
          "After saving, print its tag with **Print tag**. Scanning the tag's QR code with a phone opens the lot.",
        ] },
        { heading: "Finding lots", body: [
          "**Search** takes any words: plant, [[lotCode|lot code]], [[plantCode|plant code]], supplier, size, customer, place or notes (e.g. **echinacea 38 darwin**).",
          "**Status** shows lots **On the floor** to start with. **Where** shows one house or bench. **Needs checking only** shows lots with a [[check]] flag.",
          "Click a column heading to sort by it. Point at **Started in** to see how many seeds or cuttings went in.",
        ] },
        { heading: "Opening a lot", body: [
          "Double-click a lot (or press Enter) to open its panel on the right: what it is now, where it is, who it's [[grownFor|grown for]], and a timeline of everything that happened to it.",
          "The buttons at the top of the panel do the work: **Transplant**, **Log trays**, **Grown for**, **Update**, **Allocate**, **History**, **Print tag**.",
          "A typo in the timeline? The **×** next to the latest transplant or tray log line removes it.",
        ] },
        { heading: "Transplanting", body: [
          "**Transplant** records moving up into a bigger size. See [[guide:transplant|Transplanting a lot]].",
        ] },
        { heading: "Trays shipped, dumped, potted up or moved", body: [
          "**Log trays** keeps the [[trayLog|tray log]]. See [[guide:logTrays|Logging trays]].",
          "**Update** changes notes, status or the saleable date. Trays and location are changed with Log trays so they keep a dated history.",
        ] },
        { heading: "Who it's grown for", body: [
          "**Grown for** moves a lot's trays between orders or customers. **Allocate** opens the Allocate screen for this plant, to see every lot and order side by side.",
        ] },
        { heading: "Changing many lots at once", body: [
          "Tick the box at the start of each lot (or press Space). A yellow bar shows how many are [[marked]].",
          "Then **Dump**, **Pot up**, **Move** or **Status** changes them all in one go. **Unmark** clears the ticks.",
          "**Dump** asks **Why?** once, and that [[lossReason|loss reason]] goes on every marked lot.",
        ] },
      ],
      keys: [
        { keys: "Ctrl+F or /", does: "Search" },
        { keys: "Esc (in search)", does: "Clear the search" },
        { keys: "N", does: "New lot row" },
        { keys: "↑ / ↓", does: "Move up and down the list" },
        { keys: "Page Up / Page Down", does: "Jump 15 lots" },
        { keys: "Enter", does: "Open the lot's panel" },
        { keys: "Esc", does: "Close the panel" },
        { keys: "T", does: "Transplant" },
        { keys: "L", does: "Log trays" },
        { keys: "G", does: "Grown for" },
        { keys: "A", does: "Open in Allocate" },
        { keys: "U", does: "Update" },
        { keys: "H", does: "History" },
        { keys: "P", does: "Print tag" },
        { keys: "Space", does: "Mark or unmark a lot" },
        { keys: "Shift+↑ / Shift+↓", does: "Mark while moving" },
        { keys: "Ctrl+A", does: "Mark every lot shown" },
        { keys: "D / O / M / S", does: "With lots marked: Dump, Pot up, Move, Status" },
        { keys: "Esc", does: "With lots marked: unmark them all" },
      ],
      related: ["newLot", "transplant", "logTrays", "allocate", "workbar"],
    },

    newLot: {
      title: "Adding a lot",
      intro: "The row at the top of Lots. Fill one row per lot, like the old Master Records sheet.",
      sections: [
        { heading: "The boxes", body: [
          "**Plant**, **Started** (the date), **Method** (seed, cuttings, split), **Supplier** (and the month cuttings **Arrived**), **Size**, **Trays**, [[perCell|#/cell]], **Where**, **Grown for** and **Notes**.",
          "Leave **#/cell** blank to use the Plant List's number for that size (it shows under the row).",
          "The start date is filled with the [[workDate|work date]]. Change it for an old tag.",
          "**Grown for** lists this plant's orders that still need plugs, earliest first. You can leave it as extras.",
          "**Where** is never filled in for you, so the [[location]] is always what you typed.",
        ] },
        { heading: "Saving", body: [
          "Ctrl+Enter saves. If it looks like a lot that's already there (same plant, day and size), the app asks first. Press Ctrl+Enter again to save it anyway.",
          "Ctrl+D copies a box from the last lot you entered: handy when typing a run of the same supplier or place.",
        ] },
      ],
      keys: [
        { keys: "Enter or Tab", does: "Next box" },
        { keys: "Ctrl+Enter", does: "Save the lot" },
        { keys: "Ctrl+D", does: "Copy this box from the last lot" },
        { keys: "Alt+↓", does: "Show the whole list" },
        { keys: "Esc", does: "Clear" },
      ],
      related: ["lots", "workbar"],
    },

    transplant: {
      title: "Transplanting a lot",
      intro: "Record moving plugs up into a bigger size, for example from 128s into 38s.",
      sections: [
        { heading: "Filling it in", body: [
          "**Trays of … used**: how many trays of the old size you used. It shows how many are available, and can't be more.",
          "**New size** starts as the size of the order the lot is grown for. Change it if needed. **Date** is the [[workDate|work date]].",
          "**Trays of … made**, [[seedsPer|#/plug]] (left blank, it uses the Plant List), and **Moved to** (or Same place).",
        ] },
        { heading: "Only part of the lot", body: [
          "If you used only some trays, you choose: the rest stay as a lot in the old size (the moved trays are [[split|split off]] into a new lot), or the rest are counted as used up.",
        ] },
        { heading: "Several lots into one job", body: [
          "Seed trays from more than one lot of the same variety can go into one transplant job. Click **+ Add another lot to this job**. They [[combine]] into one lot.",
        ] },
        { heading: "Mistakes", body: [
          "The **×** next to the latest transplant in the lot's timeline removes it.",
        ] },
      ],
      keys: [
        { keys: "Enter", does: "Next box" },
        { keys: "Alt+N", does: "Add another lot to this job" },
        { keys: "Ctrl+Enter", does: "Save" },
        { keys: "Esc", does: "Close without saving" },
      ],
      related: ["lots", "transplanting"],
    },

    logTrays: {
      title: "Logging trays",
      intro: "Keep a lot's trays right: each entry is dated and kept in the lot's timeline.",
      sections: [
        { heading: "Kinds of entry", body: [
          "**Shipped**: trays that went to a customer (most shipping is done from Orders with Ship this order).",
          "**Dumped**: thrown out. **Potted up**: moved into pots, so no longer plugs. **Stock plants**: kept as [[stockPlants|stock plants]], so no longer plug inventory.",
          "**Moved**: to another house or bench. **Counted**: you counted the trays, and the lot is set to your count. **Other**: trays found (+2) or lost (−1).",
          "When a lot reaches 0 trays it's marked shipped, dumped or potted up by itself.",
        ] },
        { heading: "Why trays were dumped", body: [
          "Dumping always asks **Why?**, the [[lossReason|loss reason]]: **Disease**, **Pest damage**, **Heat or cold damage**, **Didn't root or germinate**, **Cleanup cull** or **Other**.",
          "**Other** needs a note saying why. For the rest the note is optional, e.g. **Botrytis on the bottom row**.",
          "Trays lost with **Other** (a minus number) can have a reason too, if you know it.",
          "The reason shows in the lot's timeline, e.g. Dumped 3 trays: **Pest damage**.",
        ] },
      ],
      keys: [
        { keys: "s, d, p, k, m, c", does: "Shipped, Dumped, Potted up, Stock plants, Moved, Counted" },
        { keys: "d, p, h, r, c, o (in Why?)", does: "Disease, Pest damage, Heat or cold, Didn't root, Cleanup cull, Other" },
        { keys: "Enter", does: "Next box" },
        { keys: "Ctrl+Enter", does: "Save" },
      ],
      related: ["lots"],
    },

    transplanting: {
      title: "Transplanting screen",
      intro: "For a transplanting job at the bench: find each lot from its tag, record the move up, and adjust which orders it goes to.",
      sections: [
        { heading: "Finding the lot", body: [
          "Type the lot code from the tag (e.g. L-0123), or the variety and sow date (e.g. **echi white dec 9**), then Enter.",
        ] },
        { heading: "Recording it", body: [
          "The transplant box is on the left. On the right are all the open orders for this variety, Millgrove included, so you can see where the plugs are going.",
          "Change a number under **From this lot** and press Enter to move this lot's plugs to another order.",
          "**Done this session** lists what you've recorded so far.",
        ] },
        { heading: "Leaving", body: [
          "Click any tab, or set the job back to **Everything** in the work bar.",
        ] },
      ],
      related: ["transplant", "workbar", "todo"],
    },

    leadtimes: {
      title: "Lead times",
      intro: "How long a plant takes from start to saleable, worked out from your own history (the old Lead Time Database), and the last day to start for a ship date.",
      sections: [
        { heading: "Looking one up", body: [
          "Pick the **Plant**, the **Propagation** (seed, cuttings or split) and the **Final plug size**. Add **Needed saleable by** to get the [[startBy|start by]] date.",
          "The [[grade]] (A to E) shows how much history it's based on. A is lots of records for this exact plant. D and E lean on similar plants (same genus) and are rougher.",
        ] },
        { heading: "By start month", body: [
          "The same plant takes longer started in winter than in summer. Each month shows the weeks if started then. Click a month to see the records behind it.",
          "Records left out (too far from the rest) are listed so you can see why.",
        ] },
        { heading: "It gets better each year", body: [
          "Every lot that reaches its saleable date adds a record, so the numbers improve each season.",
          "Anywhere a start-by date shows (Orders, To do), clicking it opens this page with the plant filled in.",
        ] },
      ],
      related: ["todo", "orders"],
    },

    names: {
      title: "Plant names",
      intro: "The catalogue of plants. Each plant has one correct name (its old names and spellings still find it) its usual prop type and #/, and its growing info.",
      sections: [
        { heading: "Reading the page", body: [
          "Search on the left finds a plant by any of its names, old ones too. Pick one to see it on the right.",
          "The dark green band at the top shows the plant's [[plantCode|plant code]] and name, with how many order lines, lots and lead time records it has. The part of the name before the dash (genus and species) is shown in italics, the way plant catalogues write it. That's only how it looks: the name itself doesn't change.",
          "Below it, each part has its own card: **Name and code**, **Other names**, **Prop type and #/**, **Growing info**.",
        ] },
        { heading: "The rule", body: [
          "Names are written \"Genus species- Cultivar\": genus with a capital, species in small letters, a dash and a space before the cultivar, no brackets. E.g. **Echinacea purpurea- White Swan**.",
        ] },
        { heading: "Plant list: prop type and #/", body: [
          "Press **Plant list** at the top to see every plant in one table, like Plant List Reference in Liner Sales: its category, its preferred [[prop]] type and the [[seedsPer|#/]] for each size. Click a plant's name to open its page, where the same boxes are under **Prop type and #/**.",
          "Prop is **Seed**, **Cuttings**, **Both** (either one, you choose each time) or **Split**. A plant set to Both has two boxes for each size: **s** for seeds and **c** for cuttings.",
          "The #/ is how many plants end up in each finished plug, e.g. 2 in a 38 and 1 in a 72. [[flex|FLEX]] is the number Millgrove needs.",
          "Click a box and type. It saves when you leave the box; empty it to clear the number. A box turns red if it isn't a number from 0 to 20.",
          "Orange means it still needs filling in. Use **Show** to list only the plants with a size that has no #/, or no prop type.",
          "New orders, the ways to start on the to do list, and Allocate all use these numbers.",
        ] },
        { heading: "Growing info", body: [
          "Pick a plant on the left. Under **Growing info** fill in what it likes: [[ph]] range, [[ec]] range (mS/cm), day and night temperatures (°C), light, [[hardiness|hardiness zones]], growing notes, and where the numbers came from.",
          "Everything is optional; fill in what you know and leave the rest blank. Type a range as low and high, e.g. pH **6.0** to **7.0**. For a single value, put it in both boxes.",
          "Press **Save growing info** (or Enter in a box). **Show changes** lists every change: who, when, the old and new value.",
          "The same info shows as one line in the lot panel on the Lots tab, so you can check it when looking at a crop.",
          "If someone else saved the same plant while you had it open, your save is stopped and the screen shows their version, so nothing is overwritten by accident.",
        ] },
        { heading: "Renaming", body: [
          "Pick a plant on the left and change its [[acceptedName|accepted name]]. The old name is kept as a former name, so searches and imports still find it.",
          "Orders, lots and lead time records stay with the plant. Nothing is lost.",
        ] },
        { heading: "Plant code", body: [
          "Every plant has a [[plantCode|plant code]], like **ECHIMA** for Echinacea- Magnus. New [[lotCode|lot codes]] start with it: **ECHIMA-26-007** is the 7th Magnus lot started in 2026.",
          "The app makes the code from the name the way our SKUs are made, without the size (the size changes when a lot is transplanted). When two plants would get the same code, the app adds letters: **DIGIDAPE** and **DIGIDAPU** for Dalmatian Peach and Dalmatian Purple.",
          "A code never changes on its own once a lot has it. If Dalmatian Purple is added after Peach already has lots as **DIGIDAP**, Purple gets the longer code and Peach keeps its own, so tags already out in the houses stay right.",
          "To fix a code, type the new one under **Plant code** and press **Change** (Sales and the Owner can, unless the Owner changes who may). Lots already made keep the old code. The old code stays listed as a former code, still finds the plant when searching, and no other plant can be given it.",
          "Renaming a plant changes its code too, but only if no lot has the code yet (for example a misspelt plant added while entering an order).",
        ] },
        { heading: "Native", body: [
          "Tick or untick **Native plant** in the **Name and code** card. It's shown next to the name, never as part of it.",
        ] },
        { heading: "Other names", body: [
          "Add former names, old spellings and synonyms under **Other names**. Any of them finds the plant when typing an order or importing.",
        ] },
        { heading: "Same plant twice?", body: [
          "If two records are really one plant, open **Same plant as another record?** at the bottom of the page and [[merge]] them: everything moves to the one you pick, and the other name becomes one of its other names.",
        ] },
        { heading: "Names to fix", body: [
          "If the tab says \"(… to fix)\", some names don't follow the rule yet. See [[guide:fixNames|Plant names to fix]].",
        ] },
      ],
      keys: [
        { keys: "Enter", does: "Plant list: save this number and go down to the next plant" },
        { keys: "↑ ↓ ← →", does: "Plant list: move between the boxes" },
        { keys: "Esc", does: "Plant list: put the old number back" },
      ],
      related: ["fixNames", "newOrder"],
    },

    fixNames: {
      title: "Plant names to fix",
      intro: "Names that don't follow \"Genus species- Cultivar\" yet, each with a suggested fix.",
      sections: [
        { heading: "Fixing them", body: [
          "Each row shows the name now and a suggested name. Change the suggestion if it's wrong, then press Enter: it's saved and you move to the next one.",
          "The old name is kept as an alias, so old spellings still find the plant.",
          "Tick **Native** on a plant's row if it's a native (plants added while entering an order may need this set).",
        ] },
      ],
      keys: [{ keys: "Enter", does: "Save this name and go to the next" }],
      related: ["names"],
    },

    spray: {
      title: "Spray records",
      intro: "The pesticide log: every spray, newest first, like the old sheet. It's one ongoing log and isn't split by season.",
      sections: [
        { heading: "Adding a spray", body: [
          "Click **+ New spray**. Fill in the date and start time, who sprayed, the products in the tank (one line each, with rate and amount used), water volume, what it was for, re-entry hours and where.",
          "Several products in one tank? Add a line for each: a tank mix is one record.",
          "Picking a product fills in its [[pcp|PCP#]], group and label rate.",
          "If nobody who sprayed is [[licensed]], the app asks for the licensed person who was with them.",
        ] },
        { heading: "Warnings", body: [
          "If the same [[rotation|rotation group]] was used in the last two sprays for the same kind of problem, a yellow warning shows. You can still save; it's a reminder.",
          "With a start time and [[reEntry|re-entry]] hours, the app shows when people can go back in.",
        ] },
        { heading: "Correcting and removing", body: [
          "Open a spray (double-click, or Enter) to correct it. Every correction is kept in its history.",
          "**Remove** never deletes: the record stays shaded red with your reason, and stops counting in reports and warnings.",
          "Rows with a yellow **check** tag came from the old sheet with something unclear. Point at the tag to see what.",
        ] },
        { heading: "Products", body: [
          "**Products** lists every product with its PCP#, group and rate. See [[guide:sprayProducts|Spray products]].",
        ] },
        { heading: "Finding and printing", body: [
          "**Search** looks in product, PCP#, group, pest, place, person and notes. **Print** gives a paper copy of what's shown.",
        ] },
      ],
      keys: [
        { keys: "N", does: "New spray" },
        { keys: "P", does: "Products" },
        { keys: "Ctrl+F or /", does: "Search" },
        { keys: "↑ / ↓", does: "Move up and down" },
        { keys: "Enter", does: "Open the spray to correct it" },
        { keys: "H", does: "History of the spray" },
        { keys: "Enter (in the form)", does: "Next box" },
        { keys: "Ctrl+Enter", does: "Save the spray" },
        { keys: "Esc", does: "Close the form" },
      ],
      related: ["sprayProducts", "reports"],
    },

    sprayProducts: {
      title: "Spray products",
      intro: "The list of pesticides and what's on their labels.",
      sections: [
        { heading: "What's kept", body: [
          "Name, [[pcp|PCP#]], [[rotation|group]], what it's for (insects and mites, diseases, weeds, growth regulator), label rate and re-entry hours.",
          "\"For\" keeps insecticide and fungicide groups apart: group 4 for insects isn't group 4 for diseases.",
        ] },
        { heading: "Correcting a product", body: [
          "A corrected PCP#, group or rate is used from now on. Past spray records keep what was written at the time.",
        ] },
      ],
      keys: [
        { keys: "↑ / ↓", does: "Move up and down" },
        { keys: "Enter", does: "Edit the product" },
        { keys: "N", does: "New product" },
        { keys: "Ctrl+Enter", does: "Save" },
      ],
      related: ["spray"],
    },

    locations: {
      title: "Locations",
      intro: "The one list of places in the greenhouse: prop, range aisles, outside houses and other areas. Everywhere the app asks where something is, it offers this list.",
      sections: [
        { heading: "What the page shows", body: [
          "Places are grouped by area. Each shows whether it holds plugs, how many lots and [[tray|trays]] are there now, when it was last sprayed, and any notes.",
          "**Change** (or a double-click) opens a place and lists the lots there. If you can look but not change, the button says **Open**.",
          "Use the search box at the top to find a place by its name, area or notes, or by a plant or lot that's standing there now.",
          "\"Last sprayed\" only counts sprays where the place was picked from the list. Old sprays written as words (e.g. \"all of range\") aren't counted.",
        ] },
        { heading: "Adding places", body: [
          "Click **+ Add locations**, type the name and pick the area. To make a new area, type its name and choose **+ Add**.",
          "Several at once: type a run like **C16-C20**, or names with commas between them. The app shows the list before you add it.",
          "Tick **Holds plugs** if plugs are kept there. Those places come first in the lists, and to-do lists only offer those.",
        ] },
        { heading: "Renaming a place", body: [
          "Change the name and save. The new name shows everywhere, on old lots and old sprays too, so put the old name in **Notes** (e.g. \"Formerly 14\").",
        ] },
        { heading: "A place you don't use any more", body: [
          "Open it and press **Switch off**. It leaves the pick lists but stays on old records. If lots are still there, move them first.",
          "To bring it back, tick **Show switched-off places**, open it and press **Switch back on**.",
        ] },
      ],
      keys: [
        { keys: "N", does: "Add locations" },
        { keys: "Ctrl+F or /", does: "Search" },
        { keys: "Enter (in the pop-up)", does: "Save" },
        { keys: "Esc", does: "Close the pop-up" },
      ],
      related: ["lots", "logTrays", "spray"],
    },

    reports: {
      title: "Reports",
      intro: "Charts and totals. Pick a time range at the top and everything on the page follows it.",
      sections: [
        { heading: "Time range", body: [
          "Pick **This plug season**, **Last plug season**, a year, the last 12 months, or **From … to …** for your own dates. Or pick any season from **Plug season**.",
          "A [[closedSeason|closed season]] is marked closed: its numbers won't change.",
        ] },
        { heading: "Spray report", body: [
          "Sprays over time, how often each product and group was used, sprays per person, what they were for, and how much product was used.",
          "Amounts not written as grams or mL (e.g. \"1 pack\") can't be added up and are counted separately.",
        ] },
        { heading: "Plug sales", body: [
          "Plugs to customers and to Millgrove over time, top customers, sizes, varieties and genera, and seed vs cuttings vs split.",
          "**Count** chooses ordered or shipped plugs. **Auto** uses shipped for the past and ordered for the future.",
          "**Plugs on hand by size** shows what's on the floor now.",
        ] },
        { heading: "Printing", body: [
          "**Print** prints the page as shown, without the buttons.",
        ] },
      ],
      related: ["spray", "seasons"],
    },

    seasons: {
      title: "Plug seasons",
      intro: "Each plug season runs December 1 to November 30. This page lists the seasons, their totals, and lets you close one once it's over.",
      sections: [
        { heading: "What happens on December 1", body: [
          "The app moves to the new season by itself. Unfinished orders, lots with trays and planned to-dos [[carryOver|carry over]] and stay editable, because some customers delay jobs.",
          "Late Millgrove plantings (e.g. in September) belong to the old season. A lot's season comes from the earliest order it's grown for.",
          "Spray and test records are one ongoing log and aren't split by season.",
        ] },
        { heading: "Closing a season", body: [
          "Closing is done by hand, after the growers count the floor. **+ Take an inventory** starts a count (see [[guide:inventory|Inventories]]), and **Close season…** starts a step-by-step walk-through. See [[guide:closeSeason|Closing a season]].",
          "**Totals** shows a closed season's saved totals. **Download Excel** gives a copy of a season's records.",
        ] },
        { heading: "Closed seasons", body: [
          "A [[closedSeason|closed season]]'s finished records can be looked at but not changed. Its totals are saved and an Excel copy goes to the backups folder.",
          "**Reopen…** undoes a close if something needs fixing. It asks why, and logs your name.",
          "Staff only see the current season.",
        ] },
      ],
      related: ["closeSeason", "reports", "orders"],
    },

    closeSeason: {
      title: "Closing a season",
      intro: "A guided walk-through in five steps. You can stop at any step and come back later: nothing is closed until the last step.",
      sections: [
        { heading: "1. Start", body: [ "Shows what's about to happen. Read it, then go to step 2." ] },
        { heading: "2. Orders", body: [
          "Order lines not fully shipped. Ship or cancel any that are really done. The rest [[carryOver|carry over]].",
        ] },
        { heading: "3. Inventory count", body: [
          "Shows the season's inventories. **Start the winter inventory** if there isn't one yet, or **Open** one to keep counting. See [[guide:inventory|Inventories]].",
          "The app corrects each lot to your count and lists the differences.",
          "A big difference often means a missed tray log entry (shipped, dumped, potted up). Have a look before closing.",
        ] },
        { heading: "4. To-dos", body: [ "Seeding, cuttings and transplanting still planned. Mark done or cancel what's finished; the rest carry over." ] },
        { heading: "5. Close", body: [
          "Finished records become read-only, totals are saved, and an Excel copy goes to the backups folder. You can add a note.",
          "If some lots weren't counted, tick **Close without a full count** to go ahead anyway.",
        ] },
      ],
      related: ["seasons", "inventory"],
    },

    inventory: {
      title: "Inventories (counting the floor)",
      intro: "Count the trays left in every lot, so the app matches the floor, then give leftover lots a home. Start one from the Seasons tab with **+ Take an inventory**.",
      sections: [
        { heading: "Which inventory", body: [
          "**End of season** (mid-September): count the old plugs, then give each leftover a home.",
          "**Winter** (November/December): count the older plugs again and record what moved outside, became [[stockPlants|stock plants]] or was dumped. Close the season after this one.",
          "**Other**: a count at any other time.",
          "It lists every lot on the floor from that season or older. Next year's crop (started from September on, or grown for next season's orders) isn't included.",
        ] },
        { heading: "1. Count", body: [
          "Walk the houses with the list (it's sorted by location) and type the trays left for each lot, 0 if it's gone. It saves as you go, and each count goes in the lot's [[trayLog|tray log]].",
          "**Find** looks for a lot, plant or location. Tick **Only lots not counted yet** to see what's left to do.",
          "You can stop and come back: **Done for now** keeps everything.",
        ] },
        { heading: "2. Leftovers", body: [
          "Lots with trays left but no order waiting. Give each one a home: **Allot…** (to a remaining or next-year order), **Move…** (e.g. outside for the winter), **Stock plants**, or **Dump…**.",
          "**Dump…** asks why, starting at **Cleanup cull** (extras nobody needs). Change it if the trays were diseased or damaged.",
          "Anything you keep as is stays on the floor as [[extras]].",
        ] },
        { heading: "Finishing", body: [
          "**Mark finished** when all counts are in. **Reopen this inventory** if you need to change something.",
        ] },
      ],
      keys: [
        { keys: "Enter or ↓", does: "Save this count and go down" },
        { keys: "↑", does: "Back up a lot" },
      ],
      related: ["seasons", "closeSeason", "logTrays"],
    },

    users: {
      title: "Users and permissions",
      intro: "Who can sign in, and what each role is allowed to see and change.",
      sections: [
        { heading: "People", body: [
          "**Add a person** makes an account with a [[role]]. Give them the temporary password shown: they pick their own the first time they sign in.",
          "To change someone's username, click in their **Username** box, type the new one and press Enter (Escape puts it back). They sign in with the new one from then on; their password stays the same. This works for the Owner's account too.",
          "Forgot their password? **Reset password** gives a temporary one and signs them out everywhere.",
          "Switch an account off (the **Account** column) when someone leaves. Their name stays on their old records.",
          "**Pesticide licence** marks who is [[licensed]] (only the Owner and Administrator can change it).",
        ] },
        { heading: "Permissions", body: [
          "One row per screen or action, one column per role. **Edit** can see and change it, **View** can only look, **None** hides it. Single actions are **Yes** or **No**.",
          "Changes take effect straight away and are kept in the history.",
          "The Owner always has everything. Only the Owner can change the Administrator column.",
          "Tick **Show items that aren't built yet** to set permissions ahead for things coming later.",
        ] },
        { heading: "Sign-in history", body: [
          "Who signed in and when, wrong passwords and switched-off accounts, and the network address it came from.",
        ] },
      ],
      related: ["start"],
    },

    backups: {
      title: "Backups",
      intro: "Every night the app saves a full [[backup]] of its data. This page shows whether that's working, and lets you make a copy, test one or restore one.",
      sections: [
        { heading: "Is everything OK?", body: [
          "The coloured box at the top is the health check. **Green**: copies are being made and the last test passed. **Yellow**: working, but something needs a look. **Red**: something is wrong, for example no copy in the last two days.",
          "Each problem says what to do about it. When backups are red, a **Backups need attention** button also shows at the top of every page.",
          "If the box says the copies are only on the same machine as the app, ask whoever set up the server to point the backups folder at a OneDrive or SharePoint folder, so a copy lives somewhere else too.",
        ] },
        { heading: "Back up now", body: [
          "Makes a copy straight away. Use it before something big, like closing a season or a large import. The app checks the copy can be read back before saving it.",
        ] },
        { heading: "Test a copy", body: [
          "**Test** loads the copy into a throw-away database, counts the orders, lots, plants and spray records inside, and then throws it away. Nothing in the app changes.",
          "The counts are shown next to what's in the app now, so you can see it's all there. Test the newest copy about once a month.",
        ] },
        { heading: "Restore", body: [
          "Only for when something has gone badly wrong. See [[guide:restore|Restoring a backup]] before you do it.",
        ] },
        { heading: "Where the copies are", body: [
          "The folder is shown under the health box. Copies older than 30 days are cleared out by themselves. A [[safetyCopy]] made before a restore is named \"before-restore\".",
          "If the app won't open at all, the copies are still in that folder. The restore guide on GitHub (docs/RESTORE.md) explains how to restore without the app.",
        ] },
      ],
      related: ["restore", "seasons"],
    },

    restore: {
      title: "Restoring a backup",
      intro: "Restoring puts ALL the app's data back to how it was when a copy was made. Use it only when something has gone badly wrong.",
      sections: [
        { heading: "Before you start", body: [
          "Anything entered after the copy was made will be gone from the app, for everyone. Write down anything important that was entered since.",
          "Ask everyone to stop using the app until you're done (it takes about a minute).",
          "Not sure a copy is good? Press **Test** on it first. Testing never changes anything.",
        ] },
        { heading: "Doing it", body: [
          "On the Backups page, press **Restore…** next to the copy you want, type RESTORE and press **Restore this copy**.",
          "First the app saves a [[safetyCopy]] of today's data. Then it swaps in the old copy all at once: if anything goes wrong part way, nothing changes.",
          "When it's done, press **Reload the app**. People and passwords are back to how they were in that copy, so you may need to sign in again.",
        ] },
        { heading: "Restored the wrong copy?", body: [
          "Restore the safety copy (it's named \"before-restore\" and is at the top of the list). That puts everything back to just before your restore.",
        ] },
        { heading: "The app won't open", body: [
          "The step-by-step for that is in the restore guide on GitHub (docs/RESTORE.md). It uses one command to restore from the server.",
        ] },
      ],
      related: ["backups"],
    },

    words: {
      title: "Words we use",
      intro: "Every underlined word in the app, explained.",
      sections: [],
      related: ["start"],
    },
  },
};
