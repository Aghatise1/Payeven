"use client";

import { useState } from "react";
import { Minus, Plus } from "@phosphor-icons/react";

const FAQ_ITEMS = [
  {
    q: "How do the 10 isolated virtual cards work?",
    a: "Your main PayEven vault funds up to 10 separate sub-cards, one per subscription or bill. If a service tries to overcharge or renew after you freeze its card, the charge is declined and your main balance is never touched. During the hackathon, cards run through a realistic sandbox issuer designed to connect to Sudo Africa or Maplerad in production.",
  },
  {
    q: "How does PayEven know when I stop using an app?",
    a: "Each sub-card links to an activity monitor tracking days since your last session. When inactivity passes your threshold before the next billing date, PayEven notifies you so you can freeze that card with one tap and move its leftover balance into Yield.",
  },
  {
    q: "Where does swept idle money earn yield?",
    a: "Idle card balances sweep directly into your Stellar Yield Vault on Stellar Testnet with a clickable Stellar Expert transaction proof. You can inspect your yield balance, APY estimate, and every on-chain settlement under the Yield tab.",
  },
  {
    q: "What can I automate under Bills?",
    a: "You can schedule recurring monthly bills like Airtel WiFi, recurring team payroll, or paste a raw list of students for a group registration batch. PayEven removes duplicate entries and settles the full list in one atomic Stellar transaction.",
  },
  {
    q: "Can the agent spend money without asking me first?",
    a: "No. Ask-First safety is on by default, so every action waits for your approval. Full autonomous Turbo Mode only activates after you sign an explicit agreement with hard spending caps in Settings, and you can revoke it anytime with the Kill Switch.",
  },
];

export function FaqAccordion() {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <div className="divide-y divide-[var(--pe-border)] border-y border-[var(--pe-border)]">
      {FAQ_ITEMS.map((item, idx) => {
        const isOpen = openIdx === idx;
        return (
          <div key={item.q}>
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpenIdx(isOpen ? null : idx)}
              className="flex w-full cursor-pointer items-center justify-between gap-4 py-5 text-left text-sm font-medium text-[var(--pe-ink)] transition-opacity duration-150 hover:opacity-75 sm:text-base"
            >
              <span>{item.q}</span>
              <span className="shrink-0 text-[var(--pe-muted)]">
                {isOpen ? <Minus size={16} /> : <Plus size={16} />}
              </span>
            </button>
            {isOpen && (
              <p className="max-w-[64ch] pb-5 text-sm leading-relaxed text-[var(--pe-muted)]">
                {item.a}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
