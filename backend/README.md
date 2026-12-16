# Apartment Management — Backend

## Run it

```
cd backend
npm install
node server.js
```

Server starts at http://localhost:3001 with **no building open**. Every
endpoint except `/buildings` and `/health` answers
`400 {"error": "...", "code": "NO_BUILDING"}` until one is opened:

```
curl -X POST localhost:3001/buildings -H 'Content-Type: application/json' -d '{"name":"ตึกทดสอบ"}'
curl -X POST localhost:3001/buildings/b1/open
```

Each building is its own file, `buildings/b<n>.db`. An `apartment.db` from
before there were buildings is moved in as `b1` on the first start.

## Files

- `db.js` — `openDatabase(file)` creates a building's tables; `db` is the open building
- `buildings.js` — which buildings exist and which is open; `requireBuilding`
- `routes/buildings.js` — the chooser's endpoints
- `building-look.js` — the colours and icons a building's card can have
- `backup.js` — copies a building to backups/<id>/ each time it is opened, keeps the last 30
- `routes/backups.js` — list backups and trigger one on demand
- `server.js` — starts the server, mounts the route files
- `routes/tenants.js` — /tenants endpoints
- `routes/units.js` — /units endpoints (including /units/vacant)
- `routes/leases.js` — /leases endpoints (including the double-booking check)
- `routes/presets.js` — /charge-presets, the quick-pick buttons for one-time charges

## Endpoints so far

### Buildings
Work with nothing open. Everything below them is for the open building only.
- `GET /buildings` — `{buildings: [{id, name, units, color, icon}], current}`; `current` is null on the chooser. A file that cannot be read has `unreadable: true`
- `POST /buildings` — `{name}`; makes the file with default settings, does not open it. 400 on a blank or already-used name
- `POST /buildings/close` — nothing open afterwards (204)
- `POST /buildings/:id/open` — closes the current one, backs this one up, opens it. 404 if no such building
- `PUT /buildings/:id/look` — `{color, icon}`, either or both, from the lists in `building-look.js`; returns the building as `GET /buildings` lists it. 400 for an id not on the list
- `DELETE /buildings/:id` — `{name}` typed in full (the id, for an unreadable file). 400 if it does not match or the building is open. The file moves to `buildings-deleted/` (204)

### Tenants
- `GET /tenants` — list all
- `GET /tenants/:id` — one tenant
- `POST /tenants` — create
- `PUT /tenants/:id` — update; a key that is absent from the body keeps its current value, an empty string clears it
- `DELETE /tenants/:id` — delete (blocked if they have leases)

### Units
- `GET /units` — all rooms with occupancy status and any scheduled move-out
- `GET /units/vacant` — empty rooms only
- `GET /units/:id` — one unit
- `POST /units` — create
- `PUT /units/:id/mark` — the board's colour note on an empty room: `reserved`, `locked`, or `null` to clear
- `PUT /units/:id` — update
- `DELETE /units/:id` — delete (blocked if it has leases)

### Leases
- `GET /leases` — all leases with tenant and unit names
- `GET /leases/active` — current residents only
- `GET /leases/:id` — one lease, with its fees
- `POST /leases` — move a tenant in (blocks double-booking)
- `PUT /leases/:id/end` — move a tenant out
- `PUT /leases/:id` — correct lease details, including the move-out date of a lease that has already ended (send `end_date: null` to cancel a scheduled move-out); refuses a change that would overlap another lease on the same room
- `DELETE /leases/:id` — delete (blocked if it has bills)

### Meter readings
- `GET /readings?period=2026-08` — all rooms for a month (null = not entered yet)
- `GET /readings/previous/:unitId/:period` — last month's numbers, for auto-fill
- `GET /readings/history/:unitId` — every reading for one room
- `GET /readings/year/2026` — a year of usage for every room: `{ year, years, rooms:[{unit_id, unit_number, floor, water:[12], elec:[12]}] }`. Months with no reading, or one entered but unfinished, are `0`. `years` lists the years that have readings, so the picker needs no second call
- `POST /readings` — record a month (send `water_rollover`/`elec_rollover` when a dial wrapped)
- `POST /readings/import` — a month from a spreadsheet: `{period, rows:[{unit_id, water, electric, water_fix, elec_fix}]}`. `water`/`electric` are current readings; `null` leaves that meter as it is. `*_fix` is `'rollover'` or `'new_meter'`, required for a reading below last month and refused on one that is not. Refused per row: no such room, a room twice, not a number ≥ 0, both meters null, a room already billed that month. **All rows or none** — any refusal is a 400 naming every bad row, with `results` per row, and nothing is saved. Success is `{period, saved, results}`. Never creates a bill
- `PUT /readings/:id` — correct a reading (send `water_curr: null` / `elec_curr: null` explicitly to clear one)
- `DELETE /readings/:id`

