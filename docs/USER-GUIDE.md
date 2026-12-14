# Maria — User guide

Live site: https://maria.asolutions.uz

## Customers

1. **Menu** — filter by **All / Coffee / Bakery**. Press **Add**, then **+** / **−** to change how many.
   The **Cart** button at the top shows the number of items; the bar at the bottom shows the total and opens the cart.
2. **Cart** — change quantities with **+** / **−** (− at 1 removes the item) and press **Pay**.
   If you're not logged in the button says **Log in to pay**; after logging in you come back to the cart.
3. **Create account** — name, email and password, then the 6-digit code from the email and **Verify**.
   Next time use **Log in**. Logging in before verifying sends a new code and asks for it.
4. **Pay** on the Multicard page (Uzcard, Humo, Payme, Click…). Test card: `8600 5333 6409 8829`, `06/28`, SMS code `111111`.
5. **My orders** — after paying you come back here. An active order shows its progress (**Paid → Preparing → Ready**),
   a **QR code** and an 8-character code (also emailed). The page refreshes by itself. Show the QR at the counter.
   An order that isn't paid yet shows **Pay now** (for 30 minutes) and can be cancelled.
6. When you pick the order up you get an email receipt.

## Staff

Log in with a staff account: you land on **Orders** (`/staff/`). Today's orders are in three columns that refresh every
10 seconds: **New → Start preparing → Preparing → Mark ready → Ready**.
When the customer arrives, type their pickup code in **Hand over an order** and press **Hand over**.
A green message confirms it; a code works only once.

## Admin

Log in as admin: you land on **Sales** (`/admin/`) — revenue, paid orders and average order for the last 7 days,
revenue per day and best sellers. The top menu has **Orders · Sales · Products**.

**Products** (`/admin/products/`): a table of all products. **Edit** or **+ New product** opens a pop-up form:
name, description, price, category, picture, MXIK tax code and package code. The codes are checked on tasnif.soliq.uz when you
save; a wrong code is explained inside the form. Products that were already ordered can't be deleted: untick
**Show on the menu** instead.
