# Just Spuds Aylesbury

```bash
npm install
npm run dev        # http://localhost:5174
npm test           # exercises the real store modules (stock, roles, till, checkout, sync, VAT),
                   # then runs the sign-in SQL in real Postgres (PGlite) and the app against it
node scripts/probe-sync-readonly.mjs   # read-only check that the live Supabase queries are valid
```

## Going live — the short version

Open **`/admin` → 🚀 Go-Live** on the owner's laptop. It checks everything live
and links to each fix:

1. **All devices in sync** — green once the laptop has talked to Supabase.
2. **Switch on server sign-in** (see *Staff sign-in on the server* below). It
   retires the starter PINs that ship with the public source code, moves PIN
   checks to the database and makes every till, kitchen screen and phone pair
   once with a code.
3. **Business details** — shop phone, address and (only if VAT-registered) the
   VAT number. Receipts, the website footer and "call the shop" links use them.
4. Set **opening hours** (Store Ops) and check **menu prices, VAT rates and
   stock counts** (Product Studio). Cold takeaway food is usually 0% VAT — ask
   the accountant, then set it per product.
5. On each till: ⚙️ → connect the USB printer, test the drawer. Optionally add
   `public/sounds/new-order.mp3` for your own alarm sound.
6. **Send 2 test orders** and practise Accept / Decline on the kitchen screen.
   Test orders are marked TEST and never counted anywhere.
7. **Launch day, before opening the till:** press **Start trading fresh**. Every
   device drops pre-launch orders, shifts, timecards and audit entries (menu,
   stock, staff and settings are kept). Then **switch online ordering on**.

Every staff device needs to be paired (server sign-in) or have one sign-in with
a staff PIN to become a "staff device" — after that it receives all orders even
while its PIN screen is locked (the kitchen tablet keeps ringing).

That's it. **No asset step is required** — see below.

## Images just work now

Earlier builds expected you to download the photographs first, and if you
didn't, every image slot showed a grey placeholder. That was a bad design.

`src/data/images.ts` now maps each image to its source on the generator's CDN,
and `SmartImage` loads that by default. Nothing to run, nothing to download.

If you *do* want the files served from your own domain — faster, and not
dependent on someone else's CDN staying up — run:

```bash
npm run assets     # downloads all 17 into public/assets
```

Once a local copy exists it's used automatically. The order is: local file →
CDN → neutral placeholder. Three levels, so an image slot can only look broken
if all three fail.

## Pages

Real routes, not anchors on one long page:

| Route          | What's there                                          |
|----------------|-------------------------------------------------------|
| `/`            | Hero, three signature spuds, build teaser, story teaser |
| `/menu`        | Full menu, sticky category rail, spuds as a picture grid, everything else typeset |
| `/menu/:id`    | Product page — extras, sauces, meal upgrade, quantity, related items |
| `/build`       | Build a spud                                           |
| `/story`       | 1239 charter, Victorian street trade, the offer        |
| `/find-us`     | Address, directions, order-ahead card                  |
| `/track/:id`   | Live order tracking                                    |
| anything else  | 404                                                    |

### Staff portals

Full-screen, no customer chrome. Sign in at `/login` with a PIN; each role
lands on its own portal and the shop-floor gates accept every shop-floor role.

| Route     | Who                                      |
|-----------|------------------------------------------|
| `/pos`    | Till — cashiers and up                   |
| `/staff`  | Kitchen display — kitchen staff and up   |
| `/admin`  | Reports, stock, menu, staff, audit — supervisors and up |
| `/driver` | Courier hub                              |
| `/cfd`    | Customer-facing display for the till     |

Staff and PINs are managed in **Admin › Staff Accounts** (drivers in
**Drivers & Fleet**). PINs are never shown. Until server sign-in is switched on
(below) they are salted hashes in a shared document and the starter accounts'
PINs are in `src/services/staffRoster.ts`; once it is on, the starter PINs stop
working and PINs live only in the database.

