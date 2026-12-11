import type { Metadata } from "next";
import styles from "./landing.module.css";

export const metadata: Metadata = {
  title: { absolute: "PayEven · Meet Bob" },
  description: "Meet Bob, the PayEven assistant that prepares bills and wallet activity for your review.",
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
        <a className={styles.navLink} href="#how-it-works">How it works <span aria-hidden="true">↘</span></a>
      </header>
      <main id="main-content">
        <section className={styles.hero} aria-labelledby="bob-title">
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}><span aria-hidden="true" /> Your PayEven assistant</p>
            <h1 id="bob-title">Meet Bob.<br /><em>Money made<br className={styles.desktopBreak} /> manageable.</em></h1>
            <p className={styles.lede}>Ask Bob to prepare a bill, look up a coin, or put a transfer together. Review the details and approve right in chat.</p>
            <a className={styles.heroLink} href={hasDemo ? demoUrl : "#how-it-works"}
              target={hasDemo ? "_blank" : undefined} rel={hasDemo ? "noopener noreferrer" : undefined}>
              {hasDemo ? "Watch the demo" : "See Bob at work"} <span aria-hidden="true">↗</span>
            </a>
          </div>
          <div className={styles.heroArt} aria-hidden="true">
            <div className={styles.ring} />
            <div className={styles.ringInner} />
            <span className={styles.star}>✦</span>
            <span className={styles.starSmall}>✧</span>
            <div className={styles.bob}>
              <span className={styles.eyes}><i /><i /></span>
              <span className={styles.smile} />
            </div>
            <div className={styles.reply}><span>✦</span><div><b>Bob</b><p>Bill ready for review</p></div><span>✓</span></div>
          </div>
        </section>

        <figure className={styles.preview}>
          <picture>
            <source media="(max-width: 640px)" srcSet="/images/bob-bill-review-640.webp" />
            <img src="/images/bob-bill-review-960.webp" width={960} height={457} loading="lazy" decoding="async"
              alt="PayEven chat showing Bob preparing an Airtel Home Wi-Fi bill and offering a review button." />
          </picture>
          <figcaption>Bob prepares a monthly Airtel bill for review.</figcaption>
        </figure>

        <section id="how-it-works" className={styles.work} aria-labelledby="work-title">
          <div className={styles.workCopy}>
            <p className={styles.eyebrow}><span aria-hidden="true" /> How it works</p>
            <h2 id="work-title">From a message<br />to a plan.</h2>
            <ul className={styles.steps}>
              <li><span aria-hidden="true">↗</span><div><strong>Ask in plain English.</strong><p>“Draft my monthly Airtel bill.”</p></div></li>
              <li><span aria-hidden="true">◎</span><div><strong>Check the details.</strong><p>See the amount, date, or recipients together.</p></div></li>
              <li><span aria-hidden="true">✓</span><div><strong>Give the go-ahead.</strong><p>Save a bill or approve a wallet operation.</p></div></li>
            </ul>
          </div>
          <div className={styles.cardArt}>
            <picture>
              <source media="(max-width: 720px)" srcSet="/images/spiral-red-card-480.webp" />
              <img src="/images/spiral-red-card-960.webp" width={960} height={960} loading="lazy" decoding="async" alt="" />
            </picture>
            <div className={styles.virtualCard} aria-label="Illustration of a PayEven virtual card" role="img">
              <span>PayEven</span><span aria-hidden="true">✦</span><small>VIRTUAL CARD</small>
            </div>
          </div>
        </section>
      </main>
      <footer className={styles.footer}>
        <div><p className={styles.eyebrow}><span aria-hidden="true" /> PayEven</p><h2>What’s next, Bob?</h2></div>
        <div className={styles.actions}>
          <a href="/login">Sign in</a>
          <a href="/signup">Get started <span aria-hidden="true">↗</span></a>
        </div>
      </footer>
    </div>
  );
}
