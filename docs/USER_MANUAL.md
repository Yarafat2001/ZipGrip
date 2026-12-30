# ZipGrip & NineCube — Simple Step-by-Step User Manual

> **Two Portals, One Connected Business:**
> - **NineCube HQ (`http://localhost:4000`)** — Used by **NineCube Platform Admin** and **Merchant Owner** (to launch **ZipGrip Zone/office ↗**).
> - **ZipGrip (`http://localhost:3000`)** — Used by **Customers** (Storefront) and **Operational Teams** (Operations Hub at `/admin`).

---

## Quick Login Guide (Demo Credentials)

- **NineCube HQ (`http://localhost:4000/login`):**
  - Merchant Owner / Super Admin: `owner@dhakathread.com`
  - NineCube Platform Admin: `admin@ninecubedigital.online`
- **ZipGrip Operations (`http://localhost:3000/login`)** *(Demo Password: `ZipGripDemo2026!`)*:
  - Stage 1 Commercial & Sourcing: `commercial@zipgrip.com`
  - Stage 2 Marketing: `marketing@zipgrip.com`
  - Stage 3 Customer Service: `cs@zipgrip.com`
  - Stage 4 Order Management: `orders@zipgrip.com`
  - Stage 5 Operations / Inventory: `ops@zipgrip.com`
  - Stage 6 Logistics: `logistics@zipgrip.com`
  - Storefront Customer: `amina@zipgrip.com`

---

## What the Stage 5 Warehouse Buttons Do (From Your Screenshot)

Inside **Stock & Warehouse → Warehouse Queue, Ledger & Returns**, each button moves a confirmed order one step forward:
1. **Reserve** — Locks the ordered quantity so no other order can sell those units.
2. **Pick** — Marks that warehouse staff picked the items from the shelf.
3. **QC** — Marks that Quality Control checked the items for damage or expiry.
4. **Pack** — Marks that the parcel is packed, sealed, and labeled for dispatch.
5. **Handover** — Hands the parcel to the delivery courier, changes order status to **Out for delivery**, and notifies **Logistics**.

---

## Step-by-Step Actions by Role

### 1. Storefront Customer (`/shop`, `/checkout`, `/account`)
![Storefront Shop & Filters](./manual_images/01_storefront_shop.png)
- **Browse & Filter:** Open `/shop` → use **Hide out-of-stock**, **Finish & trim**, and **Price range** to find products.
- **Order:** Click **Add to Bag** → open Cart → go to `/checkout` → choose Dhaka delivery zone → place order.
- **Track & Account:** Open `/account` to view past orders, quick reorder, price-drop alerts, and rewards.

---

### 2. Stage 1 — Commercial & Sourcing (`commercial@zipgrip.com`)
![Commercial Catalog](./manual_images/02_commercial_catalog.png)
![Commercial Media Studio & Versions](./manual_images/03_commercial_media_studio.png)
*Goal: Own product catalog, suppliers, landed cost, selling price, and product photos.*
- **Add a New Product:**
  1. Go to **Commercial & Catalog → Product Master List**.
  2. Click **+ Add new product** → enter Name, Category, Selling Price, Landed Cost (shows live Margin %), Supplier, MOQ, Lead Time.
  3. Upload primary image (`PNG/JPG/WEBP`) → check **Offer Ready** → click **Publish SKU**.
- **Edit Price or Tag:**
  1. Change **Price (৳)** or **Label Tag** directly on any product row → click **Save**.
- **Upload New Product Photo (Without Breaking Live Store):**
  1. Click **Media Studio, Versions & Requests** → select product → choose **Media Studio**.
  2. Pick an image file → select role (`Primary`, `Gallery`, `Packaging`, etc.) → click **Upload**.
  3. Existing live photo stays untouched until approved & published.
- **Propose a Price Change:**
  1. Go to **Versions & Lifecycle** → enter new price & change reason → click **Propose Version** (Owner approves).
- **Review Requests from Other Teams:**
  1. Go to **Change Requests** → click **Review** → **Approve** → **Mark Implemented**.

---

### 3. Stage 2 — Marketing (`marketing@zipgrip.com`)
![Marketing Campaigns](./manual_images/04_marketing_campaigns.png)
*Goal: Launch campaigns only for approved, in-stock products.*
- **Launch Campaign:**
  1. Go to **Campaigns** → enter Campaign Name, Channel (`Meta Ads`, `TikTok`, `Google`, etc.), select product, enter Budget → click **Launch**.
  2. *Rule:* System blocks launch if the product is out of stock or not marked Offer-Ready by Commercial.
- **Pause / Activate Campaign:**
  1. Click **Pause** or **Activate** on any row in the Campaigns table.
- **Request New Product Photo:**
  1. Open a product Change Request (`image_replacement`) so Commercial uploads a new photo.

---

### 4. Stage 3 — Customer Service (`cs@zipgrip.com`)
![Customer Service Unified Inbox](./manual_images/05_customer_service_inbox.png)
*Goal: Answer customer messages across channels and create Draft Orders.*
- **Reply to Customers:**
  1. Go to **Unified Inbox** → pick a conversation (WhatsApp, Messenger, Instagram, Website) → type reply → click **Send**.
