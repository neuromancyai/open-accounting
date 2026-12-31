import qrcode from "./qrcode.js";

function paymentQr(invoice, ink) {
  const { method, iban, amount, currency } = invoice.payment;
  const { variableSymbol: vs = "", constantSymbol: ks = "", specificSymbol: ss = "" } = invoice;
  if (
    method !== "transfer" || currency !== "CZK" || !/^CZ\d{22}$/.test(iban) ||
    !/^\d+(\.\d{1,2})?$/.test(amount) || amount.length > 10 || Number(amount) <= 0 ||
    !/^\d{0,10}$/.test(vs) || !/^\d{0,4}$/.test(ks) || !/^\d{0,10}$/.test(ss)
  ) return "";

  const payment = `SPD*1.0*ACC:${iban}*AM:${amount}*CC:${currency}*`
    + (vs ? `X-VS:${vs}*` : "")
    + (ks ? `X-KS:${ks}*` : "")
    + (ss ? `X-SS:${ss}*` : "");
  const code = qrcode(0, "M");
  code.addData(payment, "Alphanumeric");
  code.make();

  // Each module spans five units. Leave four modules of white space on every side.
  const n = code.getModuleCount();
  const size = (n + 8) * 5;
  let path = "";
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (!code.isDark(row, col)) continue;
      const x = (col + 4) * 5;
      const y = (row + 4) * 5;
      const finder = (row < 7 && col >= n - 7) || (col < 7 && (row < 7 || row >= n - 7));
      path += finder
        ? `M${x} ${y}h5v5h-5z`
        : `M${x + 1} ${y}h3q1 0 1 1v3q0 1-1 1h-3q-1 0-1-1v-3q0-1 1-1z`;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">
    <rect width="${size}" height="${size}" fill="#ffffff"/>
    <path d="${path}" fill="${ink}"/>
  </svg>`;
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

const payment = document.getElementById("payment");
const qr = paymentQr(window.invoice, getComputedStyle(payment).getPropertyValue("--qr-ink").trim() || "#054d49");
if (qr) {
  payment.querySelector("img").src = qr;
  payment.className = "payment";
  payment.hidden = false;
}