### Fees
- `GET /fees/basis` — what a percentage fee can be a percentage of, with its Thai labels
- `GET /fees/types` — the fee catalogue (`?all=true` includes retired)
- `POST /fees/types` — add a new kind of fee
- `PUT /fees/types/:id` — rename, reprice, or retire
- `DELETE /fees/types/:id` — only if never used
- `GET /fees/lease` — every recurring fee on every lease
- `GET /fees/lease/:leaseId` — recurring fees for a tenant, in print order (`sort_order`, then fixed before share, then name)
- `POST /fees/lease` — attach a recurring fee
- `PUT /fees/lease/order` — `{lease_id, ids}`: every fee on that lease, top first, in the order the bill prints them. Refused (400) unless `ids` is exactly that lease's fees, each once. Returns the list in its new order. Declared before `/lease/:id`
- `PUT /fees/lease/:id` — change the amount
- `DELETE /fees/lease/:id` — stop charging it
- `GET /fees/onetime/:leaseId?period=2026-08` — one-time charges
- `POST /fees/onetime` — add a charge for one month only
- `PUT /fees/onetime/:id`
- `DELETE /fees/onetime/:id`

### One-time charge presets
Buttons that fill the add-charge form. A charge copies their text and amount through `POST /fees/onetime`; nothing refers back, so these can never change a charge or a bill.
- `GET /charge-presets` — the active ones, in button order
- `POST /charge-presets` — `{name, default_amount}`; 201, added at the end. 400 on a blank name, a non-number, or a name an active preset already has
- `PUT /charge-presets/order` — `{ids:[…]}`, every active preset exactly once; 400 otherwise
- `PUT /charge-presets/:id` — rename or reprice; partial, with `??`
- `DELETE /charge-presets/:id` — soft delete (`is_active = 0`); 204, 404 if already gone

### Bills
- `GET /bills?period=2026-08` — bills for a month, or all
- `GET /bills/:id` — one bill with its printable line items, and its receipt when one has been issued
- `GET /bills/preview/:leaseId/:period` — calculate without saving (`?prorate=true&days=11`, or `?waive_rent=true` for rent 0 with everything else as usual; not both)
- `GET /bills/example/:kind/:units` — what N units of water or electricity cost at today's rates, for the worked example on the settings screen
- `POST /bills` — generate and save (`prorate`, `prorate_days`, `waive_rent` as for the preview)
- `POST /bills/batch` — generate for several rooms at once, reporting each room it skipped and why
- `DELETE /bills/:id` — the receipt for it, if any, goes too

### Receipts
- `GET /receipts?period=2026-08` — receipts for a month, by the month the bill is for
- `POST /receipts` — issue one for a bill; returns the existing receipt if the bill already has one
- `POST /receipts/batch` — issue one for every bill of a month that has none; reports issued and skipped by room, and never gives a bill a second receipt
- `PUT /receipts/:id` — the note only
- `DELETE /receipts/:id` — cancel one; the bill goes back to unissued

There is deliberately no `DELETE`. See "Receipts are numbered" below.

### Settings
- `GET /settings` — utility rates, minimum charges, and meter digit counts
- `PUT /settings` — update one or several, e.g. `{"water_rate": 10}`. `export_folder` is one of the text keys: the export dialog remembers its folder there
- `GET /settings/period/:period` — is the minimum applied this month?
- `PUT /settings/period/:period` — turn the minimum on or off for a month
- `GET /settings/payment-qr` — `{image}`, the payment QR as a data URL, or `null`
- `PUT /settings/payment-qr` — `{image: 'data:image/png;base64,…'}`; PNG, JPEG or WebP, at most 1 MB, else 400. This path alone takes a body up to 2 MB (`server.js`); over that is 413
- `DELETE /settings/payment-qr` — remove it; 204

