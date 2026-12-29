import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import * as QRCode from "qrcode";
import {
  ArrowRight, Check, Copy, Instagram, LoaderCircle,
  Pause, Play, Share2, Volume2, VolumeX, X,
} from "lucide-react";
import { HomepageProductCarousel } from "@/components/HomepageProductCarousel";
import { videoDeliveryUrl } from "@shared/videoDelivery";
import { CATEGORY_LABEL, FILM_AWARDS, FILM_AWARD_CATEGORIES, type FilmAwardCategory } from "@shared/film-awards";
import { copyText } from "@/lib/clipboard";
import "./paris-creator-week.css";

/**
 * Creator Film Awards (client, 5 Dec 2026). It replaced the Paris Creator
 * Week page and its Most Engaged Video competition, in the same format,
 * background and colours: "Can we remove the Creator Week Challenge? Keep
 * the format ... Creator Film Awards (heading on the popup page). Everything
 * should point to Creator Film Awards in the database for entries and enquiry
 * submissions, and we can update the US$25,000 per category." The facts are
 * from her OpenHouse page (entertheopenhouse.com/cannes). Creators enter a
 * category; brands send an enquiry; both go to server/filmAwards.ts.
 */

type JoiningAs = "creator" | "brand";
type Platform = "instagram" | "tiktok";
type Fields = "fullName" | "email" | "platform" | "handle" | "category" | "brandName" | "message";
type FieldErrors = Partial<Record<Fields, string>>;
type Result = { joiningAs: JoiningAs; name: string; category?: FilmAwardCategory; handle?: string; brandName?: string; updated: boolean };

const PAGE_PATH = "/creator-film-awards";
const SHARE_TITLE = "Creator Film Awards 2027";
const SHARE_TEXT = `Enter the Creator Film Awards at the ${FILM_AWARDS.place}, US$25,000 per category:`;
const VIDEO_SRC = videoDeliveryUrl("https://vz-97d498f7-34a.b-cdn.net/baee511a-14ff-4c9c-9ad1-6512b08e5e8f/play_720p.mp4", "player");
const signupUrl = `/register?role=creator&utm_source=creator-film-awards&utm_campaign=entry`;
const pageUrl = () => new URL(PAGE_PATH, window.location.origin).href;
const usd = (n: number) => `US$${n.toLocaleString("en-US")}`;

/**
 * The prize counts up once, the first time it comes into view, then rests.
 * It used to start again every 4.2 seconds, so for about a quarter of the time the
 * page showed a wrong amount (US$2,561, US$13,952) for a US$25,000 prize.
 */
function PrizeAmount({ value, paused }: { value: number; paused: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const [amount, setAmount] = useState(value);
  useEffect(() => {
    if (paused) { setAmount(value); return; }
    let frame = 0;
    let visible = false;
    let done = false;
    const startCycle = () => {
      if (!visible || done) return;
      const start = performance.now();
      const tick = (now: number) => {
        if (!visible) return;
        const progress = Math.min((now - start) / 1300, 1);
        setAmount(Math.round(value * (1 - Math.pow(1 - progress, 3))));
        if (progress < 1) frame = requestAnimationFrame(tick);
        else done = true;
      };
      frame = requestAnimationFrame(tick);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      cancelAnimationFrame(frame);
      if (visible) startCycle();
      else if (!done) setAmount(value);
    }, { threshold: .5 });
    if (ref.current) observer.observe(ref.current);
    return () => { visible = false; observer.disconnect(); cancelAnimationFrame(frame); };
  }, [paused, value]);
  return <strong ref={ref} aria-label={usd(value)}>{usd(amount)}</strong>;
}

