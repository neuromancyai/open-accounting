# @open-accounting/render

## Customize a document template

In **Nastavení → Šablony dokumentů**, **Stáhnout šablonu** downloads the selected theme even if another theme is the default. Built-in themes include their shared files. Uploaded themes download as the original ZIP.

Edit the files, change the name in `template.json` and ZIP the contents with `index.hbs` at the root. Drag the ZIP onto the upload area or click it to choose a file. See the [template guide](../../docs/ontology/invoicing.md#custom-invoice-templates) for fields, limits and examples.

## Render a template in Node

Use the main entry point in Node. Pass a ZIP as a `Uint8Array` or a map of relative file paths to bytes.

```ts
import { builtinTemplate, invoiceFields, renderTemplate, templateAsset } from "@open-accounting/render";

const files = builtinTemplate("modern");
const fields = invoiceFields(invoice);
const { body, templateName } = await renderTemplate(files, fields);
const stylesheet = await templateAsset(files, "base.css");
```

The HTML fragment references assets by relative path. The [Cloud host](../cloud/src/template-preview.ts) supplies the document shell, base URL, access control, sandbox and `window.invoice` using the same `fields` object. A browser can import the theme list from `@open-accounting/render/themes`.

The [classic](themes/classic/) and [modern](themes/modern/) directories each overlay [shared](themes/shared/). Their source files are read at startup. Both use CSS for the header and share the QR payment module.

Both built-in themes include [payment.js](themes/shared/payment.js) and [qrcode.js](themes/shared/qrcode.js). The latter is the ES module from `qrcode-generator` 2.0.4. Preserve the MIT notice at the top of the file when updating the library.

The server uses `renderPdf` from `@open-accounting/render/pdf` to print the same page in headless Chromium. Install Chrome, Edge on Windows, or Chromium on the server and set `CHROME_PATH` if needed. Run Cloud as a user that supports the Chromium sandbox. Each print uses a fresh browser with offline asset routing, a 15-second render deadline and a maximum of two concurrent jobs per Cloud process. The theme can set `window.invoiceReady` to a promise for asynchronous layout or drawing.

## Export an issued invoice as ISDOC

```ts
import { renderIsdoc } from "@open-accounting/render/isdoc";

const xml = await renderIsdoc(invoice);
```

Save the returned string as UTF-8 with the `.isdoc` extension. This produces a standalone, unsigned [ISDOC 6.0.2](https://isdoc.cz/6.0.2/doc/isdoc.html) invoice for the domestic CZK profile. It runs in Node or a secure browser context using Web Crypto. It reads the saved parties, line items, VAT breakdown and original payable amount directly from the invoice. Changing the theme or recording a payment leaves the XML and its document UUID unchanged.
