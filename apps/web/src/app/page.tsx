import type { Metadata } from "next";
import styles from "./landing.module.css";
import LandingBob from "./LandingBob";

export const metadata: Metadata = {
  title: { absolute: "PayEven · Meet Bob" },
  description: "PayEven is a platform of AI agents for managing your finances. Meet Bob, your personal AI financial assistant.",
};

export default function HomePage() {
  const demoUrl = process.env.NEXT_PUBLIC_DEMO_VIDEO_URL?.trim();
  const hasDemo = demoUrl?.startsWith("https://");

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <a href="/" className={styles.logo} aria-label="PayEven home">
          <span className={styles.mark} aria-hidden="true"><i /><i /></span>
          PayEven
        </a>
        <a className={styles.signIn} href="/login">Sign in</a>
      </header>

      <main id="main-content">
        <section className={styles.hero} aria-labelledby="bob-title">
          <div>
            <p className={styles.kicker}>PayEven</p>
            <h1 id="bob-title">AI agents for managing your money</h1>
            <p className={styles.lede}>Meet Bob, your personal AI financial assistant. Ask him to review subscriptions, schedule bills, or prepare a transfer for your approval.</p>
            <a className={styles.action} href={hasDemo ? demoUrl : "#how-it-works"}
              target={hasDemo ? "_blank" : undefined} rel={hasDemo ? "noopener noreferrer" : undefined}>
              {hasDemo ? "Watch the demo" : "See how it works"} <span aria-hidden="true">{hasDemo ? "↗" : "↓"}</span>
            </a>
          </div>
          <LandingBob />
        </section>

        <section id="how-it-works" className={styles.work} aria-labelledby="work-title">
          <div>
            <h2 id="work-title">From a message to a plan</h2>
            <ol className={styles.steps}>
              <li><div><strong>Ask in plain English</strong><p>“Draft my monthly Airtel bill.”</p></div></li>
              <li><div><strong>Check the details</strong><p>Review the amount, date, or recipients together.</p></div></li>
              <li><div><strong>Give the go-ahead</strong><p>Save the bill or approve the transfer.</p></div></li>
            </ol>
          </div>
          <div className={styles.cardArt}>
            <picture>
              <source media="(max-width: 720px)" srcSet="/images/spiral-red-card-480.webp" />
              <img src="/images/spiral-red-card-960.webp" width={960} height={960} loading="lazy" decoding="async" alt="" />
            </picture>
            <div className={styles.virtualCard} aria-label="Illustration of a PayEven virtual card" role="img">
              <span>PayEven</span><small>Virtual card</small>
            </div>
          </div>
        </section>
      </main>
      <footer className={styles.footer}>
        <h2>Ready to try Bob?</h2>
        <a className={styles.action} href="/signup">Get started <span aria-hidden="true">↗</span></a>
      </footer>
    </div>
  );
}
