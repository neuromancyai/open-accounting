# Open Accounting

A TypeScript prototype for Czech businesses and OSVČ. The 2026 CZK profile derives internal double-entry postings, sales income records and output VAT from shared domestic invoices and payments. See [subject settings and limits](docs/ontology/design.md#subject-settings-and-projections). Use synthetic data while the [coverage catalog](docs/ontology/catalog.md) has gaps.

## Start

Use Node.js 22.20 or newer, npm and MariaDB with `JSON_TABLE` and [`JSON_SCHEMA_VALID`](https://mariadb.com/docs/server/reference/sql-functions/special-functions/json-functions/json_schema_valid) support (MariaDB Community Server 11.1 or newer). Create an empty UTF-8 database and a dedicated database user for the app. For the integration suite create a separate empty database with a name ending in `_test`. Grant the user schema creation rights for initial setup and normal read/write access for serving requests.

Create an untracked `.env` at the workspace root with your own connection details. Start from [.env.example](.env.example) and URL-encode database credentials.

```dotenv
DATABASE_URL=mariadb://user:password@127.0.0.1:3306/open_accounting
TEST_DATABASE_URL=mariadb://user:password@127.0.0.1:3306/open_accounting_test
```

For optional [OpenAI recognition in Podklady](docs/ontology/evidence.md#document-recognition), set `OPENAI_API_KEY` in the same file and restart Cloud. Any nonblank key in Cloud's environment enables recognition for new supported uploads across all companies on the deployment. Each AI attempt sends the file up to four times for two independent readings. Podklady flags disagreements for explicit review and saves corrections separately. ISDOC processing stays local.

```sh
npm ci
npm run db:init
npm run db:init-test
npm test
npm start
```

Run each schema initializer once on its empty database. For existing databases, run `npm run db:upgrade` and `npm run db:upgrade-test` to add any missing profile columns, contacts, files, evidence, work history, tasks, agent and import tables. The server never drops tables or imports the old SQLite file. The integration tests write synthetic data only to the configured test database. Without `TEST_DATABASE_URL` they are skipped. The [browser test](packages/cloud/test/browser.test.ts) uses Chrome and a virtual authenticator. Set `CHROME_PATH` if Chrome is outside the standard Windows installation. The test listens on loopback port 14316 by default.

The upgrade replaces the opening January 1 placeholder with `from: null`, preserves subsequent dates and fills missing VAT payer filing periods with `monthly`. It preserves recorded quarterly choices. Check the migrated settings under **Nastavení → Vztah k DPH** if a payer previously filed quarterly. A database constraint enforces the period on every payer entry.

For an already initialized portable MariaDB installation on the development machine, set `LOCAL_MARIADB_BIN` to the server executable and `LOCAL_MARIADB_INI` to its configuration file. With both set and an explicit 127.0.0.1 database port, `npm start` and `npm test` start the local database if needed. Managed databases need neither variable.

For invoice PDFs, Cloud needs a local Chromium browser. It detects Chrome, Edge on Windows, and standard Chromium installations. Set `CHROME_PATH` to an executable for other locations. See the [rendering guide](packages/render/README.md).

Open [the launcher](http://localhost:4310/) or [sign in](http://localhost:4310/sign-in). To [sign up](http://localhost:4310/sign-up), verify the email code, create a passkey and save the one-time recovery codes. On localhost without SMTP, the terminal running `npm start` prints each email, including the verification code. Keep terminal output private. For SMTP delivery configure `SMTP_URL` and `MAIL_FROM`. The [identity guide](docs/cloud/identity.md) covers deployment and recovery.

## Public invoice statistics

The landing page refreshes [year-to-date figures](packages/cloud/src/stats.ts) every 15 seconds while active. `GET /api/stats` publishes totals for this deployment, including self-hosted instances. On quiet installations, comparing consecutive totals may reveal the amount of an individual invoice.

The reporting period runs from January 1 through today in Prague time. Each account that signed in this year counts once across all subjects, including accounts with no invoices. Registration and recovery sign the user in automatically. Session refreshes and security settings changes do not count. The database keeps only the last successful sign-in time. For accounts created before this field existed, the upgrade uses the registration date as the first known sign-in. Earlier returning users may be missing until their next sign-in.

Issued invoices contribute the original amount due on the date of issue. Received invoices contribute the supplier's payable total on the date of receipt, falling back to the gross amount. Both registers count separately, even when two subjects record opposite sides of the same transaction. The figure measures invoice volume and excludes bank payments.

## Workflows

- After saving the recovery codes, use the [setup wizard](http://localhost:4310/) to enter your own name and create the first accounting unit. Continuing from the profile step searches [ARES](https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/v3/api-docs) by your full name. Choose **OSVČ** or **Firma** and search by name, IČO or DIČ. Cloud requires an ARES match when creating a subject. Leave DIČ empty if absent from ARES. Registration details are filled automatically where available. Owners can view them under **Nastavení → Údaje o zápisu**. If the registration is missing, use **Přehled → Doplnit zápis** or complete it when issuing the first invoice. The account name stays independent of the name on invoices.
- Companies start with účetnictví. Under **Evidence**, OSVČ can select daňová evidence, účetnictví or **Pouze fakturace** and complete missing information later from **Přehled**.
- The app suggests an opening VAT status using Registr DPH. If the DIČ or lookup is unavailable, the suggestion is **Neplátce DPH**. Before issuing the first invoice that relies on the suggestion, the owner confirms the status for the supply date and can enter a missing DIČ. Payers choose a monthly or quarterly filing period. Identified persons see a fixed monthly period. Saving records the choice locally without notifying the tax office.
- In **Nastavení → Vztah k DPH** the owner can confirm or correct **Počáteční stav** and add, edit or delete dated changes. To record a different earlier status, edit the opening row and use **Původní stav zachovat od** to keep the later status from a specific date. Changes that would reclassify issued invoices are blocked.
- The landing page and the **Tarif** step share the [Free, Personal and Enterprise plan details](packages/webapp/src/PlanDetails.tsx). The three hosted plans link to [registration](http://localhost:4310/sign-up) without saving a plan choice. **Vlastní server** links directly to the [self-hosting instructions](#start) on GitHub. **Tarif** appears only during first-time setup, where you can select Free. Personal and Enterprise are previews. Prices, limits and AI agent allowances are informational. Billing and quota enforcement are inactive.
- **Přehled** shows invoiced, paid and outstanding amounts for issued invoices plus the most recent issued and received documents. **Přidat subjekt** reuses the subject steps.
- Select the company at the bottom of the sidebar or press **Ctrl U** to switch subjects or add one. The logo opens the current subject’s dashboard. Open your avatar in the top-right corner and select **Zabezpečení** to manage account security or **Odhlásit se** to sign out. Each subject has a separate book. Membership roles are in place for future invitations.
- **Úkoly** starts a conversation with a prompt, files or both. New tasks default to **Otevřeno** and **Bez řešitele**. Assign multiple people and follow comments, progress and proposals in one timeline. Human users can save records directly or stage changes with **Zahájit návrh**. When completing a task, select the proposals to apply and confirm which ones to decline. The agent API always requires human review. Completed and cancelled tasks remain under **Uzavřené** and can be reopened. **Odstranit úkol** hides a task while retaining its records. See the [task lifecycle, review API and import formats](docs/ontology/work.md).
- **Podklady** collects uploads, task attachments and received PDFs. **Roztříděné** shows material already in use. Recognition runs separately in Cloud. ISDOC works locally. For PDF, image and text recognition, configure the [optional structured-output model](docs/ontology/evidence.md#document-recognition). Run `npm run db:upgrade` on existing databases before use.
- **Doklady** opens on **Vydané**. Switch to **Přijaté** for incoming documents. Users with write access can choose **Vydat** or **Přijmout** from either tab and select the document type in the editor. Each direction keeps ordinary invoices separate from advance requests. Follow linked tax documents to their source. See [document rules, POHODA comparison and limits](docs/ontology/invoicing.md).
- **Kontakty** searches by IČO, DIČ or name. New contacts require a registry match with an IČO. The first lookup of a Czech business saves a public ARES and VAT registry snapshot shared by all workspaces. Each workspace privately maintains its own contact people, bank accounts and comments. Saved documents keep the details used at the time. Received documents accept original PDFs up to 5 MiB.
- **Nastavení → Číselné řady** lets you assign invoice types, preview templates and choose when counters reset.
- In **Nastavení → Šablony dokumentů**, select a theme to preview it with editable sample data. **Stáhnout šablonu** downloads that theme without changing the company default. Owners can [customize and upload the ZIP](docs/ontology/invoicing.md#custom-invoice-templates) and choose **Nastavit jako výchozí**. The eye icon on an issued invoice previews the company's selected layout.
- **Vydané faktury** supports invoice items, VAT, postings, bank payments and outstanding balances. Issuance saves the invoice data. Open **Náhled faktury** to download a PDF using the current company template or an ISDOC file. Both use the original invoice amounts.
- **Přijaté faktury** records supplier invoices with separate internal and supplier numbers, optional VAT amounts per rate and the supplier's payable total. Both directions accept fractional quantities with up to six decimal places, mixed 12% and 21% VAT, a single rate or no VAT for a non-payer. Purchase posting, payment and VAT deduction remain open.
- **Insert** starts a document in any invoice register. Use **Ctrl K** for search and **F11** for the VAT calculator.

## Browser routes

[React Router](packages/webapp/src/routes.tsx) handles navigation. Cloud serves the same entry point when you reload a supported page.

- `/` shows the public landing page when signed out. Signed-in users complete their profile and first subject here. Once setup is complete, it opens the last subject used in this tab, falling back to the first available subject. Old `/subjects` bookmarks redirect here.
- `/sign-in`, `/sign-up`, `/recover` and `/security` keep verification data out of URLs. Signing in restores the requested protected page for accounts that have completed setup.
- `/subjects/new` adds another subject. `/subjects/:subjectId` opens that unit’s dashboard. Under that path use `task`, `task/:taskId`, `task/changes/:changeId`, `task/imports`, `inbox`, `documents`, `invoices/issued`, `invoices/issued-advances`, `invoices/received`, `invoices/received-advances` or `contacts`. The owner can configure external agents at `settings/agents`, set invoice numbering at `settings/number-series`, manage bank accounts at `settings/bank-accounts` and preview themes at `settings/documents/appearance`, view registration at `settings/registration`, complete missing declarations at `settings` and manage VAT history at `settings/vat`. Document numbers and issued invoice tabs are linkable. Each company requires membership.

## Source map

| Package | Implementation |
|---|---|
| [Ontology](packages/ontology/src/index.ts) | [Statutes](packages/ontology/src/statutes/), [Zod entities](packages/ontology/src/entity/), [operations](packages/ontology/src/operation/), [verification](packages/ontology/src/operation/book.ts) and [fixtures](packages/ontology/test/) |
| [Intelligence](packages/intelligence/README.md) | [Document recognition](packages/intelligence/src/index.ts), [comparison of two independent transcriptions](packages/intelligence/src/comparison.ts), [local ISDOC reader](packages/intelligence/src/isdoc.ts) and [tests](packages/intelligence/test/) |
| [Render](packages/render/README.md) | [Built-in themes](packages/render/themes/), Handlebars and ZIP rendering, template assets, PDF generation and [ISDOC export](packages/render/src/isdoc.ts) |
| [Cloud](packages/cloud/src/index.ts) | [Elysia](https://elysiajs.com/integrations/node), [MikroORM entities and transactions](packages/cloud/src/db.ts), [passkeys](packages/cloud/src/auth.ts), [ARES](packages/cloud/src/ares.ts) and [tests](packages/cloud/test/) |
| [Webapp](packages/webapp/src/App.tsx) | [Launcher](packages/webapp/src/Launcher.tsx), [React Hook Form onboarding](packages/webapp/src/Setup.tsx), [React and Material UI](packages/webapp/src/Agendas.tsx), [Redux Toolkit and RTK Query](packages/webapp/src/state.ts), [POHODA compatibility](packages/webapp/test/compatibility.test.ts) |

The Webapp uses Material UI with Emotion. The [theme](packages/webapp/src/theme.ts) defines global styles and component defaults. [Shared layouts](packages/webapp/src/layout.ts) and screen-specific styles use `styled()` at module scope so their component identities stay stable across renders. The [entry point](packages/webapp/src/main.tsx) configures the Emotion cache with Cloud’s per-request style nonce.

See the [POHODA comparison](docs/ontology/design.md#pohoda-comparison), [screen inventory](docs/reconnaissance/pohoda/sitemap.md) and [ontology design](docs/ontology/design.md). Run `npm run catalog` after moving contracts or changing sources. The [catalog](http://localhost:4310/api/catalog) and [ontology](http://localhost:4310/api/ontology) are also available as JSON.
