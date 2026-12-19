# BTP Orders: Request-to-Delivery on SAP BTP

Developers raise structured **orders** for BTP work (code merges, TR generation, code reviews, access requests). Administrators process the submitted items through **deliveries**: they deliver selected items, reject items with reasons, or leave them open. The order status follows automatically, and the order is locked once every item is final.

Built with **SAP CAP (Node.js)**, **two Fiori Elements V4 apps**, a **mocked S/4HANA master-data service**, and **AI features** (order drafting from plain English, AI summary, a LangGraph.js triage agent with human approval, and an MCP server).

---

## 1. Run it locally

```bash
npm install
cds watch
```

Open **http://localhost:4004** and choose an app:

| What | URL |
|---|---|
| Manage BTP Orders (developers) | http://localhost:4004/orders/webapp/index.html |
| Manage BTP Deliveries (administrators) | http://localhost:4004/deliveries/webapp/index.html |
| Launchpad with both apps as tiles | http://localhost:4004/launchpad.html |

The browser asks for a user (mocked authentication, password = user name):

| User | Role | Sees |
|---|---|---|
| `ajay`, `priya`, `ravi` | Developer | Only their own orders |
| `admin`, `kumar` | Administrator | Worklist, all orders, deliveries |

To switch users, close all browser windows (or use a private window), because the browser remembers the login.

Run the automated tests (17 end-to-end scenarios):

```bash
npm test
```

---

## 2. Demo script (5 minutes, good for interviews)

1. **As `ravi`** → Manage BTP Orders → **Create**. Enter a description, stream and date. Add a *Code Merge* item, but leave *Target Branch* empty. Click **Create** (save) → the field is highlighted: *"Target Branch is required for MERGE"*. Fill it in and save.
2. Click **Submit**. The status becomes *Submitted*, Edit disappears, and the order is locked.
3. **As `admin`** → Manage BTP Deliveries → tab **Open Orders (Worklist)** → open the order → **AI Triage** (recommendations per item) → **AI Summary**.
4. Select an item → **Reject** with reason *Duplicate*.
5. Tab **Deliveries** → **Create** → choose the order → **Add All Open Items** → enter the TR number for TR items → **Create**. The delivery gets number `DLV-...`, and the order becomes *Partially Processed* or *Correction*.
6. **As `ravi`** → the order is in *Correction* → **Edit**. Only the rejected item can be changed. Fix it → save → **Resubmit**.
7. **As `admin`** → deliver the last item → the order is **Completed** and locked.
8. Try **Draft with AI** in Manage BTP Orders: *"Urgent: merge feature/login into main in repo r2d-portal and a TR for the CAP app to QAS for stream R2D by 2027-01-15"*.

---

## 3. How the code maps to the CAP concepts

| Concept | Where |
|---|---|
| Data model: entities, aspects (`cuid`, `managed`), code lists, compositions vs associations, `@assert.unique`, `@assert.target` | `db/schema.cds` |
| Seed data (CSV) | `db/data/` |
| Two services with projections, `@requires`, instance-based `@restrict` (`createdBy = $user`), bound/unbound actions, `@Core.OperationAvailable`, side effects | `srv/developer-service.cds`, `srv/admin-service.cds` |
| Draft handling (`NEW`, `EDIT`, `SAVE` events), validations with field-level messages, number ranges | `srv/developer-service.js` |
| Transactions: delivery + item status + order status in one transaction, row lock (`forUpdate`), duplicate prevention | `srv/admin-service.js` (`SAVE` on Deliveries) |
| Shared business rules: status derivation, UI flags | `srv/lib/order-logic.js` |
| Mocked S/4 remote service consumed with `cds.connect.to` | `srv/external/S4MasterData.cds` + `syncMasterData` |
| Fiori Elements annotations: list report, object page, header facets, criticality badges, dynamic field control, value helps, multiple views | `app/orders/annotations.cds`, `app/deliveries/annotations.cds`, `app/common.cds` |
| Fiori app shells: manifest routing, FE templates | `app/*/webapp/manifest.json` |
| Automated tests with `cds.test` | `test/order-flow.test.js` |
| BTP deployment: HANA Cloud, XSUAA roles and role collections, MTA | `package.json` (`[production]`), `xs-security.json`, `mta.yaml` |

### Status rules (`srv/lib/order-logic.js`)

| Item states | Order status |
|---|---|
| Nothing submitted yet | Draft |
| All open items submitted, none processed | Submitted |
| Some submitted, some delivered/rejected/withdrawn | Partially Processed |
| None submitted, at least one rejected | Correction (developer corrects or withdraws) |
| All withdrawn | Withdrawn |
| All delivered or withdrawn | Completed (locked) |

---

## 4. AI features

| Feature | Where | How it stays safe |
|---|---|---|
| **Draft with AI**: free text → order in status Draft | `srv/ai/order-drafting.js` | Output is whitelisted and length-checked; the AI never submits, the developer reviews and submits |
| **AI Summary** for administrators | `srv/ai/summary.js` | Only business data is sent, no names or e-mails |
| **AI Triage agent** (LangGraph.js): rules first (completeness, duplicates, policy), LLM only for undecided items | `srv/ai/triage-graph.js` | Only *recommends*; the admin confirms with **Accept AI Rejection** or ignores it (human-in-the-loop) |
| **MCP server**: tools `list_open_orders`, `get_order`, `triage_order`, `draft_order` | `mcp/server.js` | Calls the CAP services over OData, so all authorization rules apply |
| LLM gateway with personal-data masking | `srv/ai/llm.js` | Masks e-mails and phone numbers; one place to switch to SAP generative AI hub later |

**Without an API key**, everything works with deterministic rules (shown as `[rules]`). To use a real LLM (Google Gemini; check its current free-tier terms), set the key before `cds watch`:

```powershell
# Windows PowerShell
$env:GEMINI_API_KEY="your-key"
cds watch
```

Optionally choose a model with `$env:GEMINI_MODEL="..."`. Never commit keys; `.env` is in `.gitignore`.

**MCP server:** with `cds watch` running, start `npm run mcp`. To use it in an MCP client (e.g. Claude Desktop), configure the command `node` with the argument `<path-to-project>/mcp/server.js`.

---

## 5. Deployment to SAP BTP (next phase)

The configuration is ready (`mta.yaml`, `xs-security.json`, production profile with HANA Cloud and XSUAA):

```bash
npm i -g mbt
mbt build
cf login
cf deploy mta_archives/btp-orders_1.0.0.mtar
```

Then in the BTP cockpit: assign the role collections **BTPOrders_Developer** / **BTPOrders_Administrator**, create the destination **S4MasterData** (pointing to the mock service or a real API), and add the apps to SAP Build Work Zone.

## 6. Not in this repository yet

- **SAP Build Process Automation** approval for Emergency orders and **Joule Studio** skills/agents. These are built in the SAP Build tools on BTP, not in code (planned next).
- Real S/4HANA connectivity. Master data comes from the mocked service by design.
