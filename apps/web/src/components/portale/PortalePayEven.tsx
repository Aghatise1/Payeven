"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { PORTALE_CONTENT } from "./content";
import { drawProduct } from "./product";
import { lerpQuad, quadToMatrix3d, rectQuad, scaleQuad, segment, type Quad } from "./quad";
import { bakeScene, IMAGE, slabCorners } from "./scene";
import s from "./PortalePayEven.module.css";

gsap.registerPlugin(ScrollTrigger);

const CARD_CORNERS = slabCorners(PORTALE_CONTENT.art.scene);
const CARD_CY = CARD_CORNERS.reduce((a, [, y]) => a + y, 0) / 4 / IMAGE.h;
const inOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

function Wordmark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 1400 192" aria-hidden="true" className={className}>
      <text
        x="0"
        y="192"
        fontSize={192 / 0.71}
        fontWeight="500"
        textLength="1400"
        lengthAdjust="spacingAndGlyphs"
        fill="var(--wordmark)"
        style={{ fontFamily: "var(--p-font)" }}
      >
        {PORTALE_CONTENT.brand.toUpperCase()}
      </text>
    </svg>
  );
}

function Words({ text }: { text: string }) {
  const words = text.split(" ");
  return (
    <>
      {words.map((word, idx) => (
        <span key={`${word}-${idx}`}>
          <span className={s.word} data-word="">
            {word}
          </span>
          {idx < words.length - 1 ? " " : ""}
        </span>
      ))}
    </>
  );
}

