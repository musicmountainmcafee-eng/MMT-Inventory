# Apps Script copies

Reference copies of the Google Apps Script code behind the dashboard. The live
code is what's deployed in Apps Script; keep these in step when it changes.

| File | Apps Script project | Status |
|---|---|---|
| `MainSheet-Code.gs` | **MMT Warehouse** → Code.gs (web app ending `…BaBg/exec`) | **12.08 v1 (show notes Sheet: Create notes fills the new Sheet's Home tab with the show name, tech/open/close dates and the show's links) — in the repo, needs pasting + redeploy; includes 11.14 v2** · 11.14 v2 (cast sheets laid out like the Excel export: Set Changes, Presets, a tab per person, plus a Data tab for the cast page) · 11.14 v1 (first cast sheets; Mac deployed it Nov 14) · 10.28 v3 (getListsRev: lists show on other devices within ~10 s) · 10.28 v2 (one-change saves for to-dos and shopping: taskOps, shopOps) · 10.28 v1 (show photos from the website: getShowPhotos) · 10.17 v1 (editing together, who's here, big scripts split across cells, safer writes; any long value — KVStore, ShowNotes, Shopping, TeamConfig, CustomLinks, Cleaning — continues into the next cells instead of failing at 50,000 characters) |
| `Inventory-Code.gs` | New separate project for the Inventory tab and the public catalog | Deployed 10.16, saving on (`WRITES_ON = true`). inv-3: catalog read (no availability for the public) + staff key. inv-4 (10.16): several photos per item with notes (`Item_Photos` tab). inv-5 (10.17): Drops — a `Drop Inventory` tab (one row per drop, IDs like D009), first-time import, kinds/categories/map settings in KVStore row `drops`. inv-6: Shows column, edit several drops at once (bulkEditDrops). inv-7: **updates itself** from this repo when the dashboard's "Update now" is pressed (needs `inventory-appsscript.json` as its manifest and the Apps Script API turned on; steps at the top of the self-update section) · inv-8 (12.03): a resent save gets the first answer (no doubles), Remove/Restore (Status REMOVED), Not For Rent column, sets go out in batches (`Item_Loans` tab, How Many in the log) · inv-9 (12.04): the public catalog also lists drops (`drops` in the catalog answer; a drop with Not For Rent = Yes, or removed, stays out; no spots, notes or availability for the public) · inv-10 (12.04): Size and Description columns for set pieces (added the first time either is filled in), shown on the public catalogue · inv-11 (12.09): a change number that moves on with every save (kept in the script cache, inside the lock) and `action=rev`, a quick check that doesn't open the Sheet and also keeps the "who's here" list (cache only, nothing written to the Sheet); open dashboards ask every 4 s and fetch the catalogue when it moves |
| `ShowNotesDev.gs` | Show notes (dev) | — |

To update the main one: paste `MainSheet-Code.gs` over Code.gs, save, then
Deploy → Manage deployments → pencil → Version: New version → Deploy
(not "New deployment", which changes the web address).
The page `copy-sheet-script.html` has a Copy button for the same code.
