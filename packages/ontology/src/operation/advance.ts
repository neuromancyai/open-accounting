import { documentNumberTaken, sameParty } from "./document.js";
import { parseContract, requireFact } from "../diagnostics.js";
import type { Book } from "../entity/book.js";
import { AdvanceRequest, type Advance } from "../entity/advance.js";
import { czk, minor } from "../entity/money.js";
import { law } from "../statutes/index.js";
import { documentRegistration, tradingIdentity } from "./subject.js";

const Request = AdvanceRequest.refine((r) => r.dueOn >= r.issuedOn, { path: ["dueOn"], error: "due-before-issue" })
  .refine((r) => r.direction === "issued" || r.receivedOn >= r.issuedOn, {
    path: ["receivedOn"],
    error: "purchase-dates",
  })
  .refine((r) => !/^0+(?:\.0+)?$/.test(r.amount), { path: ["amount"], error: "positive-amount" });

// A payment request records neither performance nor payment. No claim, posting or tax is inferred.
export const recordAdvance = {
  id: "cz.advance.request",
  schema: Request,
  sources: [law.business, law.advanceTiming, law.issue],
  run(book: Book, input: AdvanceRequest): Advance {
    const data = parseContract(Request, input, "cz.advance.request");
    const company = tradingIdentity(book.company);
    if (data.direction === "issued") documentRegistration.run(company.registry, company.kind);
    const rows = book.advances ?? [];
    const id = data.direction + "Advance/" + data.number;
    requireFact(!documentNumberTaken(book, data.direction, "advance", data), "duplicate-advance", "number");
    if (data.direction === "received") {
      const { party, document } = data;
      requireFact(
        !rows.some((r) => r.direction === "received" && r.document === document && sameParty(party, r.party)),
        "duplicate-document",
        "document",
      );
    }
    return { ...data, id, company, amount: czk(minor(data.amount)) };
  },
} as const;
