import type { Metadata } from "next";
import { OgletFace } from "@/components/OgletFace";
import styles from "./not-found.module.css";

export const metadata: Metadata = {
  title: "Page not found",
  description: "Return to PayEven or open your workspace.",
  robots: { index: false },
};

export default function NotFound() {
  return (
    <div className={styles.page}>
      <header>
        <a className={styles.brand} href="/">
          <svg width="32" height="32" viewBox="0 0 28 28" aria-hidden="true">
            <rect width="28" height="28" rx="9" fill="black" />
            <path fill="#81d3ef" d="M8 9h14l-2 4H6zm5 7h9l-2 4h-9z" />
          </svg>
          PayEven
        </a>
      </header>
      <main id="main-content" className={styles.content}>
        <div className={styles.art} aria-hidden="true">
          <svg viewBox="0 0 500 220" fill="none">
            <ellipse cx="250" cy="110" rx="248" ry="58" transform="rotate(-15 250 110)"
              stroke="currentColor" strokeOpacity=".35" strokeDasharray="4 6" />
            <g fill="#81d3ef">
              <path transform="translate(-12 0)" id="four" fillRule="evenodd" d="M65 129 125 45H177V126H193V155H177V179H140V155H65ZM101 126H140V71Z" />
              <use href="#four" x="266" />
              <path id="spark" d="M75 46Q76 32 88 31Q76 30 75 16Q74 30 62 31Q74 32 75 46Z" />
              <use href="#spark" x="374" y="117" />
            </g>
            <circle cx="21" cy="154" r="5" fill="#f0b90b" />
            <circle cx="466" cy="27" r="4" fill="currentColor" />
          </svg>
          <OgletFace agent="cookie" mood="thinking" size={165} className={styles.bob} />
        </div>
        <h1><span className="sr-only">404. </span>Page not found</h1>
        <p>Check the link or head back to PayEven.</p>
        <nav aria-label="Page recovery">
          <a href="/">Back home</a>
          <a href="/dashboard">Open workspace <span aria-hidden="true">&#8599;</span></a>
        </nav>
      </main>
    </div>
  );
}
