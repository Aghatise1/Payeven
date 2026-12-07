"use client";

export interface FreighterConnectResult {
  connected: boolean;
  publicKey?: string;
  error?: string;
}

export async function connectFreighterExtension(): Promise<FreighterConnectResult> {
  try {
    const freighter = await import("@stellar/freighter-api");
    const { isConnected } = await freighter.isConnected();
    if (!isConnected) {
      return {
        connected: false,
        error:
          "Freighter browser extension not detected. Install Freighter or keep using your instant Friendbot Stellar Testnet Vault.",
      };
    }

    const access = await freighter.requestAccess();
    if (access.error || !access.address) {
      return {
        connected: false,
        error: access.error || "Freighter wallet access was declined.",
      };
    }

    return {
      connected: true,
      publicKey: access.address,
    };
  } catch (err) {
    return {
      connected: false,
      error:
        err instanceof Error
          ? err.message
          : "Unable to connect Freighter extension.",
    };
  }
}
