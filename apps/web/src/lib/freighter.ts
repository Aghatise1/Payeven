"use client";

// Wallet extensions can return either a string or a structured {code, message}.
export function walletErrorMessage(value: unknown, fallback: string): string {
  const message = value && typeof value === "object" && "message" in value
    ? value.message : value;
  return typeof message === "string" && message.trim() ? message.trim() : fallback;
}

export interface FreighterConnectResult {
  connected: boolean;
  publicKey?: string;
  error?: string;
}

// An unlocked extension can answer getAddress even when its presence probe times out.
// Only an explicit user gesture may request site access, never an automatic retry.
async function walletResponse<T>(request: Promise<T>, timeout: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([request, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(
        "No wallet response. Unlock Freighter (Varial), allow this site in the extension, then reload this tab and try again."
      )), timeout);
    })]);
  } finally { clearTimeout(timer); }
}

export async function connectFreighterExtension(requestAccess=true): Promise<FreighterConnectResult> {
  try {
    const freighter = await import("@stellar/freighter-api");
    const current = await walletResponse(freighter.getAddress(),5000).catch(() => null);
    if (current?.address && !current.error) return { connected: true, publicKey: current.address };
    if (!requestAccess) return {connected:false};
    const access = await walletResponse(freighter.requestAccess(), 25000);
    if (access.error || !access.address) {
      return { connected: false, error: "Unlock Freighter and allow PayEven to connect. " +
        walletErrorMessage(access.error, "Wallet access was declined.") };
    }
    return { connected: true, publicKey: access.address };
  } catch (err) {
    return { connected: false, error: walletErrorMessage(err, "Unable to connect Freighter extension.") };
  }
}

export async function freighterNetwork() {
  const freighter = await import("@stellar/freighter-api");
  return walletResponse(freighter.getNetwork(), 7000);
}

export async function freighterSwapAccount(
  interactive:boolean,
  connect:(requestAccess:boolean)=>Promise<FreighterConnectResult> = connectFreighterExtension,
  network:()=>Promise<{networkPassphrase?:string;error?:unknown}> = freighterNetwork
) {
  const current=await connect(interactive);
  if (!current.connected || !current.publicKey) {
    if (!interactive) return;
    throw Error(current.error || "Connect Freighter to request a quote.");
  }
  const net=await network();
  if(net.error || net.networkPassphrase!=="Test SDF Network ; September 2015")
    throw Error("Switch Freighter to Stellar Testnet, then get a new quote.");
  return current.publicKey;
}

export interface FreighterSignResult {
  signedXdr?: string;
  signerAddress?: string;
  error?: string;
  rejected?: boolean;
}

export async function signStellarTransactionWithFreighter(
  xdr: string,
  networkPassphrase: string,
  address?: string
): Promise<FreighterSignResult> {
  try {
    const freighter = await import("@stellar/freighter-api");
    const current = await connectFreighterExtension();
    if (!current.connected) return { error:current.error };

    if (!current.publicKey || (address && current.publicKey !== address)) {
      return { error: "The Freighter account changed. Nothing signed. Switch back to the reviewed account or start a new review." };
    }
    const network = await freighterNetwork();
    if (network.error || network.networkPassphrase !== networkPassphrase) {
      return {
        error: "Freighter is on the wrong network. Switch Freighter to Stellar Testnet before signing.",
      };
    }
    const res = await walletResponse(freighter.signTransaction(xdr, {
      networkPassphrase,
      address,
    }), 55000);
    if (res.error || !res.signedTxXdr) {
      const msg = walletErrorMessage(res.error, "Signature declined in Freighter.");
      return {
        error: msg,
        rejected: /decline|reject|cancel|denied/i.test(msg),
      };
    }
    return {
      signedXdr: res.signedTxXdr,
      signerAddress: res.signerAddress,
    };
  } catch (err) {
    const msg = walletErrorMessage(err, "Freighter signing failed.");
    return { error: msg, rejected: /decline|reject|cancel|denied/i.test(msg) };
  }
}
