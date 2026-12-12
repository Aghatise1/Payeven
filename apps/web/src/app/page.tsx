import type { Metadata } from "next";
import styles from "./landing.module.css";
import LandingBob from "./LandingBob";

export const metadata: Metadata = {
  title: { absolute: "PayEven · Meet Bob" },
  description: "PayEven is a platform of AI agents for managing your finances. Meet Bob, your personal AI financial assistant.",
};

export default function HomePage() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <a href="/" className={styles.logo} aria-label="PayEven home">
          <span className={styles.mark} aria-hidden="true"><i /><i /></span>PayEven
        </a>
        <a className={styles.signIn} href="/login">Sign in <span aria-hidden="true">↗</span></a>
      </header>
      <main id="main-content" className={styles.hero}>
        <div className={styles.copy}>
          <h1>Meet <em>Bob.</em></h1>
          <p>Your personal AI assistant for everyday money. Keep track of subscriptions, plan bills and review payments in one conversation.</p>
          <a className={styles.start} href="/signup">Get started <span aria-hidden="true">→</span></a>
        </div>
        <LandingBob />
      </main>
    </div>
  );
}