export function PortalePayEven() {
  const rootRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const mediaRef = useRef<HTMLDivElement>(null);
  const overRef = useRef<HTMLDivElement>(null);
  const photoBoxRef = useRef<HTMLDivElement>(null);
  const lightPlaneRef = useRef<HTMLDivElement>(null);
  const portalPlaneRef = useRef<HTMLDivElement>(null);
  const portalFillRef = useRef<HTMLDivElement>(null);
  const portalRimRef = useRef<HTMLDivElement>(null);
  const heroCopyRef = useRef<HTMLDivElement>(null);
  const readyRef = useRef<HTMLElement>(null);
  const cardImgRef = useRef<HTMLImageElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);

  const [sceneUrl, setSceneUrl] = useState<string | null>(null);
  const [productUrl, setProductUrl] = useState<string | null>(null);
  const [navTheme, setNavTheme] = useState<"light" | "dark">("light");
  const [readyShown, setReadyShown] = useState(false);

  // Instant visible card-on-screen (no 00% -> 100% preloader)
  const portalState = useRef({ scale: 1, face: 1, flash: 0, p: 0 });

  useEffect(() => {
    const root = rootRef.current;
    const main = mainRef.current;
    const media = mediaRef.current;
    const over = overRef.current;
    const photoBox = photoBoxRef.current;
    const lightPlane = lightPlaneRef.current;
    const portalPlane = portalPlaneRef.current;
    const portalFill = portalFillRef.current;
    const portalRim = portalRimRef.current;
    const heroCopy = heroCopyRef.current;
    const ready = readyRef.current;
    if (
      !root ||
      !main ||
      !media ||
      !over ||
      !photoBox ||
      !lightPlane ||
      !portalPlane ||
      !portalFill ||
      !portalRim ||
      !heroCopy ||
      !ready
    ) {
      return;
    }

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    window.scrollTo(0, 0);
    ScrollTrigger.config({ ignoreMobileResize: true });

    let cancelled = false;
    const createdUrls: string[] = [];
    const state = portalState.current;
    state.scale = 1;
    state.face = 1;
    state.flash = 0;
    state.p = 0;

    let lastSig = "";
    let layoutDirty = true;
    const ro = new ResizeObserver(() => {
      layoutDirty = true;
    });
    ro.observe(media);
    ro.observe(photoBox);

    let rafId = 0;
    const drawPortal = () => {
      const sig = `${state.scale.toFixed(4)}|${state.face.toFixed(4)}|${state.flash.toFixed(4)}|${state.p.toFixed(4)}`;
      if (layoutDirty || sig !== lastSig) {
        layoutDirty = false;
        lastSig = sig;

        const W = media.offsetWidth || window.innerWidth;
        const H = media.offsetHeight || window.innerHeight;
        const bx = photoBox.offsetLeft;
        const by = photoBox.offsetTop;
        const bw = photoBox.offsetWidth;
        const bh = photoBox.offsetHeight;

        const sc = `scale(${state.scale})`;
        media.style.transform = sc;
        over.style.transform = sc;

        if (bw > 0 && bh > 0) {
          const base = CARD_CORNERS.map(([x, y]) => ({
            x: bx + (x / IMAGE.w) * bw,
            y: by + (y / IMAGE.h) * bh,
          })) as Quad;
          const c = {
            x: base.reduce((a, q) => a + q.x, 0) / 4,
            y: base.reduce((a, q) => a + q.y, 0) / 4,
          };

          const p = reduced ? 0 : state.p;
          const d = 1 + 0.18 * inOut(segment(p, 0, 0.7));
          photoBox.style.transformOrigin = `${c.x - bx}px ${c.y - by}px`;
          photoBox.style.transform = `scale(${d})`;

          const inPhoto = scaleQuad(base, c, d);
          const h =
            ((inPhoto[3].y - inPhoto[0].y + inPhoto[2].y - inPhoto[1].y) / 2) *
            1.06;
          const turned = lerpQuad(
            inPhoto,
            rectQuad(c.x, c.y, (h * 652) / 1024, h),
            inOut(segment(p, 0, 0.45))
          );
          const coverH = Math.max(H, (W * 1024) / 652) * 1.2;
          const cover = rectQuad(W / 2, H / 2, (coverH * 652) / 1024, coverH);
          const quad = lerpQuad(turned, cover, Math.pow(segment(p, 0.5, 0.82), 3));
          const m = quadToMatrix3d(652, 1024, quad);
          lightPlane.style.transform = m;
          portalPlane.style.transform = m;

          lightPlane.style.opacity = String(
            state.face * (1 - segment(p, 0.15, 0.4))
          );
          portalRim.style.opacity = String(
            Math.max(state.flash, segment(p, 0.1, 0.4))
          );
          portalFill.style.opacity = String(segment(p, 0.35, 0.62));
        }
      }
      rafId = requestAnimationFrame(drawPortal);
    };
    rafId = requestAnimationFrame(drawPortal);

    // Subtle glass cursor disc on desktop pointer devices
    let cursorRaf = 0;
    let cx = window.innerWidth / 2;
    let cy = window.innerHeight / 2;
    let tx = cx;
    let ty = cy;
    let lastT = performance.now();
    const isFinePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

    const onPointerMove = (e: PointerEvent) => {
      tx = e.clientX;
      ty = e.clientY;
      if (cursorRef.current) cursorRef.current.style.opacity = "1";
    };
    const onMouseOut = (e: MouseEvent) => {
      if (!e.relatedTarget && cursorRef.current) {
        cursorRef.current.style.opacity = "0";
      }
    };
    if (isFinePointer) {
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      document.addEventListener("mouseout", onMouseOut);
      const stepCursor = (now: number) => {
        const dt = Math.min(48, now - lastT);
        lastT = now;
        const k = 1 - Math.pow(0.7, dt / 16.67);
        cx += (tx - cx) * k;
        cy += (ty - cy) * k;
        if (cursorRef.current) {
          cursorRef.current.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`;
        }
        cursorRaf = requestAnimationFrame(stepCursor);
      };
      cursorRaf = requestAnimationFrame(stepCursor);
    }

    // Set up GSAP intro + ScrollTrigger immediately (no waiting on preloader!)
    const gsapCtx = gsap.context(() => {
      const navEl = root.querySelector('[data-intro="nav"]');
      const h1El = root.querySelector('[data-intro="headline"]');
      const h1Words = root.querySelectorAll('[data-intro="headline"] [data-word]');
      const btnsEl = root.querySelector('[data-intro="buttons"]');
      const leadEl = root.querySelector('[data-intro="lead"]');

      const readyCardBox = root.querySelector('[data-ready="cardBox"]');
      const readyCardFloat = root.querySelector('[data-ready="cardFloat"]');
      const readyFirst = root.querySelector('[data-ready="first"]');
      const readyFirstWords = root.querySelectorAll('[data-ready="first"] [data-word]');
      const readySecond = root.querySelector('[data-ready="second"]');
      const readySecondWords = root.querySelectorAll('[data-ready="second"] [data-word]');
      const readyWordmark = root.querySelector('[data-ready="wordmark"]');
      const readyMore = root.querySelector('[data-ready="more"]');
      const readyText = root.querySelector('[data-ready="text"]');
      const readyCta = root.querySelector('[data-ready="cta"]');

      const readyTl = gsap.timeline({ paused: true });
      if (reduced) {
        readyTl.to(
          [readyCardBox, readyFirst, readySecond, readyWordmark, readyMore, readyText, readyCta],
          { opacity: 1, duration: 0.35, ease: "power1.out" },
          0
        );
      } else {
        readyTl
          .to(readyCardBox, { opacity: 1, duration: 0.45, ease: "power1.out" }, 0)
          .fromTo(
            readyCardFloat,
            { rotationY: -64, rotation: 16, scale: 0.78, filter: "blur(14px) brightness(1.4)" },
            {
              rotationY: 0,
              rotation: 0,
              scale: 1,
              filter: "blur(0px) brightness(1)",
              duration: 1.2,
              ease: "power3.out",
              clearProps: "filter",
            },
            0
          )
          .set([readyFirst, readySecond], { opacity: 1 }, 0.1)
          .fromTo(
            readyFirstWords,
            { opacity: 0, filter: "blur(12px)", yPercent: 25 },
            {
              opacity: 1,
              filter: "blur(0px)",
              yPercent: 0,
              duration: 0.6,
              ease: "power2.out",
              stagger: 0.08,
              clearProps: "filter,transform",
            },
            0.12
          )
          .fromTo(
            readySecondWords,
            { opacity: 0, filter: "blur(12px)", yPercent: 25 },
            {
              opacity: 1,
              filter: "blur(0px)",
              yPercent: 0,
              duration: 0.6,
              ease: "power2.out",
              stagger: 0.08,
              clearProps: "filter,transform",
            },
            0.24
          )
          .to(readyWordmark, { opacity: 1, duration: 0.8, ease: "power1.out" }, 0.3)
          .fromTo(
            [readyMore, readyText, readyCta],
            { opacity: 0, filter: "blur(10px)" },
            {
              opacity: 1,
              filter: "blur(0px)",
              duration: 0.5,
              stagger: 0.08,
              ease: "power2.out",
              clearProps: "filter",
            },
            0.42
          );
      }

      // Immediate quiet entrance on Screen 1 (no 00% -> 100% counter)
      if (reduced) {
        gsap.set([navEl, h1El, btnsEl, leadEl], { opacity: 1 });
      } else {
        const intro = gsap.timeline();
        intro
          .to(state, { keyframes: { flash: [0, 0.85, 0] }, duration: 0.6, ease: "power1.out" }, 0.1)
          .fromTo(
            navEl,
            { opacity: 0, filter: "blur(6px)" },
            { opacity: 1, filter: "blur(0px)", duration: 0.5, ease: "power2.out", clearProps: "filter" },
            0.05
          )
          .set(h1El, { opacity: 1 }, 0.12)
          .fromTo(
            h1Words,
            { opacity: 0, filter: "blur(10px)", yPercent: 22 },
            {
              opacity: 1,
              filter: "blur(0px)",
              yPercent: 0,
              duration: 0.6,
              ease: "power2.out",
              stagger: 0.08,
              clearProps: "filter,transform",
            },
            0.12
          )
          .fromTo(
            [btnsEl, leadEl],
            { opacity: 0, filter: "blur(8px)" },
            {
              opacity: 1,
              filter: "blur(0px)",
              duration: 0.5,
              stagger: 0.1,
              ease: "power2.out",
              clearProps: "filter",
            },
            0.35
          );
      }

      // Scroll-pinned portal dive from Screen 1 -> Screen 2 (immediate transition on scroll, zero bottom gap)
      const proxy = { p: 0 };
      let playedReady = false;
      gsap.to(proxy, {
        p: 1,
        ease: "none",
        scrollTrigger: {
          trigger: main,
          start: "top top",
          end: () => `+=${Math.round(window.innerHeight * 0.85)}`,
          pin: true,
          anticipatePin: 1,
          scrub: reduced ? true : 0.35,
          invalidateOnRefresh: true,
          onUpdate: () => {
            const p = proxy.p;
            state.p = p;

            if (reduced) {
              const rf = segment(p, 0.25, 0.55);
              ready.style.opacity = String(rf);
              ready.style.visibility = rf > 0 ? "visible" : "hidden";
              if (p >= 0.55 && !playedReady) {
                playedReady = true;
                readyTl.timeScale(1).play();
                setNavTheme("dark");
                setReadyShown(true);
              } else if (p < 0.25 && playedReady) {
                playedReady = false;
                readyTl.timeScale(2).reverse();
                setNavTheme("light");
                setReadyShown(false);
              }
            } else {
              heroCopy.style.transform = `translateY(calc(-120 * ${segment(p, 0.05, 0.6)} * var(--u)))`;
              const rf = segment(p, 0.52, 0.68);
              ready.style.opacity = String(rf);
              ready.style.visibility = rf > 0 ? "visible" : "hidden";

              const wantDark = p >= 0.76;
              setNavTheme((prev) =>
                prev === (wantDark ? "dark" : "light") ? prev : wantDark ? "dark" : "light"
              );
              setReadyShown((prev) => (prev === wantDark ? prev : wantDark));

              if (p >= 0.8 && !playedReady) {
                playedReady = true;
                readyTl.timeScale(1).play();
              } else if (p < 0.74 && playedReady) {
                playedReady = false;
                readyTl.timeScale(2).reverse();
              }
            }
          },
        },
      });
    }, root);

    // Bake WebGL2 lunar monolith and metallic 2D card silently in background
    void Promise.allSettled([
      bakeScene(PORTALE_CONTENT.art.scene, () => {}),
      drawProduct(PORTALE_CONTENT.art.product, PORTALE_CONTENT.brand),
    ]).then(([sRes, pRes]) => {
      if (cancelled) return;
      if (sRes.status === "fulfilled") {
        createdUrls.push(sRes.value);
        setSceneUrl(sRes.value);
      }
      if (pRes.status === "fulfilled") {
        createdUrls.push(pRes.value);
        setProductUrl(pRes.value);
      }
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      cancelAnimationFrame(cursorRaf);
      ro.disconnect();
      if (isFinePointer) {
        window.removeEventListener("pointermove", onPointerMove);
        document.removeEventListener("mouseout", onMouseOut);
      }
      gsapCtx.revert();
      for (const u of createdUrls) URL.revokeObjectURL(u);
    };
  }, []);

  // Gentle ambient float + tilt once product image mounts
  useEffect(() => {
    const img = cardImgRef.current;
    if (!img || !productUrl) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        img,
        { yPercent: 0.75, rotation: -0.75 },
        {
          yPercent: -0.75,
          rotation: 0.75,
          duration: 3.2,
          ease: "sine.inOut",
          yoyo: true,
          repeat: -1,
        }
      );
      gsap.set(img, { transformPerspective: 1200 });
      const qRotY = gsap.quickTo(img, "rotationY", { duration: 0.8, ease: "power2.out" });
      const qRotX = gsap.quickTo(img, "rotationX", { duration: 0.8, ease: "power2.out" });
      const onTilt = (e: PointerEvent) => {
        qRotY((e.clientX / window.innerWidth - 0.5) * 16);
        qRotX(-(e.clientY / window.innerHeight - 0.5) * 12);
      };
      window.addEventListener("pointermove", onTilt, { passive: true });
      return () => window.removeEventListener("pointermove", onTilt);
    });

    return () => ctx.revert();
  }, [productUrl]);

  const activeLabel = readyShown
    ? PORTALE_CONTENT.nav.readyActive
    : PORTALE_CONTENT.nav.heroActive;

  return (
    <div id="top" ref={rootRef} className={s.root}>
      {/* Minimalist Fixed Navigation */}
      <header className={s.nav} data-intro="nav" data-theme={navTheme}>
        <a href="#top" aria-label="PayEven home" className={s.navBrand}>
          {PORTALE_CONTENT.brand}
        </a>

        <nav aria-label="Primary navigation" className={s.navPill}>
          {PORTALE_CONTENT.nav.links.map((item) => (
            <a
              key={item.label}
              href={item.href}
              className={s.navLink}
              data-active={activeLabel === item.label ? "true" : "false"}
            >
              {item.label}
              <span className={s.navBar} aria-hidden="true" />
            </a>
          ))}
        </nav>

        <div className={s.navRight}>
          <Link href="/login" className={s.accountPill}>
            <img
              src="/assets/icon-account.svg"
              alt=""
              aria-hidden="true"
              className={s.accountIcon}
            />
            <span>{PORTALE_CONTENT.nav.account}</span>
          </Link>
          <Link href="/signup" className={s.navCta}>
            {PORTALE_CONTENT.nav.cta}
          </Link>
        </div>
      </header>

      <div className={s.pinWrap}>
        <main id="main-content" ref={mainRef} className={s.main}>
          {/* Media Layer (z 1): WebGL2 lunar monolith + PayEven glowing card face */}
          <div ref={mediaRef} className={s.media} style={{ transform: "scale(1)" }}>
            <div
              ref={photoBoxRef}
              className={s.photoBox}
              style={{ "--card-cy": CARD_CY } as React.CSSProperties}
            >
              <div className={s.fallbackSky} />
              {sceneUrl && (
                <img
                  src={sceneUrl}
                  alt="Obsidian PayEven monolith standing on a cratered lunar plain"
                  className={s.photoImg}
                  style={{ position: "relative", zIndex: 1 }}
                />
              )}
            </div>

            <div ref={lightPlaneRef} className={`${s.plane} ${s.cardLight}`}>
              <div className={s.cardFace}>
                <span className={s.cardBrand}>{PORTALE_CONTENT.brand}</span>
                <img
                  src="/assets/card-chip.svg"
                  alt=""
                  aria-hidden="true"
                  className={s.cardChip}
                />
                <span className={s.cardName}>{PORTALE_CONTENT.card.name}</span>
                <span className={s.cardNumber}>{PORTALE_CONTENT.card.number}</span>
              </div>
            </div>
          </div>

          {/* Hero Copy Layer (z 2) — Minimalist, zero extra badge/subtext */}
          <div ref={heroCopyRef} className={s.heroCopy}>
            <div className={s.heroCol}>
              <h1
                className={s.heroHeadline}
                data-intro="headline"
                aria-label={`${PORTALE_CONTENT.hero.lines[0]} ${PORTALE_CONTENT.hero.lines[1]}`}
              >
                <span className={s.heroLine} aria-hidden="true">
                  <Words text={PORTALE_CONTENT.hero.lines[0]} />
                </span>
                <span className={s.heroLine} aria-hidden="true">
                  <Words text={PORTALE_CONTENT.hero.lines[1]} />
                </span>
              </h1>
            </div>

            <div className={s.heroButtons} data-intro="buttons">
              <Link href="/signup" className={s.btnPrimary}>
                {PORTALE_CONTENT.hero.primary}
              </Link>
              <Link href="/login" className={s.btnSecondary}>
                {PORTALE_CONTENT.hero.secondary}
              </Link>
            </div>

            <p className={s.heroLead} data-intro="lead">
              {PORTALE_CONTENT.hero.lead}
            </p>
          </div>

          {/* Over Layer (z 3): Portal rim & white fill */}
          <div ref={overRef} className={s.over} style={{ transform: "scale(1)" }}>
            <div ref={portalPlaneRef} className={s.plane}>
              <div ref={portalFillRef} className={s.portalFill} />
              <div ref={portalRimRef} className={s.portalRim} />
            </div>
          </div>

          {/* Ready Layer (z 4): Screen 2 — Floating Metallic PayEven Card */}
          <section id="ready" ref={readyRef} className={s.ready} aria-label="PayEven card">
            <div className={s.readyWordmarkWrap} data-ready="wordmark">
              <Wordmark className={s.readyWordmark} />
            </div>

            <div className={s.readyCardBox} data-ready="cardBox">
              <div className={s.readyCardFloat} data-ready="cardFloat">
                {productUrl && (
                  <img
                    ref={cardImgRef}
                    src={productUrl}
                    alt="PayEven Stellar Vault metallic virtual card"
                    className={s.readyCardImg}
                  />
                )}
              </div>
            </div>

            <h2
              className={s.readyHeading}
              aria-label={`${PORTALE_CONTENT.ready.first} ${PORTALE_CONTENT.ready.second}`}
            >
              <span className={s.readyFirst} data-ready="first" aria-hidden="true">
                <Words text={PORTALE_CONTENT.ready.first} />
              </span>
              <span className={s.readySecond} data-ready="second" aria-hidden="true">
                <Words text={PORTALE_CONTENT.ready.second} />
              </span>
            </h2>

            <Link href="/login" className={s.morePill} data-ready="more">
              <img
                src="/assets/icon-plus.svg"
                alt=""
                aria-hidden="true"
                className={s.plusIcon}
              />
              <span>{PORTALE_CONTENT.ready.more}</span>
            </Link>

            <p className={s.readyText} data-ready="text">
              {PORTALE_CONTENT.ready.text}
            </p>

            <Link href="/signup" className={s.readyCta} data-ready="cta">
              {PORTALE_CONTENT.ready.cta}
            </Link>
          </section>
        </main>
      </div>

      <div ref={cursorRef} className={s.cursor} aria-hidden="true" />
    </div>
  );
}
