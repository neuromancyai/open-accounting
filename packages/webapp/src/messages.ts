import { ContractError, isDiagnosticCode } from "@open-accounting/ontology";
import { formatDiagnostic } from "./i18n/index.js";

const messages: Record<string, string> = {
  "empty-task": "Přidejte zadání nebo podklady",
  "task-taken": "Už jste mezi řešiteli úkolu",
  "task-completion-required": "Tento návrh můžete přijmout při dokončení úkolu",
  "agent-review-required": "Návrhy agenta musí schválit člověk",
  "task-closed": "Úkol je uzavřený nebo nedostupný",
  "task-in-review": "Úkol čeká na kontrolu. Nejdřív ho vraťte k doplnění",
  "unfinished-work": "Zkontrolujte všechny otevřené návrhy a rozhodněte o nich při dokončení úkolu",
  "stale-task": "Úkol se mezitím změnil. Zkontrolujte poslední příspěvky",
  "stale-work": "Návrh nebo jeho podklady se změnily. Zkontrolujte aktuální náhled.",
  "agent-denied": "Agent nemá oprávnění",
  "empty-work": "Doplňte alespoň jednu změnu",
  "request-id-reused": "Tato operace již byla použita s jinými údaji",
  "work-file": "Přílohu přidejte do Podkladů před zahájením práce",
  "stale-evidence": "Podklady se mezitím změnily. Načtěte aktuální stav a zkontrolujte své změny.",
  "invalid-upload": "Zkontrolujte název a formát souboru",
  "renderer-busy": "Vytváření PDF je právě vytížené, zkuste to znovu za chvíli",
  "pdf-render-failed": "PDF se nepodařilo vytvořit. Zkontrolujte šablonu a zkuste to znovu",
  "invalid-template": "Zkontrolujte obsah ZIP a soubor index.hbs podle vzorové šablony",
  "unknown-template": "Šablona není dostupná",
  "unknown-contact": "Kontakt není dostupný",
  "stale-invoice": "Faktura byla mezitím změněna nebo odstraněna. Načtěte ji znovu",
  "invoice-with-payment": "Změně brání úhrada spojená s fakturou",
  "invoice-with-correction": "Změně brání navazující opravný doklad",
  "invoice-with-evidence": "Změna by porušila vazbu na podklad nebo plnění",
  "stale-contact": "Kontakt se mezitím změnil. Otevřete kontakt znovu.",
  "vat-registry-unavailable": "Registr DPH je nedostupný. Zkuste ověření později.",
  "ros-unavailable": "Z registru osob se nepodařilo načíst datové schránky a e-mail.",
  "body-too-large": "Soubor nebo doklad je příliš velký",
  "invalid-pdf": "Vyberte platný soubor PDF",
  "received-only": "PDF lze připojit pouze k přijatému dokladu",
  "invalid-email": "Zadejte platnou e-mailovou adresu",
  "verification-failed": "Ověření se nezdařilo. Zkontrolujte kód nebo začněte znovu.",
  "mail-failed": "Ověřovací zprávu nelze doručit. Zkuste to později.",
  "passkey-verification-failed": "Server nemohl ověřit nový klíč. Platnost žádosti mohla vypršet. Začněte znovu.",
  "recovery-expired": "V tomto prohlížeči není platná žádost o obnovu.",
  "recovery-pending": "Obnova zatím čeká na dokončení.",
  "last-key": "Poslední klíč nelze odebrat. Potvrďte akci jiným klíčem.",
  "key-exists": "Tento klíč už je zaregistrován.",
  "write-access-denied": "Máte přístup pouze pro čtení.",
  "owner-required": "Pouze pro správce.",
  "identity-changed": "Přihlášený uživatel se změnil. Zkontrolujte účet a firmu.",
  "company-access-denied": "K této firmě již nemáte přístup.",
  "sign-in-required": "Přihlaste se znovu.",
  "ares-unavailable": "ARES je nedostupný, zkuste to znovu",
  "ares-not-found": "IČO nenalezeno v ARES",
  "already-onboarded": "Profil už je nastavený. Obnovte stránku.",
  "subject-state-changed": "Seznam subjektů se změnil. Obnovte stránku.",
  "ares-refine": "Upřesněte jméno nebo zadejte osmimístné IČO",
  "ares-incomplete": "ARES nevrátil úplné údaje",
  "try-later": "Příliš mnoho pokusů. Zkuste to později.",
};

export function validationText(code?: string) {
  if (!code) return;
  return formatDiagnostic(isDiagnosticCode(code) ? code : "invalid-request");
}

export function errorText(error: unknown) {
  const data = error as { data?: { error?: string; errors?: { code: string }[] }; error?: string };
  const issues = error instanceof ContractError ? error.issues : data?.data?.errors;
  if (Array.isArray(issues) && issues.length) {
    return [...new Set(issues.map((issue) => validationText(issue.code)))].join(" · ");
  }
  const code = data?.data?.error ?? data?.error;
  if (isDiagnosticCode(code)) return formatDiagnostic(code);
  return (
    (code && Object.hasOwn(messages, code) && messages[code]) || "Operace se nezdařila. Ověřte spojení se serverem."
  );
}
