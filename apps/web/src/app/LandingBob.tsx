"use client";

import { useState } from "react";
import { OgletFace } from "../components/OgletFace";
import styles from "./landing.module.css";

const examples = [
  ["What’s due this week?", "Music on Friday and Wi-Fi on Sunday. That’s ₦17,500 in total."],
  ["Can I cover both with ₦20,000?", "Yes. You’d have ₦2,500 left after both bills."],
  ["What if I pause the music plan?", "You’d save ₦2,500 this month. Shall we review the plan?"],
];

export default function LandingBob() {
  const [step, setStep] = useState(0);
  const [question, answer] = examples[step % examples.length];
  const next = () => setStep(value => value + 1);
  return (
    <section className={styles.stage} aria-label="Example conversation with Bob">
      <button type="button" className={styles.bob} onClick={next} aria-label="Ask Bob the next example question">
        <span key={step}><OgletFace agent="cookie" size={288} mood={step ? "happy" : "neutral"} /></span>
      </button>
      <div className={styles.conversation}>
        <div className={styles.exchange} aria-live="polite" aria-atomic="true">
          <div key={step}>
            <p className={styles.question}>{question}</p>
            <p className={styles.answer}>{answer}</p>
          </div>
        </div>
        <button className={styles.next} type="button" onClick={next}>
          Next example <span aria-hidden="true">→</span>
        </button>
      </div>
    </section>
  );
}