Manager-only actions on the till (refunds, no-sale, settings, price override,
voiding a sent item) prompt for a supervisor-or-above PIN. Till settings (auto
receipt, drawer kick, siren, tap sounds, blind cash count, tip prompt, default
float, USB printer) live behind ⚙️ on the till and sync to every open till tab.

### Receipt printer

The till prints the moment a sale is paid — no preview to click through.
"Order" (pay later) and new web orders print the kitchen ticket instead (no
prices, order number large). Every slip comes from one layout
(`src/services/receiptDoc.ts`): shop → order type & number → date, till,
server → items with options → totals → cash & change → VAT → customer
details (web / phone only) → thank you. It is drawn 72 mm wide (the printable
part of an 80 mm roll; 48 mm for 58 mm), which is why older receipts were cut
off or shrunk. Close till prints a compact Z-read; the full report stays on
screen.

Set up per till in ⚙️ › Receipt printer (saved on that device only):

- **Windows printer (recommended).** Make the receipt printer the Windows
  default printer, then start the till from the shortcut shown there
  (`msedge.exe --kiosk-printing --app=https://pos.justspuds.uk`). With that
  flag the browser prints straight to the default printer with no "choose a
  printer" box. Turn on "open cash drawer" in the printer's own printing
  preferences.
- **USB direct / Serial–Bluetooth.** Chrome or Edge talk to the printer
  themselves (ESC/POS): instant, auto-cut, drawer kick, reconnects by itself.
  On Windows a USB printer with its normal driver installed can't be reached
  this way — use the Windows printer route, or swap the driver to WinUSB.
- **Test print** prints a ruler line: if it wraps or is cut off, pick the
  smaller paper setting.