- **Create a Draft Order:**
  1. Confirm delivery address in the right panel → click **Create Draft Order**.
  2. *Rule:* A Draft Order is **New / Pending Review** — it is NOT confirmed until Order Management verifies it.

---

### 5. Stage 4 — Order Management (`orders@zipgrip.com`)
![Order Management Queue](./manual_images/06_order_management_orders.png)
*Goal: Verify customer details & COD before releasing orders to Warehouse.*
- **Verify or Hold an Order:**
  1. Go to **Orders** → filter by **New / Pending Review** or search by Order #.
  2. Click **Verify & Confirm** (sends order to Stage 5 Warehouse) or **Hold** (puts order in **On Hold**).
- **Revalidate After Price Change:**
  1. Check **Work Centre → Tasks** for *"Revalidate draft order..."* tasks whenever Commercial changes a price.

---

### 6. Stage 5 — Operations / Inventory (`ops@zipgrip.com`)
![Operations Warehouse Queue](./manual_images/07_ops_warehouse_queue.png)
*Goal: Keep physical stock accurate and pack verified orders for courier handover.*
- **Adjust Physical Stock:**
  1. Go to **Stock & Warehouse → Live Stock List**.
  2. Pick **Quick-adjust reason** (`Restock`, `Damaged`, `Correction`, etc.) → click **`-`** or **`+`**, or click the quantity number to set an exact count & low-stock alert.
- **Scan Barcode & Print Label:**
  1. Click **Scan to audit stock** to locate an item by barcode, or click **Label** on a row to print its barcode label.
- **Process Orders (`Warehouse Queue, Ledger & Returns`):**
  1. **Fulfilment Queue:** Click **Reserve** → **Pick** → **QC** → **Pack** → **Handover**.
  2. **Stock Ledger:** View every automatic and manual stock movement (cannot be edited or deleted).
  3. **Return Inspection:** Select returned product, choose grade (`Sellable`, `Damaged`, `Quarantine`, `Write Off`), enter qty → click **Inspect**.

---

### 7. Stage 6A — Logistics (`logistics@zipgrip.com`)
![Logistics COD Settlement](./manual_images/08_logistics_cod.png)
*Goal: Manage Dhaka delivery zones and record courier cash collection.*
- **Manage Dhaka Delivery Zones:**
  1. Go to **Delivery Zones** → click **Active / Paused** to toggle a zone, or update **Delivery fee** → click **Save**.
- **Record Courier COD Cash Collection:**
  1. Go to **COD Settlement** → find `Pending Collection` orders → click **Mark Collected** once the courier collects cash.

---

### 8. Stage 6B — Finance (`finance@zipgrip.com`)
*Goal: Reconcile bank settlements and track store P&L.*
- **Reconcile COD to Bank:**
  1. Go to **COD Settlement** → filter by **Pending Remittance** → enter **Bank Ref** → click **Reconcile**.
- **Track P&L & Record Expenses:**
  1. Go to **Finance & P&L** → review Revenue, COGS, Gross Profit, Net Profit, and COD Reconciled.
  2. Choose Category, enter Description & Amount → click **Record** to add an operating expense.

---

### 9. Stage 7 — Owner / Super Admin (`owner@dhakathread.com`)
![NineCube Owner Portal](./manual_images/10_ninecube_owner_sso.png)
*Goal: Oversee the whole company, approve sensitive changes, and review Executive BI.*
- **Enter ZipGrip from NineCube:**
  1. Sign in at `http://localhost:4000` → click **ZipGrip Zone/office ↗** in the sidebar (opens ZipGrip `/admin` in a new tab).
- **Executive Intelligence:**
  1. Go to **Executive BI** → view live KPIs across all 6 departments.
  2. Review **Approval Queue** → click **Approve** or **Reject** (the person who proposed a change cannot self-approve it).
- **Approve Product Media & Price Versions:**
  1. Go to **Commercial & Catalog → Media Studio, Versions & Requests** → **Approve & Publish** pending versions or media, or update product lifecycle (`Published`, `Paused`, `Discontinued`).

---

### 10. Shared Work Centre (All Operational Teams)
![Shared Work Centre](./manual_images/09_work_centre.png)
Available to every staff role at **Work Centre** (`/admin?tab=work_centre`):
- **Tasks & Dependencies:** View **My Tasks** or **Department Tasks**, assign tasks, and click **Complete** *(blocked automatically until prerequisite tasks finish)*.
- **Handovers & Requests:** Send a cross-department handover (`To: Order Management`, etc.); receiving team clicks **Accept** or **Reject** (with reason).
- **Discussions & Notifications:** Post comments with `@department` mentions on any order/SKU, and mark notifications as read.
- **Exceptions & Escalations:** Log any of 18 operational issues (`Low Stock`, `Stockout`, `Failed Delivery`, `COD Mismatch`, `Missed SLA`, etc.) → **Escalate** or **Resolve**.
- **Scorecards & Activity:** View department SLA %, Gross Margin %, Net Profit, COD Outstanding, and Delivery Success %.
