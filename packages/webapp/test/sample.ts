import { execute, type Book } from "@open-accounting/ontology";

// Synthetic test data for the compatibility and cache isolation checks.
export function example(): Book {
  let book: Book = {
    company: { name: "Forma studio s.r.o.", seat: "Jarní 8, Praha 7", ico: "00000001", dic: "CZ00000001", registry: "MS Praha, C 1" },
    invoices: [], receipts: [],
  };
  const rows = [
    ["Atlas interiér s.r.o.", "Dlouhá 12, 110 00 Praha 1", "Návrh interiéru kanceláře", "32500", "12-18", "12-31", "15000"],
    ["Pekařství Klas s.r.o.", "Sokolská 5, Zlín", "Grafické práce", "8800", "12-16", "12-30", "full"],
    ["Modrá linka a.s.", "Na Vyhlídce 4, Brno", "Produktová fotografie", "14250", "12-15", "12-29", ""],
    ["Studio Javor s.r.o.", "Polní 45, Liberec", "Projektová dokumentace", "48000", "12-08", "12-22", ""],
    ["Kavárna Rondo s.r.o.", "Letná 7, Praha 7", "Vizuální identita", "18400", "12-07", "12-21", "full"],
    ["Sever & syn s.r.o.", "Veselá 28, Ostrava", "Autorský dozor", "5650", "12-05", "12-19", "full"],
    ["Tiskárna Papír a.s.", "Slunná 3, Plzeň", "Příprava tiskových dat", "21000", "12-02", "12-16", "full"],
    ["Knihy v parku s.r.o.", "Březová 2, Olomouc", "Návrh výlohy", "9500", "11-30", "12-14", "full"],
    ["Galerie List s.r.o.", "Sadová 8, Brno", "Sazba katalogu", "12350", "11-28", "12-12", "full"],
    ["Stavební dílna s.r.o.", "Nová 14, Písek", "Konzultace", "7200", "11-26", "12-10", "full"],
    ["Ateliér Kruh s.r.o.", "Jižní 19, Praha 5", "Návrh svítidel", "8600", "11-20", "12-04", "full"],
    ["Městský dvůr a.s.", "Mostní 2, Znojmo", "Vizualizace objektu", "35000", "11-12", "11-26", "full"],
  ];
  rows.forEach(([name, seat, description, unitNet, date, due, payment], i) => {
    const issuedOn = "2026-" + date;
    book = execute(book, { type: "issue", data: {
      number: String(260100012 - i), kind: "service", buyer: { name, seat, dic: `CZ${String(100 - i).padStart(8, "0")}` },
      suppliedOn: issuedOn, issuedOn, dueOn: "2026-" + due, quantity: 1, description, unitNet, rate: 21,
    } });
    const invoice = book.invoices.at(-1)!;
    if (payment) book = execute(book, { type: "settle", data: {
      invoiceId: invoice.id, reference: `BV-2026-${100 - i}`, creditedOn: i === 0 ? "2026-12-21" : issuedOn,
      amount: payment === "full" ? invoice.tax.gross : payment,
    } });
  });
  return execute(book,{type:"receive",data:{ number:"261100009",document:"201412509",
    supplier:{name:"Truhlářství Bor s.r.o.",seat:"Polní 6, Brno",dic:"CZ00000442"},
    issuedOn:"2026-12-11",receivedOn:"2026-12-11",suppliedOn:"2026-12-11",dueOn:"2026-12-25",
    description:"Materiál do dílny",net:"33150",rate:21 }});
}
