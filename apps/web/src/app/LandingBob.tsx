"use client";

import { useState } from "react";
import { OgletFace } from "../components/OgletAgentCrew";
import styles from "./landing.module.css";

export default function LandingBob() {
  const [reaction, setReaction] = useState(0);

  return (
    <figure className={styles.bobStage}>
      <button
        type="button"
        className={styles.bobButton}
        aria-label="Say hello to Bob"
        onClick={() => setReaction((value) => value + 1)}
      >
        <span key={reaction} className={reaction ? styles.bobLaugh : styles.bobFace}>
          <OgletFace agent="cookie" size={256} mood={reaction ? "happy" : "neutral"} />
        </span>
      </button>
      <figcaption aria-live="polite">{reaction ? "Hey there! I’m Bob." : "Say hi to Bob"}</figcaption>
    </figure>
  );
}