export default function CreatorFilmAwards() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const userPausedVideo = useRef(false);
  const [joiningAs, setJoiningAs] = useState<JoiningAs>("creator");
  const [values, setValues] = useState({
    fullName: "", email: "", platform: "instagram" as Platform, handle: "", category: "" as FilmAwardCategory | "", brandName: "", message: "",
  });
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [requestError, setRequestError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [shareMessage, setShareMessage] = useState("");
  const [qrData, setQrData] = useState("");
  const [copied, setCopied] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [videoTime, setVideoTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(30);
  const [muted, setMuted] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [productOpen, setProductOpen] = useState(false);

  useEffect(() => {
    document.title = `${SHARE_TITLE} | MTRLZD`;
    QRCode.toDataURL(pageUrl(), {
      width: 176, margin: 4,
      color: { dark: "#d9e3ff", light: "#111525" },
      errorCorrectionLevel: "M",
    }).then(setQrData).catch(() => setShareMessage("QR code unavailable. Use Share or copy the link."));
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(query.matches);
    sync();
    query.addEventListener?.("change", sync);
    return () => query.removeEventListener?.("change", sync);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (reducedMotion) video.pause();
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) video.pause();
      else if (!reducedMotion && !userPausedVideo.current) void video.play().catch(() => setPlaying(false));
    }, { threshold: .1 });
    observer.observe(video);
    return () => observer.disconnect();
  }, [reducedMotion]);

  useEffect(() => {
    document.querySelector<HTMLElement>(".pcw [aria-invalid='true']")?.focus();
  }, [fieldErrors]);

  const updateValue = <K extends keyof typeof values>(field: K, value: (typeof values)[K]) => {
    setValues((current) => ({ ...current, [field]: value }));
    if (fieldErrors[field as Fields]) setFieldErrors((current) => ({ ...current, [field]: undefined }));
    setRequestError("");
  };
  const chooseJoiningAs = (as: JoiningAs) => { setJoiningAs(as); setFieldErrors({}); setRequestError(""); };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFieldErrors({});
    setRequestError("");
    setShareMessage("");
    setBusy(true);
    const body = joiningAs === "creator"
      ? { joiningAs, fullName: values.fullName, email: values.email, platform: values.platform, handle: values.handle.replace(/^@+/, ""), category: values.category }
      : { joiningAs, fullName: values.fullName, email: values.email, brandName: values.brandName, message: values.message };
    try {
      const response = await fetch("/api/creator-film-awards/submit", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const reply = await response.json().catch(() => ({}));
      if (!response.ok || !reply?.success) {
        const errors = reply?.fieldErrors;
        if (errors && typeof errors === "object") {
          setFieldErrors(Object.fromEntries(Object.entries(errors).map(([key, value]) =>
            [key, Array.isArray(value) ? value.join(" ") : String(value)])) as FieldErrors);
        }
        setRequestError(reply?.error || "We couldn't save that. Check the details and try again.");
        return;
      }
      setResult(joiningAs === "creator"
        ? { joiningAs, name: values.fullName.trim(), category: values.category as FilmAwardCategory, handle: values.handle.replace(/^@+/, "").toLowerCase(), updated: Boolean(reply.updated) }
        : { joiningAs, name: values.fullName.trim(), brandName: values.brandName.trim(), updated: Boolean(reply.updated) });
      requestAnimationFrame(() => document.getElementById("entry")?.scrollIntoView({ behavior: reducedMotion ? "instant" : "smooth", block: "center" }));
    } catch {
      setRequestError("We're having trouble connecting. Please try again in a moment.");
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    const url = pageUrl();
    setShareMessage("");
    if (navigator.share) {
      try {
        await navigator.share({ title: SHARE_TITLE, text: SHARE_TEXT, url });
        setShareMessage("Shared.");
        return;
      } catch {
        // Dismissal or unavailable native share falls through to copy.
      }
    }
    await copyLink();
  };
  const copyLink = async () => {
    const url = pageUrl();
    if (await copyText(url)) {
      setCopied(true);
      setShareMessage("Link copied.");
      window.setTimeout(() => setCopied(false), 2200);
    } else {
      setShareMessage(`Copy this link: ${url}`);
    }
  };

  const toggleVideo = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      userPausedVideo.current = false;
      void video.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    } else {
      userPausedVideo.current = true;
      video.pause(); setPlaying(false);
    }
  };
  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  };
  const tiltCard = (event: PointerEvent<HTMLElement>) => {
    if (reducedMotion || event.pointerType === "touch") return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const rx = ((event.clientY - bounds.top) / bounds.height - .5) * -8;
    const ry = ((event.clientX - bounds.left) / bounds.width - .5) * 9;
    event.currentTarget.style.setProperty("--tilt-x", `${rx}deg`);
    event.currentTarget.style.setProperty("--tilt-y", `${ry}deg`);
  };
  const resetTilt = (event: PointerEvent<HTMLElement>) => {
    event.currentTarget.style.setProperty("--tilt-x", "0deg");
    event.currentTarget.style.setProperty("--tilt-y", "0deg");
  };
  const invalid = (name: Fields) => (fieldErrors[name] ? { "aria-invalid": true as const, "aria-describedby": `err-${name}` } : {});
  const inputClass = (name: Fields) => `pcw-input${fieldErrors[name] ? " has-error" : ""}`;

  return (
    <main className={`pcw${reducedMotion ? " motion-paused" : ""}`}>
      <div className="pcw-grain" aria-hidden="true" />
      <header className="pcw-header">
        <a className="pcw-mtrlzd" href="/" aria-label="MTRLZD home"><img src="/mtrlzd-wordmark.png" alt="MTRLZD" /></a>
        <a className="pcw-brand pcw-brand-text" href="#top" aria-label="Creator Film Awards: back to top">
          <span>CREATOR FILM</span><span>AWARDS</span>
        </a>
        <div className="pcw-header-right">
          <button className="pcw-share-button" type="button" onClick={share} aria-label="Share the Creator Film Awards">
            {copied ? <Check size={17} /> : <Share2 size={17} />}
          </button>
          <a className="pcw-header-cta" href="#enter">Enter now</a>
        </div>
      </header>

      <section className="pcw-hero" id="top" aria-labelledby="cfa-title">
        <div className="pcw-hero-atmosphere" aria-hidden="true" />
        <div className="pcw-hero-content">
          <p className="pcw-eyebrow">AT THE CANNES FILM FESTIVAL · {FILM_AWARDS.dates.toUpperCase()}</p>
          <h1 id="cfa-title"><span>CREATOR</span><span className="chromatic">FILM</span><span>AWARDS</span></h1>
          <p className="pcw-hero-deck">Recognising the best creator content of 2027.<br />Every entry on MTRLZD is made interactive and shoppable.<br />{usd(FILM_AWARDS.prizePerCategoryUsd)} in each of five categories.</p>
          <div className="pcw-hero-actions">
            <a className="pcw-button pcw-button-primary" href="#enter">Enter the awards</a>
          </div>
        </div>

        <div className="pcw-demo-stage">
          <div className="pcw-demo-frame">
            <video ref={videoRef} className="pcw-demo-video" poster="/paris-commerce-demo-poster.webp" playsInline muted loop preload="metadata"
              autoPlay={!reducedMotion} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
              onTimeUpdate={event => setVideoTime(event.currentTarget.currentTime)}
              onLoadedMetadata={event => setVideoDuration(event.currentTarget.duration)}
              aria-label="MTRLZD interactive fashion video demo featuring a model in a black dress">
              <source src="/paris-commerce-demo.webm" type="video/webm" />
              <source src={VIDEO_SRC} type="video/mp4" />
            </video>
            <div className="pcw-demo-shade" />
            <span className="pcw-demo-live"><i /> AN ENTRY, MADE SHOPPABLE</span>
            <div className={`pcw-hotspot${productOpen ? " is-open" : ""}`}>
              <button className="pcw-hotspot-trigger" type="button" onClick={() => setProductOpen((open) => !open)} aria-expanded={productOpen} aria-label="Show Miro Misljen Little Black Dress product details">
                <span className="pcw-hotspot-pulse" />
              </button>
              <span className="pcw-hotspot-card"><b>MIRO MISLJEN</b><strong>Little Black Dress</strong><small>€790</small><a href="https://www.etsy.com/listing/4454443883/one-shoulder-black-dress-one-size-34-to" target="_blank" rel="noopener noreferrer">View the look</a></span>
            </div>
            <div className="pcw-home-product">
              <HomepageProductCarousel />
            </div>
            <div className="pcw-demo-timeline">
              <input type="range" aria-label="Seek video demo" min={0} max={videoDuration || 30} step={.1} value={videoTime}
                onChange={event => { if (videoRef.current) videoRef.current.currentTime = Number(event.target.value); setVideoTime(Number(event.target.value)); }} />
            </div>
            <div className="pcw-video-controls">
              <button type="button" onClick={toggleVideo} aria-label={playing ? "Pause video" : "Play video"}>{playing ? <Pause size={16} /> : <Play size={16} fill="currentColor" />}</button>
              <span>IN-VIDEO SHOPPING</span>
              <button type="button" onClick={toggleMute} aria-label={muted ? "Unmute video" : "Mute video"}>{muted ? <VolumeX size={16} /> : <Volume2 size={16} />}</button>
            </div>
          </div>
          <div className="pcw-demo-rail" aria-label="The awards in numbers">
            <div><span className="pcw-rail-icon"><Play size={17} /></span><b>{FILM_AWARDS.finalists} FINALISTS</b><small>Screened over the {FILM_AWARDS.programDays}-day program at the OpenHouse Mansion in Cannes.</small></div>
            <div><span className="pcw-rail-icon"><ArrowRight size={17} /></span><b>5 CATEGORIES</b><small>Travel, Wellness, Fashion, AI and Culture.</small></div>
            <div><span className="pcw-rail-icon"><Instagram size={17} /></span><b>{FILM_AWARDS.creatives.toLocaleString("en-US")} CREATIVES</b><small>Creators, press, agents, distributors and film-industry guests.</small></div>
          </div>
        </div>
      </section>

      <section className="pcw-interactive" id="awards" aria-labelledby="awards-title">
        <div className="pcw-starfield" aria-hidden="true" />
        <div className="pcw-competition" aria-label="Creator Film Awards prizes and categories">
          <div className="pcw-competition-title">
            <p className="pcw-eyebrow">AT THE CANNES FILM FESTIVAL</p>
            <h2 id="awards-title">CREATOR FILM<br /><span>AWARDS</span></h2>
          </div>
          <div className="pcw-prize pcw-prize--long" onPointerMove={tiltCard} onPointerLeave={resetTilt}>
            <span className="pcw-prize-label">PRIZE PER CATEGORY</span>
            <PrizeAmount value={FILM_AWARDS.prizePerCategoryUsd} paused={reducedMotion} />
          </div>
          <a className="pcw-competition-cta" href="#enter">ENTER NOW</a>
          <div className="pcw-competition-instructions">
            <ol className="pcw-categories" aria-label="Categories">
              {FILM_AWARD_CATEGORIES.map((c, i) => (
                <li key={c}><span>{String(i + 1).padStart(2, "0")}</span>{CATEGORY_LABEL[c]}</li>
              ))}
            </ol>
            <p>Publish your film on MTRLZD and enter it in one category. Every entry is made interactive and shoppable.</p>
            <p>{FILM_AWARDS.finalists} finalists are screened over the {FILM_AWARDS.programDays}-day program in Cannes, and winners in all five categories are announced during the Cannes Film Festival, {FILM_AWARDS.dates}.</p>
            <p className="pcw-fineprint" data-testid="text-awards-fineprint">
              {FILM_AWARDS.independence} Exact program dates, the venue address and participants are still to be announced.
            </p>
          </div>
          <div className="pcw-sponsor"><span>Entries through</span><a href="/" aria-label="MTRLZD home"><img src="/mtrlzd-wordmark.png" alt="MTRLZD" width={130} height={32} loading="lazy" /></a></div>
        </div>
      </section>

      <section className="pcw-claim-section" id="enter" aria-labelledby="enter-title">
        <div className="pcw-claim-heading">
          <h2 id="enter-title">ENTER THE <span>AWARDS</span></h2>
        </div>
        <div className="pcw-claim-layout">
          <form className="pcw-form" onSubmit={submit} noValidate>
            <fieldset className="pcw-field pcw-platform-field">
              <legend className="sr-only">I'm joining as</legend>
              <div className="pcw-platform-options">
                {(["creator", "brand"] as const).map((as) => (
                  <button key={as} className={`pcw-platform-choice${joiningAs === as ? " is-selected" : ""}`} type="button" aria-pressed={joiningAs === as} onClick={() => chooseJoiningAs(as)} data-testid={`cfa-as-${as}`}>
                    {as === "creator" ? "I'm a creator" : "I'm a brand"}
                    {joiningAs === as && <Check size={14} className="pcw-choice-check" />}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="pcw-field">
              <span className="sr-only">Name</span>
              <input required name="fullName" aria-label="Name" maxLength={100} className={inputClass("fullName")} autoComplete="name" placeholder="Name" value={values.fullName} onChange={(e) => updateValue("fullName", e.target.value)} {...invalid("fullName")} />
              {fieldErrors.fullName && <small id="err-fullName" className="pcw-field-error">{fieldErrors.fullName}</small>}
            </label>
            <label className="pcw-field">
              <span className="sr-only">Email</span>
              <input required name="email" aria-label="Email" maxLength={254} className={inputClass("email")} type="email" autoComplete="email" placeholder="Email" value={values.email} onChange={(e) => updateValue("email", e.target.value)} {...invalid("email")} />
              {fieldErrors.email && <small id="err-email" className="pcw-field-error">{fieldErrors.email}</small>}
            </label>

            {joiningAs === "creator" ? (
              <>
                <fieldset className="pcw-field">
                  <legend className="pcw-field-legend">Category</legend>
                  <div className="pcw-category-options" {...(fieldErrors.category ? { "aria-describedby": "err-category" } : {})}>
                    {FILM_AWARD_CATEGORIES.map((c) => (
                      <button key={c} type="button" className={`pcw-platform-choice${values.category === c ? " is-selected" : ""}`} aria-pressed={values.category === c} onClick={() => updateValue("category", c)} data-testid={`cfa-category-${c}`}>
                        {CATEGORY_LABEL[c]}
                      </button>
                    ))}
                  </div>
                  {fieldErrors.category && <small id="err-category" className="pcw-field-error">{fieldErrors.category}</small>}
                </fieldset>
                <fieldset className="pcw-field pcw-platform-field">
                  <legend className="sr-only">Primary platform</legend>
                  <div className="pcw-platform-options">
                    {(["instagram", "tiktok"] as const).map((platform) => (
                      <button key={platform} className={`pcw-platform-choice${values.platform === platform ? " is-selected" : ""}`} type="button" aria-pressed={values.platform === platform} onClick={() => updateValue("platform", platform)}>
                        {platform === "instagram" ? <Instagram size={16} aria-hidden="true" /> : <span className="pcw-tiktok-mark" aria-hidden="true">t</span>}
                        {platform === "instagram" ? "Instagram" : "TikTok"}
                        {values.platform === platform && <Check size={14} className="pcw-choice-check" />}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <label className="pcw-field">
                  <span className="sr-only">Your Instagram or TikTok handle</span>
                  <div className={`pcw-handle-wrap${fieldErrors.handle ? " has-error" : ""}`}><b aria-hidden="true">@</b><input required name="handle" maxLength={30} autoComplete="off" aria-label="Your Instagram or TikTok handle" placeholder="Your Instagram / TikTok handle" value={values.handle.replace(/^@/, "")} onChange={(e) => updateValue("handle", e.target.value)} {...invalid("handle")} /></div>
                  {fieldErrors.handle && <small id="err-handle" className="pcw-field-error">{fieldErrors.handle}</small>}
                </label>
              </>
            ) : (
              <>
                <label className="pcw-field">
                  <span className="sr-only">Brand</span>
                  <input required name="brandName" aria-label="Brand" maxLength={120} className={inputClass("brandName")} autoComplete="organization" placeholder="Brand" value={values.brandName} onChange={(e) => updateValue("brandName", e.target.value)} {...invalid("brandName")} />
                  {fieldErrors.brandName && <small id="err-brandName" className="pcw-field-error">{fieldErrors.brandName}</small>}
                </label>
                <label className="pcw-field">
                  <span className="sr-only">What would you like to know?</span>
                  <textarea name="message" aria-label="What would you like to know?" maxLength={1000} rows={4} className={`${inputClass("message")} pcw-textarea`} placeholder="Activations, sponsoring a category, anything you'd like to know" value={values.message} onChange={(e) => updateValue("message", e.target.value)} {...invalid("message")} />
                  {fieldErrors.message && <small id="err-message" className="pcw-field-error">{fieldErrors.message}</small>}
                </label>
              </>
            )}

            {requestError && <div className="pcw-request-error" role="alert"><X size={16} /><span>{requestError}</span></div>}
            <button className="pcw-button pcw-submit" type="submit" disabled={busy} data-testid="cfa-submit">
              {busy ? <><LoaderCircle className="pcw-spinner" size={17} /> Sending…</> : joiningAs === "creator" ? "Enter the awards" : "Send enquiry"}
            </button>
            <p className="pcw-privacy">By sending, you agree to be contacted about the Creator Film Awards.</p>
          </form>

          <aside className={`pcw-pass-panel${result ? " has-claim" : ""}`} id="entry" aria-live="polite">
            {result ? (
              <>
                <div className="pcw-pass-panel-head"><div>
                  <span className="pcw-result-kicker"><Check size={14} /> {result.joiningAs === "creator" ? (result.updated ? "ENTRY UPDATED" : "ENTRY RECEIVED") : "ENQUIRY RECEIVED"}</span>
                  <h3>{result.joiningAs === "creator" ? "You're entered." : "Thank you."}</h3>
                </div></div>
                <EntryCard result={result} onPointerMove={tiltCard} onPointerLeave={resetTilt} />
                {result.joiningAs === "creator" ? (
                  <>
                    <div className="pcw-pass-actions">
                      <a className="pcw-button pcw-button-primary" href={signupUrl} data-testid="cfa-publish">Publish your film on MTRLZD</a>
                    </div>
                    <p className="pcw-expiry">Your film counts once it is published on MTRLZD. Already have an account? <a href="/login">Sign in</a> and upload it.</p>
                  </>
                ) : (
                  <p className="pcw-expiry">We'll be in touch about brand activations at the Creator Film Awards.</p>
                )}
              </>
            ) : (
              <EntryCard onPointerMove={tiltCard} onPointerLeave={resetTilt} />
            )}
            <div className="pcw-share-area">
              {qrData && <img className="pcw-qr" src={qrData} alt="QR code for the Creator Film Awards page" width="72" height="72" />}
              <div className="pcw-share-tools">
                <button type="button" className="pcw-share-button" onClick={share} aria-label="Share the Creator Film Awards">{copied ? <Check size={16} /> : <Share2 size={16} />}</button>
                <button type="button" className="pcw-share-button" onClick={copyLink} aria-label="Copy the link">{copied ? <Check size={16} /> : <Copy size={16} />}</button>
                {shareMessage && <span className="pcw-share-message" role="status">{shareMessage}</span>}
              </div>
            </div>
          </aside>
        </div>
      </section>

      <footer className="pcw-footer-home">
        <a href="/" aria-label="Return to MTRLZD home"><img src="/mtrlzd-wordmark.png" alt="MTRLZD" width={160} height={40} loading="lazy" /></a>
      </footer>
    </main>
  );
}

/** The ticket beside the form: a preview, then the entry or enquiry as sent. */
function EntryCard({ result, onPointerMove, onPointerLeave }: {
  result?: Result;
  onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  onPointerLeave: (event: PointerEvent<HTMLElement>) => void;
}) {
  const brand = result?.joiningAs === "brand";
  return (
    <article className={`pcw-voucher-card voucher-01${result ? "" : " pcw-voucher-preview"}`} onPointerMove={onPointerMove} onPointerLeave={onPointerLeave}>
      <div className="pcw-voucher-top"><span>CREATOR FILM AWARDS</span><span>CANNES 2027</span></div>
      <div className="pcw-voucher-mid">
        <div>
          <span className="pcw-voucher-label">{brand ? "BRAND ENQUIRY" : "ENTRY"}</span>
          <h4>{result ? (brand ? result.brandName : result.category ? CATEGORY_LABEL[result.category] : "Entry") : "Your category"}</h4>
        </div>
        <span className="pcw-voucher-mark"><span>{result?.category ? String(FILM_AWARD_CATEGORIES.indexOf(result.category) + 1).padStart(2, "0") : "00"}</span></span>
      </div>
      <div className="pcw-voucher-code">
        <span>{brand ? "FROM" : "ENTRANT"}</span>
        <strong>{result ? (brand ? result.name : `@${result.handle}`) : "Your handle"}</strong>
      </div>
      {result && <div className="pcw-voucher-bottom"><span>{FILM_AWARDS.dates.toUpperCase()}</span><span>{usd(FILM_AWARDS.prizePerCategoryUsd)} PER CATEGORY</span></div>}
      <div className="pcw-voucher-notch pcw-notch-left" aria-hidden="true" /><div className="pcw-voucher-notch pcw-notch-right" aria-hidden="true" />
    </article>
  );
}
