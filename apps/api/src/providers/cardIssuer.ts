import crypto from "node:crypto";

export interface IssuedPseudoCard {
  maskedPan: string;
  fullPseudoPan: string;
  last4: string;
  expiry: string;
  cvv: string;
  provider: string;
}

/**
 * Pluggable Card Issuer interface.
 * In production, swap SandboxCardIssuerProvider for Sudo Africa, Maplerad,
 * or Stripe Issuing without changing any card policy or UI logic.
 */
export interface CardIssuerProvider {
  readonly name: string;
  issueVirtualSubCard(label: string, slotIndex: number): IssuedPseudoCard;
}

function computeLuhnCheckDigit(prefix15: string): string {
  let sum = 0;
  for (let i = 0; i < prefix15.length; i++) {
    let digit = Number(prefix15[prefix15.length - 1 - i]);
    if (i % 2 === 0) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return String((10 - (sum % 10)) % 10);
}

export class SandboxCardIssuerProvider implements CardIssuerProvider {
  public readonly name = "sandbox-issuer (Sudo/Maplerad-ready adapter)";

  public issueVirtualSubCard(label: string, slotIndex: number): IssuedPseudoCard {
    // Deterministic-feeling but unique Luhn-valid pseudo Visa BIN (4291 84xx xxxx xxxx)
    const hash = crypto
      .createHash("sha256")
      .update(`${label}:${slotIndex}:${crypto.randomBytes(8).toString("hex")}`)
      .digest("hex");

    const numericStream = Array.from(hash)
      .map((ch) => parseInt(ch, 16) % 10)
      .join("");

    const first15 = `429184${numericStream.slice(0, 9)}`;
    const checkDigit = computeLuhnCheckDigit(first15);
    const raw16 = `${first15}${checkDigit}`;
    const last4 = raw16.slice(-4);
    const fullPseudoPan = raw16.replace(/(.{4})/g, "$1 ").trim();
    const maskedPan = `4291 •••• •••• ${last4}`;

    const month = String((parseInt(hash.slice(0, 2), 16) % 12) + 1).padStart(
      2,
      "0"
    );
    const year = String(28 + (slotIndex % 3));
    const cvv = numericStream.slice(10, 13).padEnd(3, "7");

    return {
      maskedPan,
      fullPseudoPan,
      last4,
      expiry: `${month}/${year}`,
      cvv,
      provider: this.name,
    };
  }
}

export function createCardIssuerProvider(): CardIssuerProvider {
  // Future adapters: SudoAfricaCardIssuer, MapleradCardIssuer, StripeIssuingProvider
  return new SandboxCardIssuerProvider();
}
