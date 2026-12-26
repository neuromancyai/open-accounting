import assert from "node:assert/strict";
import { test } from "node:test";
import { createAresClient, createAresLookup } from "../src/ares.js";

test("ARES limits the lookup to the requested IČO and returns only form fields", async () => {
  let calls = 0;
  const lookup = createAresLookup(async (url) => {
    calls++;
    assert.equal(url, "https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/00006947");
    return Response.json({
      ico: "00006947",
      obchodniJmeno: "Test",
      sidlo: { textovaAdresa: "Praha" },
      ignored: "other",
      pravniForma: "101",
      seznamRegistraci: { stavZdrojeRzp: "AKTIVNI", stavZdrojeVr: "NEEXISTUJICI" },
    });
  });
  await assert.rejects(lookup("invalid"), { status: 400 });
  assert.equal(calls, 0);
  assert.deepEqual(await lookup("00006947"), {
    ico: "00006947",
    name: "Test",
    seat: "Praha",
    dic: undefined,
    kind: "osvc",
    registry: { type: "trade" },
  });
  assert.equal(calls, 1);
});

test("ARES handles missing, mismatched and unavailable records", async () => {
  for (const [result, status] of [
    [new Response(null, { status: 404 }), 404],
    [new Response(null, { status: 429 }), 429],
    [Response.json({ ico: "00000000" }), 502],
    [new Response(null, { status: 500 }), 502],
  ] as const) {
    await assert.rejects(createAresLookup(async () => result)("00006947"), { status });
  }
});

test("ARES enforces the concurrent request cap and releases slots on network errors", async () => {
  let reject!: (error: Error) => void;
  const waiting = new Promise<Response>((_, fail) => {
    reject = fail;
  });
  let connected = false;
  const lookup = createAresLookup(async (_url, init) => {
    assert.equal(init?.redirect, "error");
    assert.ok(init?.signal);
    return connected
      ? Response.json({ ico: "00006947", obchodniJmeno: "Test", sidlo: { textovaAdresa: "Brno" }, dic: "CZ00006947" })
      : waiting;
  });
  const calls = Array.from({ length: 3 }, () => assert.rejects(lookup("00006947"), { status: 502 }));
  await assert.rejects(lookup("00006947"), { status: 429 });
  reject(new Error("network unavailable"));
  await Promise.all(calls);
  connected = true;
  assert.equal((await lookup("00006947")).dic, "CZ00006947");
});

test("ARES searches by registered name, preserves multiple candidates and bounds pages", async () => {
  const queries: unknown[] = [];
  const { search } = createAresClient(async (url, init) => {
    assert.equal(url, "https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/vyhledat");
    assert.equal(init?.method, "POST");
    queries.push(JSON.parse(String(init?.body)));
    return Response.json({
      pocetCelkem: 7,
      ekonomickeSubjekty: [
        {
          ico: "11111111",
          obchodniJmeno: "Anna Nová",
          sidlo: { textovaAdresa: "Praha" },
          ignored: "private",
        },
        {
          ico: "22222222",
          obchodniJmeno: "Anna Nová",
          sidlo: { textovaAdresa: "Brno" },
        },
      ],
    });
  });
  await assert.rejects(search({ name: "  ", start: 0 }), { status: 400 });
  await assert.rejects(search({ name: "Anna Nová", start: -1 }), { status: 400 });
  const result = await search({ name: "  Anna  Nová ", start: 5 });
  assert.deepEqual(queries, [{ obchodniJmeno: "Anna Nová", start: 5, pocet: 5 }]);
  assert.deepEqual(
    result.matches.map((r) => r.ico),
    ["11111111", "22222222"],
  );
  assert.equal(result.next, null);
  assert.equal("ignored" in result.matches[0], false);
});

test("ARES accepts zero name matches, rejects malformed responses and shares lookup limits", async () => {
  const none = createAresClient(async () => Response.json({ pocetCelkem: 0 }));
  const query = { name: "Empty", start: 0 };
  assert.deepEqual(await none.search(query), { matches: [], total: 0, next: null });
  const invalid = createAresClient(async () => Response.json({ pocetCelkem: 1, ekonomickeSubjekty: [{}] }));
  await assert.rejects(invalid.search(query), { status: 502 });
  const calls = Array.from({ length: 3 }, () => none.search(query));
  await assert.rejects(none.lookup("11111111"), { status: 429 });
  await Promise.all(calls);
});

test("ARES prioritizes the commercial file over a trade licence and leaves missing data unresolved", async () => {
  const data = {
    ico: "00000001",
    obchodniJmeno: "Test s.r.o.",
    pravniForma: "112",
    sidlo: { textovaAdresa: "Brno" },
    seznamRegistraci: { stavZdrojeVr: "AKTIVNI", stavZdrojeRzp: "AKTIVNI" },
    dalsiUdaje: [{ datovyZdroj: "vr", spisovaZnacka: "C 123/KSBR" }],
  };
  const lookup = createAresLookup(async () => Response.json(data));
  const result = await lookup(data.ico);
  assert.equal(result.kind, "company");
  assert.deepEqual(result.registry, { type: "commercial", court: "KSBR", section: "C", entry: "123" });
  data.dalsiUdaje = [];
  assert.equal((await lookup(data.ico)).registry, undefined);
});
