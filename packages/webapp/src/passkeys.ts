import {
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";

// Keep OS error text, account details and credential payloads out of diagnostics.
export class PasskeyFailure extends Error {
  readonly incompleteVerification: boolean;

  constructor(error: unknown, operation: "create" | "authenticate") {
    const name = error instanceof Error ? error.name : "";
    super(describe(name, operation));
    this.incompleteVerification = operation === "authenticate" && name === "NotAllowedError";
  }
}

function describe(name: string, operation: "create" | "authenticate") {
  switch (name) {
    case "SecurityError":
      return "Prohlížeč pro tuto adresu nepovolil přístupové klíče. Zkontrolujte adresu aplikace.";
    case "InvalidStateError":
      return "Tento správce už má klíč k účtu. Zvolte jiného správce nebo zařízení.";
    case "ConstraintError":
    case "NotSupportedError":
      return "Zvolené zařízení nepodporuje požadovaný způsob ověření. Zkuste jiný správce klíčů nebo jiné zařízení.";
    case "AbortError":
      return "Ověření bylo přerušeno. Zkuste to znovu.";
    case "NotAllowedError":
      // Browsers use the same error for cancellation, timeout and failed device handoffs.
      return operation === "create"
        ? "Zařízení nedokončilo uložení klíče. Zkuste to znovu nebo zvolte jiné zařízení."
        : "Ověření se nedokončilo. Zkuste to znovu a vyberte zařízení, kde máte klíč uložený.";
    default:
      return operation === "create"
        ? "Správci přístupových klíčů se nepodařilo uložit klíč. Zkuste jiného správce nebo jiné zařízení."
        : "Zařízení nedokončilo ověření přístupovým klíčem. Zkuste to znovu.";
  }
}

export async function createPasskey(options: PublicKeyCredentialCreationOptionsJSON, local: boolean) {
  const optionsJSON: PublicKeyCredentialCreationOptionsJSON = local
    ? {
        ...options,
        authenticatorSelection: { ...options.authenticatorSelection, authenticatorAttachment: "platform" },
        hints: ["client-device"],
      }
    : options;
  try {
    return await startRegistration({ optionsJSON });
  } catch (e) {
    throw new PasskeyFailure(e, "create");
  }
}

export async function authenticateWithPasskey(optionsJSON: PublicKeyCredentialRequestOptionsJSON) {
  try {
    return await startAuthentication({ optionsJSON });
  } catch (e) {
    throw new PasskeyFailure(e, "authenticate");
  }
}