**PIN policy.** Staff sign in by PIN only — there is no email/password staff
login, no on-screen PIN hints and no tap-to-sign-in profiles. Changing
someone's PIN (or disabling them) signs them out on every device. The till
locks itself after 5 idle minutes (⚙️ to change; optional "lock after every
sale"). "Manual fix" (changing an order's payment or total) is a manager-only
tool. With server sign-in on (below), PINs are 4–8 digits and 6–8 for
supervisors and managers; repeated, sequential and well-known PINs (including
the old starter PINs) are refused.

### Everyday sign-in (EPOS-style)

- **Each shop device is set up once** with a manager's pairing code. Pairing
  also asks what it is: main till, second till, kitchen screen or a personal
  phone / laptop. There is no second "enrol this terminal" form.
- **Till:** one screen — tap your name or just type your PIN. The PIN decides
  what you may do (there is no "Manager / Counter staff" choice any more).
- **Back office** is on the till's own address too (`pos.justspuds.uk/admin`).
  A manager or owner signed in on the till opens it without typing their PIN
  again; it closes when they sign off, when the till locks itself and after
  15 idle minutes. Cashiers get "Managers only". A shop with an Admin master
  passkey still enters the passkey there. `admin.justspuds.uk` stays for the
  owner's own laptop or phone.
- **Kitchen screen:** a device paired as the kitchen screen opens straight on
  the orders with no PIN (like an EPOS / Foodhub kitchen display).
- **Close till:** after the Z-read the till signs off ("Till closed for the
  day"); the next shift is opened with its float at the first sign-in.
- Admin › Go-live lists the sample staff the till came with until they are
  disabled.

### Staff sign-in on the server

`supabase/migrations/20261028_staff_security.sql` moves PINs off the browser:

- **The database checks PINs.** They are stored as HMAC-SHA256 with a secret
  key that never leaves the database, in a schema the website's public key
  can't read. The public staff and driver lists carry no PIN data any more.
- **Only paired devices can try a PIN.** A manager makes a one-time code in
  **Admin › Staff Accounts › Paired devices** (8 characters, 15 minutes); typing
  it on a till, kitchen screen or phone gives that device its own secret
  token. Unpairing a lost device there signs out everyone on it.
- **Wrong PINs lock the device on the server:** 5 in a row → 30 s, doubling to
  15 min; 25 in a row blocks it until a manager presses Unblock.
- **Temporary PINs.** A PIN a manager sets for someone else is temporary: that
  person must choose their own at their first sign-in, and a temporary PIN
  can't approve refunds or voids. Sessions are checked with the server every
  minute, so a disabled account or changed PIN signs out everywhere.
- **Offline.** If the internet drops, people who signed in on that device in
  the last 7 days can still sign in there (a slow PBKDF2 copy of their own PIN
  is kept on that device only). Everyone else waits for the connection.
- **Settings table locked.** The public key can read the shop's public
  documents (menu, prices, hours) and nothing else, and can't write at all.
  Private documents (till list, blocked customers, shifts, timecards, audit
  log) and every write go through functions that check the device's token.
- The admin tab also lists recent sign-ins, wrong PINs and PIN changes.

**Switching it on (once, in this order):**

1. Deploy the app version that contains the migration file. It keeps using
   the old sign-in until step 2, so nothing changes yet.
2. Supabase › **SQL Editor** › New query › paste the whole file › **Run**. The
   results panel shows a **temporary PIN** for each owner/manager account and a
   **pairing code** (24 hours, up to 5 devices). Copy them somewhere safe.
   (Running it before step 1 would lock the old app out — deploy first.)
3. On the counter till open the till page → **Pair this device** → enter the
   code, name it and pick what it is → sign in with the owner's temporary PIN →
   choose a new PIN (6–8 digits).
4. Pair the kitchen screen and any other device the same way (or make a fresh
   code in Admin), then set a temporary PIN for each member of staff and each
   driver in Admin. They choose their own at first sign-in.

Every open device switches over by itself within a few minutes (or on reload)
and asks to be paired. Re-running the SQL is safe: it keeps PINs and devices
and only prints a new pairing code. Emergencies, from the SQL editor:
`select jsp_private.reset_pin('usr-owner-1');` (new temporary PIN) and
`select jsp_private.new_pairing_code();`.

**Screens.** Everything works from a phone up to a kitchen monitor. Below
1024px the till turns into a tablet layout: categories become a swipeable
strip, the ticket lives in a bottom sheet opened from the sticky total bar,
and the toolbar scrolls sideways instead of clipping. The KDS shows four
columns on a 1366px screen and stacks on a phone; admin tables scroll inside
their cards.

### Orders and stock on the server

`supabase/migrations/20261120_orders_server.sql` (run after the staff sign-in
migration) closes the orders table to the website's public key — before it,
anyone holding that key could read every customer's name, phone and address.

- **Placing an order** goes through `jsp_customer_order_save`. The server
  checks it before it exists: ordering on, kitchen not paused, phone not
  blocked, every item on the online menu, prices never below the menu (the
  cheaper till price can't be claimed), voucher valid and capped, delivery
  minimum, fee, postcode area and distance, and **stock taken atomically** —
  two customers cannot both buy the last one. A new order is always "placed"
  and unpaid, whatever the browser sent. Six orders from one phone in half an
  hour is the limit.
- **Checkout waits for the answer.** A refusal (sold out, prices changed, shop
  closed) shows on the checkout screen and leaves nothing on the phone. If the
  shop can't be reached the order waits on the phone and is placed when it
  can; a refusal then shows on its tracking page.
- **Tracking key.** The server returns a key per order, kept in that browser.
  Reading the order, cancelling it (only while "placed" — the stock goes back)
  and leaving a review (only once complete) need the key; any other edit from
  a browser is ignored and the kitchen's copy replaces it. *Track on another
  phone* works with the order number (or just its digits) plus the phone's last
  four digits, the postcode or the email, with guessing cut off.
- **Staff devices** read and write orders and stock through functions that
  check the device is paired; an older copy of an order never overwrites a
  newer one.
- **Live updates** come from `order_events` — order number and status only,
  no personal details — which tells screens to fetch the order properly.
- Stock counts stay publicly readable so the menu can show "sold out".

Switching it on: deploy the app first (it uses the old path until the SQL has
run and switches by itself within minutes), then run the file in the Supabase
SQL editor at a quiet time. Orders already being tracked on customers' phones
lose live tracking — those phones hold no key — but can be found again with
*Track on another phone*.

Not yet on the server: opening hours (the website and staff screens enforce
them), prices of extras on wraps / rice boxes / paninis (their lists live in
code, not in a shared document — staff screens still flag an underpriced
order), and per-person permission checks on menu and settings changes (any
paired device may write them).

### Till flow (modelled on the shop's EPOS Now till)

Staff move from EPOS Now, so the screens follow it: Home tiles → category →
item, an item pop-up with tabs, a payment screen, Orders, a ☰ side menu and a
Close Till screen that prints the end-of-day report.

- **Ring up** from the Home category tiles (EPOS: HOME › JUST SPUDS), the
  category strip, ★ Favourites (popular flags + last 30 days' best sellers),
  search or a barcode scan. Sold-out items (stock, or 86'd on the kitchen
  screen) can't be rung up. A second plain drink just bumps the quantity.
- **Item pop-up** (`components/pos/ItemOptionsWizard.tsx`): Complimentary
  (butter, leave-offs, kitchen requests, note, rush) → Spud Toppings → Sauces →
  Make It A Meal, with Previous / Next and Add always one tap away. Toppings
  and the meal deal are charged from the menu (the same list the website uses),
  so the till, website and report never disagree. Unsent lines can be edited.
- **Function keys** under the ticket: Misc item, Print bill, Hold, No sale,
  Discount, Gratuity, Petty cash, Adjust float — then **Delete** (manager PIN,
  logged as a void), **Order** (send to the kitchen, pay on collection) and **Pay**.
- **Payment screen** (`PaymentScreen.tsx`) replaces the products while the
  ticket stays visible: numpad, quick cash (Exact, next £, round notes) and Pay
  by Cash / Card / More (payment link). Part payments add up until nothing is
  left — e.g. £5 cash then the rest on card. Tabs: Discount (over 20% needs a
  manager), Split by item (the rest goes to Held), Split by guest. Card payments
  are taken on the shop's own card machine: key the amount in, tap **Approved**.
- **Orders** (`OrdersScreen.tsx`): Held (kept on the device, survive a reload),
  Open (sent but unpaid — including website pickups, which are paid at the
  counter) and Complete (date filter, search, staff and tender columns, receipt,
  refund with amount / reason / cash-or-card and a manager PIN).
- **☰ menu** (`TillSideMenu.tsx`): Adjust float, Petty cash, Tip out, No sale,
  X read, Close till, past reports, Stock & sold out, Orders, reprint, clock,
  customer display, shortcuts, Back office, settings (till name) and Cloud sync
  with the last sync time.
- **Close till** (`CloseTillScreen.tsx`): checklist (unsynced sales, open
  orders, held tickets, cash up, card machine total), then **Print & close**,
  which freezes the report on the shift. Only unpaid orders stop a close.
  **Counting the drawer is optional** — most days the shop closes on the
  figures the till worked out. Count it (the ⌨ Count button, note by note) and
  the report gains counted / expected / variance for the drawer and the card
  machine; skip it and the report says *not counted* rather than inventing a
  £0.00 count and a whole day's shortfall.
- **Time clock** (⏱️) from the PIN gate; timecards in Admin › Staff.
- Keyboard: `F4`/`F5` pay, `F8` order, `F9` hold, `F2`, `/` or `Ctrl+K` search,
  `Enter` = cash for the amount shown on the payment screen, `Esc` back.

### End-of-day report (`services/endOfDayReport.ts`)

The printed Z-report has the sections of the EPOS Now one: cash drawer (float,
withdrawn / deposited, petty cash, tip outs, cash sales and refunds, expected,
counted, over / short), tender (counted / taken / variance for cash, card and
payment links), sales breakdown, wet / dry, sales by product (toppings and
"Make It A Meal" on their own lines), sales by employee, refunds, sales by
category, voids, tax and sales by hour. It's built from the till's own sale log
(each sale records the cashier and how it was paid) and frozen on the shift
when the till closes. The same report is the X read during the day, and Admin
› Reports › Till Shifts reprints any closed day. It prints through a body-level
80mm slip (`components/PrintSlip.tsx`) so a long report runs over several
pages instead of being cut off at the first.

### The day's money, and where the owner sees it

Three views, each answering a different question:

| Where | What it covers |
|-------|----------------|
| **Till › Close till** (and its printed Z-report) | One shift on one till: what that drawer took, by tender, product, category, hour and cashier. Website pick-ups count as takings once they are paid on the till. Deliveries paid to a driver at the door during the shift are shown on their own (cash with drivers / card on the driver's machine, plus any still out) — that money never passed through the drawer, so it is not in the expected cash; the close checklist reminds you to collect it. |
| **Admin › Z-Report** (header button) | **One trading day across the whole shop** — website, till, phone and counter together, with "where the orders came from", tenders and VAT. Takings follow what was *paid for*: a counter sale is paid and handed over at once and is never marked "collected". Orders placed today and not paid for yet (a website pick-up waiting to be settled) are listed separately as *still to be paid for*. |
| **Admin › Reports & Sales** | Any period (today / yesterday / 7 / 30 days): revenue by channel, tender reconciliation, product profitability, CSV export. **Admin › Reports › Till Shifts** keeps every closed shift and reprints its Z-report. |

### New online order alarm (KDS, till and admin)

When a customer places a web order every staff screen raises it and the alarm
**keeps ringing until someone accepts, declines or silences it** — the way a
Deliveroo tablet or a Subway KDS behaves.

- **KDS** (`/staff`) shows a full-screen alert with the whole ticket: Accept /
  Accept & Print / Decline / Silence. `Enter` accepts the order in front; with
  several waiting, "Accept all" clears the queue. The PIN screen shows a
  "N new orders waiting" banner so a locked tablet still rings.
- **Till** shows the red "Online Orders Pending" button → Accept & Print or
  Silence. **Admin** gets a banner with one-tap Accept and a "N new" badge on
  Live Orders.
- Accepting anywhere (or a cancellation) silences every other screen. A
  silenced order stays in the New column and never re-rings, even after a
  reload. Several tabs on one PC share one sound (Web Locks) so it never doubles.
- **The sound:** drop the store's file at `public/sounds/new-order.mp3` (or
  `.wav` / `.ogg`); a manager can also upload a per-device sound, set the
  volume and test it from KDS 🔔 ⚙️, Till ⚙️ → *New order alert sound*, or
  Admin → *Alert Sound*. With no file the built-in two-tone siren plays. The
  on/off switch is the till's "Online order siren" setting.
- Browsers only allow sound after the first tap on the page; the alert shows
  "Tap anywhere to enable sound" until then.

### Order rules (enforced in the stores, not just the buttons)

- **Web checkout** (`services/checkout.ts`) re-checks everything itself:
  ordering switched on, trading hours and last-orders cutoffs, kitchen pause,
  stock and channel, delivery postcode and minimum basket, and it re-prices the
  basket from the live menu — stale prices, a voucher that no longer applies or
  a smuggled price override are corrected, never trusted.
- **Customer details** (`services/customerVerification.ts`): a name needs two
  letters in any script and no digits; a phone must be a UK mobile or 01 / 02 /
  03 landline, and six of the same digit in a row is refused; a delivery
  address needs a door number (or named building) *and* a street. A delivery
  postcode must be in HP17–HP22, must exist, and must be **within the delivery
  radius** — checkout asks Postcodes.io (Royal Mail data, free) for the
  postcode and its coordinates, refuses one that does not exist or is further
  from Market Square than the radius set in *Admin › Store & Delivery Ops*
  (default 5 km, the town), and stores the coordinates on the order for the
  driver. If the lookup is down the order goes through on the format check.
  The blocked-numbers list is checked on the normalised number, so `+44`,
  `44…` and `07…` spellings all match. The owner chose free tools only, so the
  phone is a format check (no SMS code) and the street is typed, not picked
  from a paid address list.
- **Delivery and service charge** come from one rule (`deliveryCharges()` in
  `services/deliverySettingsStore.ts`): the fee and free-delivery threshold set
  in *Admin › Store & Delivery Ops* plus the 49p service charge — the same for
  the website and for phone orders staff enter.
- **Pre-orders** (`utils/scheduling.ts`) only offer slots the kitchen is open
  for, from the hours in *Admin › Store Ops*: never in the past (20 min lead for
  pick-up, 40 for delivery), never on a closed day, never after last orders.
  Checkout re-checks the slot, and orders store the calendar date ("Thu 9 Oct"),
  so "Tomorrow" still reads right after midnight.
- **First-order voucher** (`FIRSTSPUD`): refused on a browser that has ordered
  before, and the order records which voucher made a discount. If someone clears
  their browser to use it again, the kitchen card, new-order alarm and admin
  order drawer flag that the phone number has ordered before.
- **Status changes**: cancelled and completed orders are final; an order still
  waiting for payment at the counter — a till/phone open check or a website
  pickup — cannot be "completed" from the kitchen (the card says *take payment
  on the till*), so no sale slips past the shift and the drawer.
- **Two prices per item** (`sellPrice()` in `data/menu.ts`): every item has a
  **website price**, and optionally a different **till price** for the counter
  (Admin › Product Studio › *Charge a different price at the till*). Set one and
  the till — including phone and counter orders staff ring up — charges it,
  while the website keeps its own; leave it blank and one price serves both, so
  changing the price changes both. Web orders are still re-priced against the
  website price at checkout, so the cheaper counter price can never be claimed
  online. A category-wide price rise moves both by the same amount. Toppings,
  sauces and the meal deal cost the same on either channel.
- **Spud toppings** use the shop's counter prices (beans / cheese / slaw £1,
  three cheese £1.50, onions 50p, chicken / tuna £1.50, chilli £2). Older saved
  lists move to them once (`migrateSpudExtras`), published only after a staff
  device has the shop's current copy; prices the owner sets afterwards stick.
- **Cancel / refund**: an order cancels once (stock comes back once); refunds
  are capped at what's left to refund; cash refunds reduce the drawer's
  expected cash and show on the Z-report; a shift can't close over unpaid checks.
- **Customers** can cancel from the tracking page only until the kitchen
  accepts — after that it's a phone call.
- **Allergen filter** (`utils/allergens.ts`, the 14 UK allergens): an item is
  shown as safe only if its allergen list is filled in and names none of the
  ticked allergens (with synonyms — "wheat" counts as gluten, "milk" as dairy).
  Items with no allergen data are never shown as safe; they say *Ask staff
  before ordering*.
- **Spud Club** (`services/loyaltyStore.ts`): everyone starts at 0. Online
  orders earn 10 points per £1 and a stamp only once they are collected or
  delivered (cancelled orders earn nothing); 6 stamps issue a free-spud voucher.
  Claiming a reward makes a one-off code (`FREESPUD-XXXXXX`), checked at
  checkout like any voucher and spent once. The reward names are not shop-wide
  promo codes. Points live in that browser only.
- **Admin › Live Orders**: click any row for the full order (ticket, customer,
  payment, timeline, notes) with one-tap next-step / print / cancel.

### One shop, many devices (`services/cloudSync.ts`)

Every store is local-first — instant, and it keeps working offline — and a sync
engine keeps the devices in step through Supabase, using tables that already
exist (no migration needed):

| What | Where | How |
|------|-------|-----|
| Orders | `orders` | Outbox that survives reloads; retried until the server has them. Newest copy wins. Customer phones only ever hold their own orders. |
| Menu, prices, sold-out flags, hours, online switch, kitchen pause, promos, drivers, staff roster, blacklist hashes | `delivery_settings` (used as a key/value store) | Whole documents, last write wins. Only staff devices publish. |
| Stock counts | `menu_stock` | One row per product, changed by deltas so two tills selling at once both count. |
| Till shifts (Z-reports), timecards, audit log | `delivery_settings` rows | Staff devices only; the owner sees every till's Z-reports and voids from anywhere. |

Staff screens get changes instantly (realtime) and poll every 20 s as a
backstop; customer browsers poll. Every staff header shows a **Synced /
Offline · N waiting** pill — tap it to sync now.

**Security — what's left.** With both migrations run, no table can be written
with the public key and no customer details can be read with it (see *Orders
and stock on the server*). Still to do: writes from a paired device are trusted
per device — checking the signed-in person's role on the server for menu,
price and settings changes — and opening hours on the server.

**Till enrolment.** With server sign-in, pairing a device as a till or kitchen
screen also enrols it. Without it, a new till or kitchen screen enrols with one
owner PIN. Either way the device first loads the shop's till list from the
server, and refuses if it can't, so enrolling never wipes the other tills or
the admin passkey. Only a till (not a kitchen screen) can become the master
till. The admin console also checks the server before it lets anyone in, and
asks for the passkey when one is set.

### VAT

VAT comes from each product's own rate (Product Studio), not a flat 20%: cold
takeaway food can be 0%, anything eaten in is standard-rated, discounts are
spread across the goods they apply to, delivery/service charges are standard,
and tips are outside VAT. The till, receipts and customer display show VAT only
when a VAT number is set.

### Adding, changing and removing food (Admin › Product Studio)

The menu is the shop's, not the code's: everything below is edited in the
browser and reaches every till, kitchen screen and phone within seconds.

- **Add** — *Product Studio › ➕ Add New Menu Item*: name, category (or **+ Add
  New** for a brand-new one), website price (and a till price if the counter
  charges differently), portion, description, photo (upload or pick one),
  included fillings, which extra toppings it may have, dietary flags, the 14
  allergens, calories and macros, and the EPOS fields (barcode, cost price, VAT
  rate, stock, low-stock level, where it sells). Prices take any penny amount.
- **Change** — *Edit Item* on the card. The live preview on the right shows the
  customer's menu card as you type.
- **Remove** — *Delete* on the card, with a confirmation. Sold out for today
  instead? Use the green/red **In Stock / 86'd** button, or 86 it from the
  kitchen screen; it comes back when restocked.
- **A whole category at once** — *Toppings & Sauces* edits extras and their
  prices; the price tools in Product Studio raise or drop a category together.

### Stock and channels

Every product carries `stockQuantity`, `lowStockThreshold` and
`channelVisibility` (`all` / `in_store_only` / `online_only`). Web, till and
phone orders all deduct from the same count; cancellations put it back. A
product that runs out goes off sale automatically and comes back when
restocked — but a manual 86 by a manager survives both. In-store exclusives
never appear on the public menu (a direct link 404s) and online-only items
never appear on the till grid.

`public/_redirects` and `vercel.json` are included so deep links survive a
static host. Without one of those, refreshing on `/menu` 404s.

## Every screen size

The site is checked at 320 px phones up to 1920 px screens, including phones
turned sideways (a `short:` Tailwind variant hides the promo bar and tab bar
there) and the iPad-landscape till. A few rules keep it that way:

- `--header-h`, `--dock-h`, `--orderbar-h` and `--consent-h` are live CSS
  variables (`hooks/useCssVarHeight.ts`) — sticky bars, anchors, the order-status
  card and the footer spacer sit against the real header and bottom bars.
- `html`/`body` use `overflow-x: clip`, not `hidden` (hidden broke every
  `position: sticky`). Fix sideways overflow at its source; on mobile grids use
  `grid-cols-1` (an implicit column grows to its widest `truncate` text).
- Full-screen pop-ups scroll: overlays are `overflow-y-auto` with
  `[align-items:safe_center]`, so a tall pop-up starts at the top instead of
  losing its header and buttons off both ends.
- Floating bars hide while a dialog is open (`hooks/useModalOpen.ts`).
- Till, kitchen and admin keep everyday buttons in the top bar and the rest
  under **More**, so the bar never runs off a tablet.

Google Analytics runs only after a visitor accepts the cookie bar
(`components/CookieConsent.tsx`, UK PECR) and never on staff screens; the
footer's *Cookie settings* link asks again. Opening hours shown anywhere on the
site come from *Admin › Store Ops* (`hooks/useOpeningHours.ts`).

## Ordering flow

The thing a takeaway site has to get right is the path from *looking* to
*ordering*, so:

- **A persistent order rail** slides up from the bottom the moment anything is
  added, on every page, showing count and running total. It's the single most
  useful component here.
- **Product pages** carry the whole configuration — extras with prices, free
  sauces, the £1.95 meal upgrade, quantity — and the button shows the real total
  before you commit.
- **Related items** at the bottom of every product page keep the basket growing.
- Every dead end routes somewhere useful: the empty cart links to the menu, 404
  links to the menu, the find-us card starts an order.

## Design

**Fraunces**, a variable serif, with optical sizing at 120 and the SOFT and WONK
axes raised so headings read as drawn rather than set. Inter for UI. Second
lines go italic.

Greyscale only — near-black `#0A0A0B` through paper `#F0EFED`. No chromatic
accent anywhere. The food is the only colour, which is the point.

A fixed film-grain plate sits over everything; it's what stops flat greys
looking like unstyled divs. Photographs wipe open behind a travelling clip-path
while counter-scaling inside, so the subject holds still as the mask moves.

## Photography, not CG

CG food was removed entirely, along with three.js, fiber and drei — browser-
rendered food reads as CG no matter how much effort goes in. Every item on the
menu now has its own photograph instead, shot to one spec: round matte charcoal
ceramic carrying the JUST SPUDS label, single soft key light from upper left,
seamless dark ground, restrained near-monochrome grade.

The only 3D left is abstract: a raymarched signed-distance field in
`src/gl/`, drawn in raw WebGL2 as a background of light and form. It falls back
to the CSS mesh if the context is missing, the shader fails to compile, or the
context is lost.

## Motion

`ProductStage` treats a photograph as an object on a lit stage rather than as
wallpaper — pointer tilt with inertia, an idle float, and (on the hero only)
scroll-linked recession. Transforms are written straight to `style` inside one
rAF loop; routing them through React state would re-render the page every frame.

`NameBand` runs the menu across the screen in giant type. Each name is a real
link, and only the first pass is exposed to assistive tech — the repeats that
make the loop seamless are `aria-hidden` with `tabIndex={-1}`.

Route changes fade and lift via `AnimatePresence` in `Layout`. It reads the
outlet with `useOutlet()` so the outgoing page keeps its own content while it
leaves, and defers the scroll reset to `onExitComplete` so nothing jumps
mid-transition.

Everything above is disabled under `prefers-reduced-motion`.

## Menu data

`src/data/menu.ts`, transcribed from the in-store boards — 7 spuds, 7 baguettes,
3 paninis, 3 salads, 8 hot drinks, 8 cold drinks, 8 snacks, plus toppings,
extras, sauces and the meal upgrade. Counts and from-prices shown on the site
are derived from this file at render time, so the pages cannot drift out of
step with the boards. Handwritten board prices were used over the
printed ones they covered. `UNCONFIRMED` lists the two things the photos
couldn't settle.

## Not connected

- **Payment** — `src/services/checkout.ts` returns an honest "not connected"
  result. Swap a provider in via `setCheckoutProvider()`.
- **Social links, phone, opening hours** — `null` in `src/data/site.ts`.