### Backups
- `GET /backups` — the open building's copies, newest first
- `POST /backups` — copy the open building now

### Other
- `GET /health` — check the server is alive

## Monthly workflow

1. `GET /readings?period=2026-09` to see which rooms still need numbers
2. For each room, `GET /readings/previous/...` to prefill, then `POST /readings`
3. Add any one-time charges via `POST /fees/onetime`
4. Set whether the minimum applies: `PUT /settings/period/2026-09`
5. `POST /bills/batch` with the chosen rooms

## Fees that are a share of the bill

A fee type is either a fixed amount or a share of something else on the same
bill — a service charge that moves with the electricity, say. Set `percent_of`
and `percent` on the fee type and `default_amount` is ignored; send
`percent_of: null` to turn it back into a fixed fee.

`percent_of` is one of `water`, `electricity`, `rent`, `utilities` (the two
together) or `subtotal`. Both are copied onto `lease_fees` when the fee is
attached, exactly as `amount` is, so repricing the catalogue never rewrites
what an existing tenant agreed to.

A share prints as `รายเดือน Monthly`, the same as a fixed fee: the working is
deliberately left off, so the bill shows the amount and not the arrangement
behind it.

`subtotal` is rent, both utilities, the fixed recurring fees and that month's
one-time charges — and never another share. That exclusion is what makes it
well defined: two shares on one bill are both a share of the same figure, so
neither depends on which was worked out first.

`fee-basis.js` holds the list and the labels, because `routes/fees.js` needs it
to refuse a basis it does not know and `routes/bills.js` needs it to work the
amount out. Two copies would drift, and the one that drifted would be pricing
a bill.

## How the minimum charge works

Water and electricity have separate figures. With a threshold of 5 units, a flat
amount of 100 baht, and a rate of 9 baht:

| Units used | Charge |
|---|---|
| 3 | 100 |
| 5 | 100 |
| 8 | 127 (100 + 3 x 9) |

Switched off for a month, the charge is simply units x rate.

## Backups

Opening a building copies its file into `backups/<id>/` with a timestamp,
keeping the most recent 30 for that building. To restore, stop the server, copy
a backup file over `buildings/<id>.db`, and start again.

A deleted building is not erased: its file is in `buildings-deleted/`, named
with its id, the date and its name. To bring it back, stop the server and copy
it into `buildings/` as `b<n>.db` with a number not used before.

Each building is a single file, so a backup is a plain file copy. Copy the folder
to a USB drive or cloud folder occasionally — a backup on the same failed disk is
not a backup.

## Errors are in Thai

Every message a `400` or `404` carries is written in Thai, because it is shown
to the user as it arrives. They name the specific thing —
`ห้อง 203 มีผู้เช่าอยู่แล้ว — สมชาย ใจดี (เข้าอยู่ 01/03/2026 ห้องว่างวันที่ 15/09/2026)`, not `Conflict`.

The skip reasons in the `POST /bills/batch` response are read on screen the
same way, so they are Thai too.

## Receipts have no number

A receipt is a document handed to a tenant after they pay. Nothing here records
that money arrived; there is no paid flag and no payment table, deliberately.

A receipt carries no identifier and no figures of its own. It is the paper form
of one bill: the room, the period, every line and the total come off the bill
when the page is drawn, and the only thing stored on the row is a note. Two
things follow, and they are the point rather than side effects.

Issuing can be undone. `DELETE /receipts/:id` removes the row and the bill goes
back to unissued. Nothing was spent, so nothing is lost by cancelling.

A corrected bill takes its receipt with it, through `ON DELETE CASCADE`.
Correcting a bill is a delete and an insert, so the old receipt goes and the
user issues again against the new figures. The tenant never ends up holding
paper the program disagrees with.

One bill has one receipt, so asking twice hands back the one that exists rather
than issuing a second.

## Bills are bilingual

Labels print as Thai then English: `ค่าเช่า Rent`. The working under each line is
Thai only. Fee names are whatever was typed, so type new fee types the same way.

Wording is frozen into `bill_items` when a bill is generated. Renaming a fee later
does not alter a bill already issued.

## Still to build

- Frontend (React)
- Printable bill output
