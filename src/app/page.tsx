"use client";

import Link from "next/link";
import { Megaphone, PackageSearch, ContactRound, Printer } from "lucide-react";
import { prospecCatalogue, prospecDivisions } from "@/lib/prospec-catalogue";
import ServiceGuide from "@/app/ServiceGuide";
import ServiceMediaPicker from "@/app/ServiceMediaPicker";
import AnnouncementImagePicker from "@/app/AnnouncementImagePicker";
import StorefrontMedia, { type StorefrontMediaItem } from "@/app/StorefrontMedia";
import { useOfflineMediaSource } from "@/app/useOfflineMediaSource";
import AccountWorkspace, { SpecialCountdown, type AccountMessage, type WorkspaceOrder } from "@/app/AccountWorkspace";
import RacingWarmup from "@/app/games/racing-warmup";
import ReceiptDocument from "@/app/ReceiptDocument";
import AdminMoneyInsights from "@/app/AdminMoneyInsights";
import VercelAnalyticsReport from "@/app/VercelAnalyticsReport";
import { useEffect, useMemo, useRef, useState } from "react";
import { collection, doc, getDoc, onSnapshot, orderBy, query, setDoc, where } from "firebase/firestore";
import { getProspecDb, ensureCustomerAuth } from "@/lib/firebase/client";

type Service = { id: string; name: string; industry?: string; price: number; description: string; media: string; mediaType: "image" | "video"; active: boolean; custom?: boolean };
type Special = { id: string; serviceId: string; division: string; regularPrice: number; specialPrice: number; startAt?: string; endAt?: string; status: "Draft" | "Scheduled" | "Published" | "Paused" | "Archived"; createdAt: string; updatedAt: string };
type PaymentRecord = { id: string; amount: number; recordedAt: string; receiptNo: string };
type PreviewOrder = { id: string; syncState?: "pending" | "synced" | "failed"; customerId?: string; serviceId: string; serviceName: string; serviceItems?: { id: string; name: string; price: number; regularPrice?: number; specialPrice?: number; specialId?: string; specialSavings?: number; specialPercent?: number; custom?: boolean; industry?: string }[]; quoteRequired?: boolean; price: number; requestedPrice?: number; paymentRecords?: PaymentRecord[]; dueDate: string; customerName: string; email: string; whatsapp?: string; notificationOptIn?: boolean; brief: string; status: string; createdAt: string; statusUpdatedAt?: string; messages?: AccountMessage[]; paymentStatus?: "Unpaid" | "Partially paid" | "Paid" | "Partially paid (preview)" | "Paid (preview)"; originalPrice?: number; quotedPrice?: number; discountAmount?: number; discountCode?: string; paidAmount?: number; paidAt?: string; receiptNo?: string; isTest?: boolean; completedAt?: string };
type PreviewEvent = { id: string; kind: "visit" | "service" | "account" | "request" | "completed" | "payment" | "reward" | "owner-action" | "shift-start" | "shift-end" | "session-expired"; label: string; at: string; test?: boolean };
type DiscountClaim = { id: string; email: string; code: string; amount: number; lapTime: number; createdAt: string; status: "Available" | "Redeemed" };
type JourneyEvent = { id: string; event: string; screen: string; at: string; sessionId: string; serviceId?: string; serviceName?: string; orderId?: string; source: "page" | "guide" };
type StorefrontBrand = { heading: string; tagline: string; divisions: string; descriptor: string };
const defaultStorefrontBrand: StorefrontBrand = { heading: "PROSPEC GROUP / PITBULLS OF BRANDING", tagline: "We keep our noses in other people's business.", divisions: "PROSPEC AG · SUPPLIES · NFC · AG PRINTING", descriptor: "MARKETING · SOURCING · DIGITAL IDENTITY · PRINT" };
type PreviewData = { storefrontBrand?: StorefrontBrand; storefrontMedia?: StorefrontMediaItem[]; services: Service[]; specials?: Special[]; orders: PreviewOrder[]; journeyEvents?: JourneyEvent[]; availability?: "available" | "limited" | "unavailable"; announcement: string; announcementActive?: boolean; announcementImage?: string; views: number; events?: PreviewEvent[]; discountAmount?: number; rewardTitle?: string; rewardDescription?: string; rewardImage?: string; rewardActive?: boolean; discountClaims?: DiscountClaim[]; receiptProfile?: { legalName: string; registration: string; address: string; phone: string; footer: string } };
type SharedExample = { id: string; businessName: string; currency: string; brandColors: string[]; data: Partial<PreviewData> };
const STORAGE_KEY = "prospec:service-preview:v1";
const SETUP_DRAFT_KEY = "prospec:business-setup-draft:v1";
const CUSTOMER_SELECTION_KEY = "prospec:customer-selected-services:v1";

const emptyData: PreviewData = { storefrontBrand: defaultStorefrontBrand, storefrontMedia: [], services: [], specials: [], orders: [], availability: "available", announcement: "", announcementActive: false, announcementImage: "", views: 0, events: [], discountAmount: 0, rewardTitle: "", rewardDescription: "", rewardImage: "", rewardActive: false, discountClaims: [], receiptProfile: { legalName: "Prospec Group", registration: "", address: "", phone: "", footer: "Thank you for your business." } };
const CURRENCY_KEY = "prospec:business-currency:v1";
let sharedExampleCache: { token: string; value: SharedExample | null } | null = null;
function readSharedExampleFromUrl(): SharedExample | null {
  if (typeof window === "undefined") return null;
  const token = new URLSearchParams(window.location.search).get("example");
  if (!token) return null;
  if (sharedExampleCache?.token === token) return sharedExampleCache.value;
  try {
    const base64 = token.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(token.length / 4) * 4, "=");
    const binary = window.atob(base64);
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<SharedExample>;
    if (typeof parsed.id !== "string" || !/^[a-z0-9-]{6,80}$/i.test(parsed.id) || typeof parsed.businessName !== "string" || !parsed.businessName.trim()) throw new Error("Invalid shared example");
    if (!Array.isArray(parsed.brandColors) || !parsed.brandColors.length || parsed.brandColors.length > 3 || !parsed.brandColors.every(color => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color))) throw new Error("Invalid shared palette");
    if (!supportedCurrencies.includes(parsed.currency as typeof supportedCurrencies[number])) throw new Error("Invalid shared currency");
    const incoming: Partial<PreviewData> = parsed.data && typeof parsed.data === "object" ? parsed.data : {};
    const services = Array.isArray(incoming.services) ? incoming.services.filter(service => service && typeof service.name === "string" && typeof service.price === "number" && Number.isFinite(service.price) && service.price >= 0).slice(0, 100).map((service, index) => ({
      id: typeof service.id === "string" ? service.id.slice(0, 100) : "shared-service-" + index,
      name: service.name.slice(0, 80),
      industry: typeof service.industry === "string" ? service.industry.slice(0, 80) : "",
      price: service.price,
      description: typeof service.description === "string" ? service.description.slice(0, 1200) : "",
      media: typeof service.media === "string" && /^https?:\/\//i.test(service.media) ? service.media : "",
      mediaType: service.mediaType === "video" ? "video" as const : "image" as const,
      active: service.active !== false,
      custom: service.custom === true,
    })) : [];
    const value: SharedExample = {
      id: parsed.id, businessName: parsed.businessName.slice(0, 48), currency: parsed.currency as string, brandColors: parsed.brandColors,
      data: {
        services,
        availability: incoming.availability === "limited" || incoming.availability === "unavailable" ? incoming.availability : "available",
        announcement: typeof incoming.announcement === "string" ? incoming.announcement.slice(0, 2000) : "",
        announcementActive: typeof incoming.announcementActive === "boolean" ? incoming.announcementActive : Boolean((typeof incoming.announcement === "string" && incoming.announcement.trim()) || (typeof incoming.announcementImage === "string" && incoming.announcementImage.trim())),
        announcementImage: typeof incoming.announcementImage === "string" ? incoming.announcementImage : "",
        discountAmount: Number.isFinite(incoming.discountAmount) ? incoming.discountAmount : 5,
        rewardTitle: typeof incoming.rewardTitle === "string" ? incoming.rewardTitle.slice(0, 120) : emptyData.rewardTitle,
        rewardDescription: typeof incoming.rewardDescription === "string" ? incoming.rewardDescription.slice(0, 500) : emptyData.rewardDescription,
        rewardImage: typeof incoming.rewardImage === "string" ? incoming.rewardImage : "",
        rewardActive: incoming.rewardActive !== false,
      },
    };
    sharedExampleCache = { token, value };
    return value;
  } catch {
    sharedExampleCache = { token, value: null };
    return null;
  }
}
function getSharedWorkspaceMode(): "example" | "own" {
  if (typeof window === "undefined") return "example";
  return new URLSearchParams(window.location.search).get("workspace") === "own" ? "own" : "example";
}
function getStorageKey(key: string): string {
  const shared = readSharedExampleFromUrl();
  if (shared) return `${key}:visitor:${shared.id}:${getSharedWorkspaceMode()}`;
  const restore = new URLSearchParams(window.location.search).get("restore") || "";
  if (restore === ":explore" || /^:visitor:[a-z0-9-]{6,80}:(example|own)$/i.test(restore)) return `${key}${restore}`;
  return key;
}
function stableSerialize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(item => stableSerialize(item)).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, item]) => JSON.stringify(key) + ":" + stableSerialize(item)).join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

function encodeSharedExample(value: SharedExample): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return window.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
const supportedCurrencies = ["BWP", "USD", "GBP", "EUR", "ZAR", "INR"] as const;
const currencyOptions = [
  { code: "BWP", name: "Botswana pula", symbol: "P", flag: "🇧🇼" },
  { code: "ZAR", name: "South African rand", symbol: "R", flag: "🇿🇦" },
  { code: "USD", name: "US dollar", symbol: "$", flag: "🇺🇸" },
  { code: "GBP", name: "British pound", symbol: "£", flag: "🇬🇧" },
  { code: "EUR", name: "Euro", symbol: "€", flag: "🇪🇺" },
  { code: "INR", name: "Indian rupee", symbol: "₹", flag: "🇮🇳" },
] as const;
type SavedBusinessWorkspace = { suffix: string; name: string; serviceCount: number; customerCount: number };
function findSavedBusinessWorkspaces(): SavedBusinessWorkspace[] {
  if (typeof window === "undefined") return [];
  try {
    // Only the owner's original and legacy exploration namespaces are resumable
    // business workspaces. :visitor: namespaces are independent copies created
    // from generated share links; they must never be presented as the owner's draft.
    const suffixes = new Set<string>([":explore", ""]);
    const found: SavedBusinessWorkspace[] = [];
    for (const suffix of suffixes) {
      const raw = window.localStorage.getItem(STORAGE_KEY + suffix);
      const name = (window.localStorage.getItem("prospec:business-name:v1" + suffix) || "").trim();
      const identityComplete = window.localStorage.getItem("prospec:identity-complete:v1" + suffix) === "true";
      let parsed: Partial<PreviewData> | null = null;
      try { parsed = raw ? JSON.parse(raw) as Partial<PreviewData> : null; } catch { continue; }
      const services = Array.isArray(parsed?.services) ? parsed.services : [];
      const orders = Array.isArray(parsed?.orders) ? parsed.orders : [];
      if (!raw || (!identityComplete && (!name || services.length === 0))) continue;
      found.push({ suffix, name: name || "Saved business", serviceCount: services.length, customerCount: orders.length });
    }
    return found;
  } catch { return []; }
}
const getBusinessCurrency = () => {
  if (typeof window === "undefined") return "BWP";
  try { const value = window.localStorage.getItem(getStorageKey(CURRENCY_KEY)); return supportedCurrencies.includes(value as typeof supportedCurrencies[number]) ? value! : "BWP"; }
  catch { return "BWP"; }
};
const money = (amount: number) => new Intl.NumberFormat("en", { style: "currency", currency: getBusinessCurrency(), maximumFractionDigits: 2 }).format(amount);
const catalogueMoney = (amount: number) => `P${new Intl.NumberFormat("en-BW", { maximumFractionDigits: 2 }).format(amount)}`;
const formatLocalBytes = (bytes: number | null) => bytes === null ? "Unavailable" : bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
const serviceEmoji = (name: string) => {
  const label = name.toLowerCase();
  if (/website|web|site|digital|design/.test(label)) return "🌐";
  if (/app|mobile|software/.test(label)) return "📱";
  if (/support|maintenance|care|help/.test(label)) return "🛠️";
  if (/game|phaser|race/.test(label)) return "🎮";
  if (/product|shop|store|retail/.test(label)) return "🛍️";
  if (/consult|strategy|business|service/.test(label)) return "💼";
  return "✨";
};
function prospecPlaceholderFor(service: Service): string {
  const name=service.name.toLowerCase();
  if(service.industry==="Prospec AG") return "https://images.unsplash.com/photo-1552664730-d307ca884978?auto=format&fit=crop&w=900&q=80";
  if(service.industry==="Prospec Supplies") return "https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?auto=format&fit=crop&w=900&q=80";
  if(service.industry==="Prospec NFC") return "https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?auto=format&fit=crop&w=900&q=80";
  if(/shirt|hat|apparel|embroidery|football kit/.test(name)) return "https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?auto=format&fit=crop&w=900&q=80";
  if(/flyer|vinyl|label|print|banner|gazebo|signage/.test(name)) return "https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=900&q=80";
  return "https://images.unsplash.com/photo-1497366754035-f200968a6e72?auto=format&fit=crop&w=900&q=80";
}
const accentInk = (hex: string) => {
  const values = hex.match(/[0-9a-f]{2}/gi)?.map(value => parseInt(value, 16) / 255) || [0.3, 0.3, 0.3];
  const luminance = values.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  return luminance > 0.179 ? "#111827" : "#ffffff";
};
const accentText = (hex: string) => {
  const values = hex.match(/[0-9a-f]{2}/gi)?.map(value => parseInt(value, 16)) || [79, 140, 255];
  const luminance = (rgb: number[]) => rgb.map(value => value / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  let rgb = values;
  while (luminance(rgb) > 0.179) rgb = rgb.map(value => Math.max(0, Math.round(value * 0.88)));
  return "#" + rgb.map(value => value.toString(16).padStart(2, "0")).join("");
};
function StoreAnnouncementSlot({ active, message, image, preview = false }: { active: boolean; message: string; image?: string; preview?: boolean }) {
  const imageSource = useOfflineMediaSource(image || "");
  return <>
    <h2 className="sd-store-availability-heading">Available offerings</h2>
    {active && <aside className={"sd-store-announcement" + (preview ? " is-preview" : "")} aria-label="Business announcement">
      <span className="sd-store-announcement-mark" aria-hidden="true">📣</span>
      <div className="sd-store-announcement-copy">
        <span className="sd-store-announcement-label">BUSINESS UPDATE</span>
        {message.trim() && <p>{message.trim()}</p>}
      </div>
      {image && <img className="sd-announcement-thumb" src={imageSource} alt={message.trim() || "Business announcement"} loading="lazy" onError={event => { event.currentTarget.hidden = true; }} />}
    </aside>}
  </>;
}

function StoreMediaImage({ src, alt }: { src: string; alt: string }) {
  const mediaSource = useOfflineMediaSource(src);
  return <img src={mediaSource} alt={alt} loading="lazy" onError={event => { event.currentTarget.hidden = true; event.currentTarget.parentElement?.querySelector(".sd-media-placeholder")?.removeAttribute("hidden"); }} />;
}

function StoreVideoPreview({ src }: { src: string }) {
  const mediaSource = useOfflineMediaSource(src);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [muted, setMuted] = useState(true);
  const toggleAudio = () => {
    const video = videoRef.current;
    if (!video) return;
    const nextMuted = !video.muted;
    video.muted = nextMuted;
    if (!nextMuted) {
      const playback = video.play();
      if (playback && typeof playback.catch === "function") {
        void playback.catch(() => {
          video.muted = true;
          setMuted(true);
        });
      }
    }
    setMuted(nextMuted);
  };
  return <div className="sd-video-preview" role="button" tabIndex={0} aria-label={muted ? "Tap anywhere on video to play with sound" : "Tap anywhere on video to mute"} aria-pressed={!muted}
    onClick={toggleAudio}
    onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggleAudio(); } }}>
    <video ref={videoRef} src={mediaSource} autoPlay loop muted={muted} playsInline preload="auto" onVolumeChange={event => setMuted(event.currentTarget.muted)} />
    <span className="sd-video-sound-indicator" aria-hidden="true">{muted ? "◖ Tap anywhere for sound" : "◖ Sound on · tap anywhere to mute"}</span>
  </div>;
}

const localDate = () => { const now = new Date(); return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-"); };
const brandColorOptions = [
  { color: "#00B9C7", label: "Prospec Teal" }, { color: "#20272D", label: "Charcoal" },
  { color: "#FFFFFF", label: "White" }, { color: "#1B8D96", label: "Deep Teal" },
];

export default function Home() {
  const [data, setData] = useState<PreviewData>({ ...emptyData, services: prospecCatalogue });
  const [sharedExample, setSharedExample] = useState<SharedExample | null>(null);
  const [isSharedExampleWorkspace, setIsSharedExampleWorkspace] = useState(false);
  const [shareLink, setShareLink] = useState("");
  const [ready, setReady] = useState(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<"connecting" | "synced" | "offline" | "error">("connecting");
  const [ownerCloudReady, setOwnerCloudReady] = useState(false);
  const syncedOwnerOrdersRef = useRef<Record<string, string>>({});
  const storefrontSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const ownerSaveErrorShownRef = useRef(false);
  const [ownerCloudError, setOwnerCloudError] = useState(false);
  const [storeSaveFeedback, setStoreSaveFeedback] = useState<{ tone: "saving" | "saved" | "local" | "error"; message: string } | null>(null);
  const serviceEditorPendingResetRef = useRef(false);
  const [online, setOnline] = useState(true);
  const [offlineShellReady, setOfflineShellReady] = useState(false);
  const [view, setView] = useState<"shop" | "account" | "login" | "admin" | "growth">("shop");
  const viewRef = useRef<"shop" | "account" | "login" | "admin" | "growth">("shop");
  useEffect(() => { viewRef.current = view; }, [view]);
  const [launchingBriefcase, setLaunchingBriefcase] = useState(false);
  const [previewJourney, setPreviewJourney] = useState<string[]>(["Storefront preview"]);

  function recordPreviewJourney(action: string) {
    setPreviewJourney(current => current.includes(action) ? current : [...current, action]);
  }
  function recordActivity(kind: "service" | "account", label: string) {
    const event: PreviewEvent = { id: "EV-" + Date.now().toString(36), kind, label, at: new Date().toISOString() };
    setData(current => ({ ...current, events: [event, ...(current.events || [])].slice(0, 250) }));
  }

  function recordJourneyEvent(event: string, details: { screen?: string; serviceId?: string; serviceName?: string; orderId?: string; source?: "page" | "guide" } = {}) {
    let sessionId = "session-unavailable";
    try {
      sessionId = window.sessionStorage.getItem("prospec:journey-session:v1") || ("S-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8));
      window.sessionStorage.setItem("prospec:journey-session:v1", sessionId);
    } catch { /* session identity is optional */ }
    const entry: JourneyEvent = { id: "J-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7), event, screen: details.screen || (view === "admin" ? "briefcase-" + adminTab : view === "account" ? "customer-account" : "store"), at: new Date().toISOString(), sessionId, ...(details.serviceId ? { serviceId: details.serviceId } : {}), ...(details.serviceName ? { serviceName: details.serviceName } : {}), ...(details.orderId ? { orderId: details.orderId } : {}), source: details.source || "page" };
    if (event === "request_submitted") {
      try {
        const key = "prospec:guide-events:v1";
        const events = JSON.parse(window.sessionStorage.getItem(key) || "[]") as { event: string; screen: string; at: string }[];
        window.sessionStorage.setItem(key, JSON.stringify([...events, { event: "request_submitted", screen: entry.screen, at: entry.at }].slice(-60)));
      } catch { /* guide nudge suppression is optional */ }
    }
    try {
      const saved = window.localStorage.getItem(getStorageKey(STORAGE_KEY));
      const parsed = saved ? JSON.parse(saved) as PreviewData : data;
      const current = saved ? { ...emptyData, ...parsed } : data;
      const next = { ...current, journeyEvents: [entry, ...(current.journeyEvents || [])].slice(0, 300) };
      window.localStorage.setItem(getStorageKey(STORAGE_KEY), JSON.stringify(next));
      setData(next);
    } catch { setNotice("Journey activity could not be saved on this device. Your main task can continue."); }
  }

  useEffect(() => {
    if (!ready) return;
    try {
      if (window.sessionStorage.getItem("prospec:journey-store-viewed:v1") !== "yes") {
        recordJourneyEvent("store_viewed", { screen: "store" });
        window.sessionStorage.setItem("prospec:journey-store-viewed:v1", "yes");
      }
    } catch { recordJourneyEvent("store_viewed", { screen: "store" }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);


  const [adminTab, setAdminTab] = useState<"today" | "work" | "money" | "store" | "notes" | "insights">("today");
  const [selectedDivision, setSelectedDivision] = useState<string>("All");
  const [storeSection, setStoreSection] = useState<"identity" | "offerings" | "specials" | "announcement">("offerings");
  const [promoAssignEmail, setPromoAssignEmail] = useState("");
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [growthUnlocked, setGrowthUnlocked] = useState(false);
  const [adminPassphrase, setAdminPassphrase] = useState("");
  const [shiftStartedAt, setShiftStartedAt] = useState<number | null>(null);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<number | null>(null);
  const [sessionDurationHours, setSessionDurationHours] = useState(12);
  const [sessionNow, setSessionNow] = useState(() => Date.now());
  const [adminLocked, setAdminLocked] = useState(false);
  const lastAdminActivity = useRef(Date.now());
  const endOwnerShiftRef = useRef<(expired?: boolean, signOut?: boolean) => void>(() => {});
  useEffect(() => {
    try {
      const savedDuration = Number(window.localStorage.getItem(getStorageKey("prospec:owner-session-duration:v1")));
      if (Number.isInteger(savedDuration) && savedDuration >= 1 && savedDuration <= 24) setSessionDurationHours(savedDuration);
      window.localStorage.removeItem(getStorageKey("prospec:owner-session:v1"));
      const incoming = readSharedExampleFromUrl();
      if (incoming) {
        setSharedExample(incoming);
        const exampleWorkspace = getSharedWorkspaceMode() === "example";
        setIsSharedExampleWorkspace(exampleWorkspace);
        if (exampleWorkspace) {
          const key = getStorageKey(STORAGE_KEY);
          if (!window.localStorage.getItem(key)) {
            const independentData: PreviewData = { ...emptyData, ...incoming.data, orders: [], events: [], views: 0, discountClaims: [], receiptProfile: { ...emptyData.receiptProfile! } };
            window.localStorage.setItem(key, JSON.stringify(independentData));
            window.localStorage.setItem(getStorageKey("prospec:business-name:v1"), incoming.businessName);
            window.localStorage.setItem(getStorageKey("prospec:business-palette:v1"), JSON.stringify(incoming.brandColors));
            window.localStorage.setItem(getStorageKey("prospec:store-theme:v1"), incoming.brandColors[0]);
            window.localStorage.setItem(getStorageKey(CURRENCY_KEY), incoming.currency);
            window.localStorage.setItem(getStorageKey("prospec:identity-complete:v1"), "true");
          }
        }
      }
    } catch { /* a browser-local preview session can safely start fresh */ }
  }, []);
  useEffect(() => {
    if (!shiftStartedAt || !sessionExpiresAt || view !== "admin") return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setSessionNow(now);
      if (now >= sessionExpiresAt) endOwnerShiftRef.current(true, true);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [shiftStartedAt, sessionExpiresAt, view]);
  useEffect(() => {
    if (!adminUnlocked || view !== "admin") return;
    lastAdminActivity.current = Date.now();
    const markActivity = () => { lastAdminActivity.current = Date.now(); };
    const events = ["pointerdown", "keydown", "touchstart", "wheel"];
    events.forEach(name => window.addEventListener(name, markActivity, { passive: true }));
    const timer = window.setInterval(() => {
      if (Date.now() - lastAdminActivity.current >= 30 * 60 * 1000) endOwnerShiftRef.current(true, true);
    }, 15000);
    return () => {
      events.forEach(name => window.removeEventListener(name, markActivity));
      window.clearInterval(timer);
    };
  }, [adminUnlocked, view]);

  useEffect(() => {
    if ((!adminUnlocked && !growthUnlocked) || (view !== "admin" && view !== "growth")) { setOwnerCloudReady(false); setOwnerCloudError(false); return; }
    let active = true;
    fetch("/api/admin/workspace", { credentials: "same-origin", cache: "no-store" })
      .then(async response => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Owner workspace is not connected.");
        if (!active) return;
        const storefront = payload.storefront || {};
        const orders = Array.isArray(payload.enquiries) ? payload.enquiries as PreviewOrder[] : [];
        syncedOwnerOrdersRef.current = Object.fromEntries(orders.map(order => [order.id, JSON.stringify(order)]));
        setData(current => ({
          ...current,
          storefrontBrand: storefront.storefrontBrand && typeof storefront.storefrontBrand === "object" ? { ...defaultStorefrontBrand, ...storefront.storefrontBrand } : current.storefrontBrand || defaultStorefrontBrand,
          storefrontMedia: Array.isArray(storefront.storefrontMedia) ? storefront.storefrontMedia as StorefrontMediaItem[] : current.storefrontMedia || [],
          services: Array.isArray(storefront.services) ? storefront.services as Service[] : current.services,
          specials: Array.isArray(storefront.specials) ? storefront.specials as Special[] : current.specials || [],
          availability: storefront.availability === "limited" || storefront.availability === "unavailable" ? storefront.availability : "available",
          announcement: typeof storefront.announcement === "string" ? storefront.announcement : "",
          announcementActive: storefront.announcementActive === true,
          announcementImage: typeof storefront.announcementImage === "string" ? storefront.announcementImage : "",
          rewardActive: storefront.rewardActive === true,
          rewardTitle: typeof storefront.rewardTitle === "string" ? storefront.rewardTitle : "",
          rewardDescription: typeof storefront.rewardDescription === "string" ? storefront.rewardDescription : "",
          rewardImage: typeof storefront.rewardImage === "string" ? storefront.rewardImage : "",
          discountAmount: typeof storefront.discountAmount === "number" && Number.isFinite(storefront.discountAmount) ? storefront.discountAmount : storefront.rewardActive === true ? 5 : 0,
          receiptProfile: storefront.receiptProfile && typeof storefront.receiptProfile === "object" ? {
            legalName: typeof storefront.receiptProfile.legalName === "string" ? storefront.receiptProfile.legalName : "Prospec Group",
            registration: typeof storefront.receiptProfile.registration === "string" ? storefront.receiptProfile.registration : "",
            address: typeof storefront.receiptProfile.address === "string" ? storefront.receiptProfile.address : "",
            phone: current.receiptProfile?.phone || "",
            footer: typeof storefront.receiptProfile.footer === "string" ? storefront.receiptProfile.footer : "Thank you for your business.",
          } : current.receiptProfile,
          orders,
        }));
        setOwnerCloudReady(true);
        setOwnerCloudError(false);
      })
      .catch(error => { if (active) { setOwnerCloudReady(false); setOwnerCloudError(true); setNotice("The shared Prospec workspace could not be reached. Your live customer records have not been loaded."); } });
    return () => { active = false; };
  }, [adminUnlocked, growthUnlocked, view]);

  useEffect(() => {
    if (!ownerCloudReady || (!adminUnlocked && !growthUnlocked) || (view !== "admin" && view !== "growth")) return;
    const storefront = {
      storefrontBrand: data.storefrontBrand || defaultStorefrontBrand,
      storefrontMedia: data.storefrontMedia || [],
      services: data.services,
      ...(adminUnlocked ? { specials: data.specials || [] } : {}),
      availability: data.availability || "available",
      announcement: data.announcement,
      announcementActive: data.announcementActive === true,
      announcementImage: data.announcementImage || "",
      rewardActive: data.rewardActive === true,
      rewardTitle: data.rewardTitle || "",
      rewardDescription: data.rewardDescription || "",
      rewardImage: data.rewardImage || "",
      discountAmount: Number.isFinite(data.discountAmount) ? data.discountAmount : 0,
      receiptProfile: {
        legalName: data.receiptProfile?.legalName || "Prospec Group",
        registration: data.receiptProfile?.registration || "",
        address: data.receiptProfile?.address || "",
        footer: data.receiptProfile?.footer || "Thank you for your business.",
      },
    };
    let cancelled = false;
    setStoreSaveFeedback({ tone: "saving", message: "Saving changes to the shared Store…" });
    const timer = window.setTimeout(() => {
      const save = async () => {
        if (cancelled) return;
        const response = await fetch("/api/admin/workspace", {
          method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "storefront", storefront, ...(growthUnlocked ? { division: selectedDivision } : {}) }),
        });
        const result = await response.json().catch(() => ({})) as { error?: string; storefront?: Partial<PreviewData> };
        if (!response.ok) throw new Error(result.error || "The shared Store rejected this update.");
        const savedStorefront = result.storefront;
        const persistedStorefront = savedStorefront ? {
          services: savedStorefront.services,
          ...(adminUnlocked ? { specials: savedStorefront.specials || [] } : {}),
          availability: savedStorefront.availability,
          announcement: savedStorefront.announcement,
          announcementActive: savedStorefront.announcementActive,
          announcementImage: savedStorefront.announcementImage,
          storefrontBrand: savedStorefront.storefrontBrand || defaultStorefrontBrand,
          storefrontMedia: savedStorefront.storefrontMedia || [],
          rewardActive: savedStorefront.rewardActive,
          rewardTitle: savedStorefront.rewardTitle,
          rewardDescription: savedStorefront.rewardDescription,
          rewardImage: savedStorefront.rewardImage,
          discountAmount: savedStorefront.discountAmount,
          receiptProfile: savedStorefront.receiptProfile,
        } : null;
        if (!persistedStorefront || stableSerialize(persistedStorefront) !== stableSerialize(storefront)) {
          throw new Error("Firestore readback did not match the published Store settings, catalogue and media URLs.");
        }
        if (!cancelled) {
          ownerSaveErrorShownRef.current = false;
          setOwnerCloudError(false);
          setStoreSaveFeedback({ tone: "saved", message: "Saved and confirmed in the shared Store." });
          if (serviceEditorPendingResetRef.current) resetServiceForm();
        }
      };
      storefrontSaveQueueRef.current = storefrontSaveQueueRef.current
        .catch(() => {})
        .then(save)
        .catch(error => {
          if (cancelled) return;
          setOwnerCloudError(true);
          setCloudSyncStatus("error");
          setStoreSaveFeedback({ tone: "error", message: error instanceof Error ? error.message : "The shared Store save could not be confirmed. Your changes remain in this editor." });
          if (!ownerSaveErrorShownRef.current) {
            ownerSaveErrorShownRef.current = true;
            setNotice(error instanceof Error ? error.message : "The Store update could not be confirmed. Keep the Briefcase open and retry.");
          }
        });
    }, 350);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [ownerCloudReady, adminUnlocked, growthUnlocked, view, selectedDivision, data.storefrontBrand, data.storefrontMedia, data.services, data.availability, data.announcement, data.announcementActive, data.announcementImage, data.rewardActive, data.rewardTitle, data.rewardDescription, data.rewardImage, data.discountAmount, data.receiptProfile, data.specials, adminUnlocked]);

  // Owner authentication is an HttpOnly server session, not a Firebase client
  // owner identity. Refresh through the protected API so customer requests from
  // other devices appear in an already-open Briefcase without widening Firestore reads.
  useEffect(() => {
    if (!ownerCloudReady || !adminUnlocked || view !== "admin") return;
    let active = true;
    let refreshing = false;
    const refreshEnquiries = async () => {
      if (refreshing || !navigator.onLine) return;
      refreshing = true;
      try {
        const response = await fetch("/api/admin/workspace", { credentials: "same-origin", cache: "no-store" });
        if (!response.ok) throw new Error("Workspace refresh failed.");
        const payload = await response.json() as { enquiries?: PreviewOrder[] };
        if (!active || !Array.isArray(payload.enquiries)) return;
        setData(current => {
          const incoming = payload.enquiries || [];
          const incomingIds = new Set(incoming.map(order => order.id));
          const merged = incoming.map(remote => {
            const local = current.orders.find(order => order.id === remote.id);
            const lastSynced = syncedOwnerOrdersRef.current[remote.id];
            if (local && lastSynced && JSON.stringify(local) !== lastSynced) return local;
            syncedOwnerOrdersRef.current[remote.id] = JSON.stringify(remote);
            return remote;
          });
          current.orders.forEach(local => {
            if (!incomingIds.has(local.id) && !syncedOwnerOrdersRef.current[local.id]) merged.push(local);
          });
          return { ...current, orders: merged };
        });
        setOwnerCloudError(false);
      } catch {
        if (active) setOwnerCloudError(true);
      } finally {
        refreshing = false;
      }
    };
    const interval = window.setInterval(() => { void refreshEnquiries(); }, 30000);
    window.addEventListener("focus", refreshEnquiries);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshEnquiries);
    };
  }, [ownerCloudReady, adminUnlocked, view]);

  useEffect(() => {
    if (!ownerCloudReady || !adminUnlocked || view !== "admin") return;
    const changedOrders = data.orders.filter(order => syncedOwnerOrdersRef.current[order.id] !== JSON.stringify(order));
    if (!changedOrders.length) return;
    void Promise.all(changedOrders.map(async order => {
      const { id, ...patch } = order;
      const response = await fetch("/api/admin/workspace", {
        method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "enquiry", id, patch }),
      });
      if (!response.ok) throw new Error("A request update could not sync to the Prospec database.");
      return [id, JSON.stringify(order)] as const;
    })).then(saved => {
      saved.forEach(([id, signature]) => { syncedOwnerOrdersRef.current[id] = signature; });
    }).catch(() => {
      setOwnerCloudError(true);
      setCloudSyncStatus("error");
      if (!ownerSaveErrorShownRef.current) {
        ownerSaveErrorShownRef.current = true;
        setNotice("A request update could not sync to the Prospec database. Keep the Briefcase open and retry.");
      }
    });
  }, [ownerCloudReady, adminUnlocked, view, data.orders]);

  const [selected, setSelected] = useState<string | null>(null);
  const [orderFormOpen, setOrderFormOpen] = useState(false);
  const [requestStep, setRequestStep] = useState(1);
  const previousJourneyScreen = useRef("");
  useEffect(() => {
    if (!ready || view === "login") return;
    const screen = view === "admin" ? "briefcase-" + adminTab : view === "account" ? (orderFormOpen ? "request-form" : "customer-account") : "store";
    if (previousJourneyScreen.current === screen) return;
    previousJourneyScreen.current = screen;
    recordJourneyEvent("screen_viewed", { screen });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, view, adminTab, orderFormOpen]);
  const [customerUid, setCustomerUid] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [email, setEmail] = useState("");
  const [customerProfileReady, setCustomerProfileReady] = useState(false);
  const [whatsapp, setWhatsapp] = useState("");
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(getStorageKey("prospec:customer-profile:v1"));
      if (saved) {
        const profile = JSON.parse(saved) as { name?: unknown; email?: unknown; whatsapp?: unknown };
        if (typeof profile.name === "string") setCustomerName(profile.name.slice(0, 100));
        if (typeof profile.email === "string") setEmail(profile.email.slice(0, 254));
        if (typeof profile.whatsapp === "string") setWhatsapp(profile.whatsapp.slice(0, 40));
      }
    } catch { /* customer can still enter their details manually */ }
    setCustomerProfileReady(true);
  }, []);
  useEffect(() => {
    if (!customerProfileReady) return;
    try {
      if (customerName.trim() || email.trim() || whatsapp.trim()) window.localStorage.setItem(getStorageKey("prospec:customer-profile:v1"), JSON.stringify({ name: customerName.trim(), email: email.trim(), whatsapp: whatsapp.trim() }));
      else window.localStorage.removeItem(getStorageKey("prospec:customer-profile:v1"));
    } catch { setNotice("Your customer details could not be remembered on this device."); }
  }, [customerName, email, whatsapp, customerProfileReady]);
  const [notificationOptIn, setNotificationOptIn] = useState(false);
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [selectionReady, setSelectionReady] = useState(false);
  useEffect(() => {
    try { const saved = window.localStorage.getItem(getStorageKey(CUSTOMER_SELECTION_KEY)); if (saved) { const ids = JSON.parse(saved); if (Array.isArray(ids)) setSelectedServiceIds(ids.filter((id): id is string => typeof id === "string")); } } catch { /* start with an empty selection history */ }
    setSelectionReady(true);
  }, []);
  useEffect(() => {
    if (!selectionReady) return;
    try { window.localStorage.setItem(getStorageKey(CUSTOMER_SELECTION_KEY), JSON.stringify(selectedServiceIds)); } catch { setNotice("Your selected items could not be saved on this device."); }
  }, [selectedServiceIds, selectionReady]);
  const [customSelections, setCustomSelections] = useState<Service[]>([]);
  const [catalogueQuery, setCatalogueQuery] = useState("");
  const [catalogueDivision, setCatalogueDivision] = useState("All");
  const [storeSearch, setStoreSearch] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [brief, setBrief] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const [notice, setNotice] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [serviceName, setServiceName] = useState("");
  const [serviceIndustry, setServiceIndustry] = useState("");
  const [servicePrice, setServicePrice] = useState("100");
  const [serviceDescription, setServiceDescription] = useState("");
  const [serviceMedia, setServiceMedia] = useState("");
  const [serviceMediaType, setServiceMediaType] = useState<"image" | "video">("image");
  const [serviceMediaUploading, setServiceMediaUploading] = useState(false);
  const [serviceActive, setServiceActive] = useState(true);
  const [announcementDraft, setAnnouncementDraft] = useState("");
  const [announcementImageDraft, setAnnouncementImageDraft] = useState("");
  const [announcementEnabledDraft, setAnnouncementEnabledDraft] = useState(false);
  const [announcementImageUploading, setAnnouncementImageUploading] = useState(false);
  const [rewardTitleDraft, setRewardTitleDraft] = useState(emptyData.rewardTitle || "");
  const [rewardDescriptionDraft, setRewardDescriptionDraft] = useState(emptyData.rewardDescription || "");
  const [rewardImageDraft, setRewardImageDraft] = useState("");
  const [rewardDiscountDraft, setRewardDiscountDraft] = useState("5");
  const [rewardImageUploading, setRewardImageUploading] = useState(false);
  const [specialServiceId, setSpecialServiceId] = useState("");
  const [specialRegularPrice, setSpecialRegularPrice] = useState("");
  const [specialPrice, setSpecialPrice] = useState("");
  const [specialStartAt, setSpecialStartAt] = useState("");
  const [specialEndAt, setSpecialEndAt] = useState("");
  const [specialEditingId, setSpecialEditingId] = useState<string | null>(null);
  const [specialClock, setSpecialClock] = useState(() => Date.now());
  const [adminReplyDrafts, setAdminReplyDrafts] = useState<Record<string, string>>({});
  const [paymentDrafts, setPaymentDrafts] = useState<Record<string, string>>({});
  const [quoteDrafts, setQuoteDrafts] = useState<Record<string, string>>({});
  const [pendingConfirm, setPendingConfirm] = useState<{ kind: "delete-service" | "delete-special" | "reset-preview" | "overwrite-business"; serviceId?: string; serviceName?: string; specialId?: string; specialName?: string } | null>(null);
  const [ownerNotes, setOwnerNotes] = useState("");
  const [notesReady, setNotesReady] = useState(false);
  useEffect(() => {
    const now = Date.now();
    const boundaries = (data.specials || [])
      .flatMap(special => [special.startAt, special.endAt])
      .map(value => value ? Date.parse(value) : Number.NaN)
      .filter(value => Number.isFinite(value) && value > now);
    const nextBoundary = boundaries.length ? Math.min(...boundaries) : Number.POSITIVE_INFINITY;
    const delay = Number.isFinite(nextBoundary) ? Math.min(30000, Math.max(100, nextBoundary - now + 25)) : 30000;
    const timer = window.setTimeout(() => setSpecialClock(Date.now()), delay);
    return () => window.clearTimeout(timer);
  }, [data.specials, specialClock]);
  const [brandColors, setBrandColors] = useState<string[]>(["#00B9C7", "#20272D"]);
  const themeColor = brandColors[0] || "#00B9C7";
  const secondaryColor = brandColors[1] || "#20272D";
  const highlightColor = brandColors[2] || secondaryColor;
  const [themeReady, setThemeReady] = useState(false);
  const [identityReady, setIdentityReady] = useState(false);
  const [identityComplete, setIdentityComplete] = useState(true);
  const sampleLaunchHandled = useRef(false);
  const [hasPreviousSetup, setHasPreviousSetup] = useState(false);
  const [savedBusinessOptions, setSavedBusinessOptions] = useState<SavedBusinessWorkspace[]>([]);
  const [showPreviousBusinessPicker, setShowPreviousBusinessPicker] = useState(false);
  const [setupPathChosen, setSetupPathChosen] = useState(false);
  const [identityEditing, setIdentityEditing] = useState(false);
  const [identityServiceId, setIdentityServiceId] = useState<string | null>(null);
  const [customBrandColor, setCustomBrandColor] = useState("#00B9C7");
  const [businessName, setBusinessName] = useState("Prospec Group");
  const [businessCurrency, setBusinessCurrency] = useState("BWP");
  const [businessNameReady, setBusinessNameReady] = useState(false);
  const [setupDraftReady, setSetupDraftReady] = useState(false);

  useEffect(() => {
    try {
      const savedName = window.localStorage.getItem(getStorageKey("prospec:business-name:v1"));
      if (savedName) setBusinessName(savedName.slice(0, 48));
    } catch { /* use the preview business name */ }
    setBusinessNameReady(true);
  }, []);

  useEffect(() => {
    if (!businessNameReady || !identityComplete) return;
    try { window.localStorage.setItem(getStorageKey("prospec:business-name:v1"), businessName.trim().slice(0, 48) || "Prospec Group"); }
    catch { setNotice("Business name could not be saved on this device."); }
  }, [businessName, businessNameReady, identityComplete]);

  useEffect(() => {
    try {
      const rawDraft = window.localStorage.getItem(getStorageKey(SETUP_DRAFT_KEY));
      if (rawDraft) {
        const draft = JSON.parse(rawDraft) as Record<string, unknown>;
        if (typeof draft.businessName === "string") setBusinessName(draft.businessName.slice(0, 48));
        if (typeof draft.businessCurrency === "string" && supportedCurrencies.includes(draft.businessCurrency as typeof supportedCurrencies[number])) setBusinessCurrency(draft.businessCurrency);
        if (Array.isArray(draft.brandColors)) setBrandColors(draft.brandColors.filter((value): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)).slice(0, 3));
        if (typeof draft.serviceName === "string") setServiceName(draft.serviceName.slice(0, 80));
        if (typeof draft.serviceIndustry === "string") setServiceIndustry(draft.serviceIndustry.slice(0, 80));
        if (typeof draft.servicePrice === "string") setServicePrice(draft.servicePrice.slice(0, 30));
        if (typeof draft.serviceDescription === "string") setServiceDescription(draft.serviceDescription.slice(0, 1200));
        if (typeof draft.serviceMedia === "string") setServiceMedia(draft.serviceMedia.slice(0, 2000));
        if (draft.serviceMediaType === "image" || draft.serviceMediaType === "video") setServiceMediaType(draft.serviceMediaType);
        if (typeof draft.serviceActive === "boolean") setServiceActive(draft.serviceActive);
        if (typeof draft.announcementDraft === "string") setAnnouncementDraft(draft.announcementDraft.slice(0, 2000));
        if (typeof draft.announcementImageDraft === "string") setAnnouncementImageDraft(draft.announcementImageDraft.slice(0, 2000));
        if (typeof draft.announcementEnabledDraft === "boolean") setAnnouncementEnabledDraft(draft.announcementEnabledDraft);
        if (new URLSearchParams(window.location.search).get("setupDraft") === "1") setSetupPathChosen(true);
      }
    } catch { /* an invalid draft must never block the normal setup */ }
    setSetupDraftReady(true);
  }, []);

  useEffect(() => {
    if (!setupDraftReady || !setupPathChosen || identityComplete) return;
    try {
      window.localStorage.setItem(getStorageKey(SETUP_DRAFT_KEY), JSON.stringify({
        businessName, businessCurrency, brandColors, serviceName, serviceIndustry, servicePrice,
        serviceDescription, serviceMedia, serviceMediaType, serviceActive, announcementDraft,
        announcementImageDraft, announcementEnabledDraft, updatedAt: new Date().toISOString(),
      }));
    } catch { setNotice("Your unfinished setup could not be saved on this device. Free some browser storage before continuing."); }
  }, [setupDraftReady, setupPathChosen, identityComplete, businessName, businessCurrency, brandColors, serviceName, serviceIndustry, servicePrice, serviceDescription, serviceMedia, serviceMediaType, serviceActive, announcementDraft, announcementImageDraft, announcementEnabledDraft]);

  useEffect(() => {
    try { const savedCurrency = window.localStorage.getItem(getStorageKey(CURRENCY_KEY)); if (savedCurrency && supportedCurrencies.includes(savedCurrency as typeof supportedCurrencies[number])) setBusinessCurrency(savedCurrency); } catch { /* default to BWP */ }
    try {
      const savedPalette = window.localStorage.getItem(getStorageKey("prospec:business-palette:v1"));
      const savedTheme = window.localStorage.getItem(getStorageKey("prospec:store-theme:v1"));
      if (savedPalette) {
        const parsed = JSON.parse(savedPalette);
        if (Array.isArray(parsed)) {
          const valid = [...new Set(parsed.filter((value): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)))].slice(0, 3);
          if (valid.length) setBrandColors(valid);
        }
      } else if (savedTheme && /^#[0-9a-f]{6}$/i.test(savedTheme)) setBrandColors([savedTheme]);
      const params = new URLSearchParams(window.location.search);
      const resuming = params.get("resume") === "1";
      const discovered = findSavedBusinessWorkspaces();
      setSavedBusinessOptions(discovered);
      const currentSuffix = params.get("restore") || "";
      const currentWorkspaceExists = discovered.some(option => option.suffix === currentSuffix);
      const hasSavedIdentity = currentWorkspaceExists;
      setHasPreviousSetup(discovered.length > 0);
      setIdentityComplete(params.get("setupDraft") !== "1");
    } catch { /* identity remains at the accessible default */ }
    setThemeReady(true);
    setIdentityReady(true);
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty("--studio-accent", themeColor);
    document.documentElement.style.setProperty("--studio-accent-secondary", secondaryColor);
    document.documentElement.style.setProperty("--studio-accent-highlight", highlightColor);
    if (!themeReady || !identityComplete) return;
    try {
      window.localStorage.setItem(getStorageKey("prospec:business-palette:v1"), JSON.stringify(brandColors));
      window.localStorage.setItem(getStorageKey("prospec:store-theme:v1"), themeColor);
    } catch { setNotice("Brand colours could not be saved on this device."); }
  }, [brandColors, themeColor, secondaryColor, highlightColor, themeReady, identityComplete]);

  useEffect(() => {
    try { setOwnerNotes(window.localStorage.getItem(getStorageKey("prospec:owner-notes:v1")) || ""); }
    catch { setNotice("My Notes could not be loaded from this browser."); }
    setNotesReady(true);
  }, []);

  useEffect(() => {
    if (!notesReady) return;
    try { window.localStorage.setItem(getStorageKey("prospec:owner-notes:v1"), ownerNotes); }
    catch { setNotice("My Notes could not be saved on this device."); }
  }, [ownerNotes, notesReady]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(getStorageKey(STORAGE_KEY));
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<PreviewData>;
        // Older preview data did not persist a separate customer profile. Restore the
        // most recently used customer so their existing local requests are visible.
        try {
          const savedProfile = window.localStorage.getItem(getStorageKey("prospec:customer-profile:v1"));
          const latestOrder = Array.isArray(parsed.orders) ? parsed.orders[0] : undefined;
          const profileHasWhatsapp = savedProfile ? typeof (JSON.parse(savedProfile) as { whatsapp?: unknown }).whatsapp === "string" : false;
          if (!savedProfile && latestOrder) {
            if (typeof latestOrder.customerName === "string") setCustomerName(latestOrder.customerName);
            if (typeof latestOrder.email === "string") setEmail(latestOrder.email);
          }
          if ((!savedProfile || !profileHasWhatsapp) && typeof latestOrder?.whatsapp === "string") setWhatsapp(latestOrder.whatsapp);
        } catch { /* the customer can enter their email in Account */ }
        setData({ ...emptyData, ...parsed, services: Array.isArray(parsed.services) ? parsed.services : [], orders: Array.isArray(parsed.orders) ? parsed.orders : [], announcement: typeof parsed.announcement === "string" ? parsed.announcement : "", announcementActive: typeof parsed.announcementActive === "boolean" ? parsed.announcementActive : Boolean((typeof parsed.announcement === "string" && parsed.announcement.trim()) || (typeof parsed.announcementImage === "string" && parsed.announcementImage.trim())), views: (Number(parsed.views) || 0) + 1, events: [...(Array.isArray(parsed.events) ? parsed.events : []), { id: "EV-"+Date.now().toString(36), kind: "visit", label: "Store visited", at: new Date().toISOString() }], receiptProfile: { ...emptyData.receiptProfile!, ...(parsed.receiptProfile || {}) } });
        setAnnouncementDraft(typeof parsed.announcement === "string" ? parsed.announcement : "");
        setAnnouncementEnabledDraft(typeof parsed.announcementActive === "boolean" ? parsed.announcementActive : Boolean((typeof parsed.announcement === "string" && parsed.announcement.trim()) || (typeof parsed.announcementImage === "string" && parsed.announcementImage.trim())));
        setAnnouncementImageDraft(typeof parsed.announcementImage === "string" ? parsed.announcementImage : "");
        setRewardTitleDraft(typeof parsed.rewardTitle === "string" ? parsed.rewardTitle : emptyData.rewardTitle || "Take a quick lap.");
        setRewardDescriptionDraft(typeof parsed.rewardDescription === "string" ? parsed.rewardDescription : emptyData.rewardDescription || "Drive for eight seconds and keep it clean to unlock a discount code for your next request.");
        setRewardImageDraft(typeof parsed.rewardImage === "string" ? parsed.rewardImage : "");
        setRewardDiscountDraft(String(Number(parsed.discountAmount) > 0 ? Number(parsed.discountAmount) : 5));
      } else setData({ ...emptyData, services: prospecCatalogue, views: 1, events: [{ id: "EV-"+Date.now().toString(36), kind: "visit", label: "Public Store visited", at: new Date().toISOString() }] });
    } catch { setNotice("Local preview storage is unavailable in this browser. You can explore, but changes may not persist."); }
    setReady(true);
    setOnline(navigator.onLine);
    const syncOnline = () => setOnline(navigator.onLine);
    window.addEventListener("online", syncOnline);
    window.addEventListener("offline", syncOnline);
    const params = new URLSearchParams(window.location.search);
    if (params.get("view") === "account") setView("account");
    if (window.location.hash === "#admin" || window.location.hash === "#login") setView("login");
    return () => { window.removeEventListener("online", syncOnline); window.removeEventListener("offline", syncOnline); };
  }, []);

  useEffect(() => {
    let active = true;
    let stopEnquiries: (() => void) | undefined;
    let stopStorefront: (() => void) | undefined;
    const startCustomerSession = () => {
      void ensureCustomerAuth().then(user => {
      if (!active) return;
      setCustomerUid(user.uid);
      setCloudSyncStatus(navigator.onLine ? "connecting" : "offline");
      const db = getProspecDb();
      void getDoc(doc(db, "prospecCustomers", user.uid)).then(profileSnapshot => {
        if (!active || !profileSnapshot.exists()) return;
        const profile = profileSnapshot.data();
        if (typeof profile.name === "string" && profile.name) setCustomerName(profile.name);
        if (typeof profile.email === "string" && profile.email) setEmail(profile.email);
        if (typeof profile.phone === "string" && profile.phone) setWhatsapp(profile.phone);
      }).catch(() => { /* contact details can still be entered manually */ });
      const enquiriesQuery = query(collection(db, "prospecEnquiries"), where("customerId", "==", user.uid));
      stopEnquiries = onSnapshot(enquiriesQuery, { includeMetadataChanges: true }, snapshot => {
        if (!active) return;
        if (viewRef.current !== "admin") {
          const orders = snapshot.docs.map(item => ({ id: item.id, ...item.data(), syncState: item.metadata.hasPendingWrites ? "pending" as const : "synced" as const })) as PreviewOrder[];
          setData(current => {
            const confirmedIds = new Set(orders.map(order => order.id));
            const localPending = current.orders.filter(order => (order.syncState === "pending" || order.syncState === "failed") && !confirmedIds.has(order.id));
            return { ...current, orders: [...orders, ...localPending].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()) };
          });
        }
        setCloudSyncStatus(!navigator.onLine ? "offline" : snapshot.metadata.hasPendingWrites || snapshot.metadata.fromCache ? "connecting" : "synced");
      }, () => { if (active) setCloudSyncStatus("error"); });
      stopStorefront = onSnapshot(doc(db, "prospecPublic", "storefront"), snapshot => {
        // The owner Briefcase edits from its authenticated GET/readback path.
        // Do not let an older listener snapshot overwrite an in-progress owner edit.
        if (!active || !snapshot.exists() || viewRef.current === "admin") return;
        const remote = snapshot.data();
        setData(current => ({
          ...current,
          storefrontBrand: remote.storefrontBrand && typeof remote.storefrontBrand === "object" ? { ...defaultStorefrontBrand, ...remote.storefrontBrand } : current.storefrontBrand || defaultStorefrontBrand,
          storefrontMedia: Array.isArray(remote.storefrontMedia) ? remote.storefrontMedia as StorefrontMediaItem[] : current.storefrontMedia || [],
          services: Array.isArray(remote.services) ? remote.services as Service[] : current.services,
          specials: Array.isArray(remote.specials) ? remote.specials as Special[] : current.specials || [],
          availability: remote.availability === "limited" || remote.availability === "unavailable" ? remote.availability : "available",
          announcement: typeof remote.announcement === "string" ? remote.announcement : "",
          announcementActive: remote.announcementActive === true,
          announcementImage: typeof remote.announcementImage === "string" ? remote.announcementImage : "",
          rewardActive: remote.rewardActive === true,
          rewardTitle: typeof remote.rewardTitle === "string" ? remote.rewardTitle : "",
          rewardDescription: typeof remote.rewardDescription === "string" ? remote.rewardDescription : "",
          rewardImage: typeof remote.rewardImage === "string" ? remote.rewardImage : "",
          discountAmount: typeof remote.discountAmount === "number" && Number.isFinite(remote.discountAmount) ? remote.discountAmount : remote.rewardActive === true ? 5 : current.discountAmount,
          receiptProfile: remote.receiptProfile && typeof remote.receiptProfile === "object" ? {
            legalName: typeof remote.receiptProfile.legalName === "string" ? remote.receiptProfile.legalName : "Prospec Group",
            registration: typeof remote.receiptProfile.registration === "string" ? remote.receiptProfile.registration : "",
            address: typeof remote.receiptProfile.address === "string" ? remote.receiptProfile.address : "",
            phone: current.receiptProfile?.phone || "",
            footer: typeof remote.receiptProfile.footer === "string" ? remote.receiptProfile.footer : "Thank you for your business.",
          } : current.receiptProfile,
        }));
      }, () => { if (active) setCloudSyncStatus("error"); });
      }).catch(() => { if (active) setCloudSyncStatus(navigator.onLine ? "error" : "offline"); });
    };
    const waitForGoogleRedirect = window.sessionStorage.getItem("prospec-google-redirect-pending") === "1";
    if (waitForGoogleRedirect) window.addEventListener("prospec-google-redirect-settled", startCustomerSession, { once: true });
    else startCustomerSession();
    const offline = () => setCloudSyncStatus("offline");
    const online = () => setCloudSyncStatus("connecting");
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    return () => {
      active = false;
      stopEnquiries?.();
      stopStorefront?.();
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      window.removeEventListener("prospec-google-redirect-settled", startCustomerSession);
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    try { window.localStorage.setItem(getStorageKey(STORAGE_KEY), JSON.stringify(data)); } catch { setNotice("The browser could not save this change locally. Check available storage."); }
  }, [data, ready]);

  useEffect(() => {
    let active = true;
    const inspectOfflineShell = async () => {
      if (!("serviceWorker" in navigator) || !("caches" in window)) return;
      try {
        const registration = await navigator.serviceWorker.ready;
        const shell = await caches.open("prospec-shell-v2");
        const [home, offlinePage] = await Promise.all([shell.match("/"), shell.match("/offline")]);
        if (active) setOfflineShellReady(Boolean(registration.active && home && offlinePage));
      } catch {
        if (active) setOfflineShellReady(false);
      }
    };
    void inspectOfflineShell();
    navigator.serviceWorker?.addEventListener("controllerchange", inspectOfflineShell);
    return () => {
      active = false;
      navigator.serviceWorker?.removeEventListener("controllerchange", inspectOfflineShell);
    };
  }, []);

  useEffect(() => {
    if (!ready || !("serviceWorker" in navigator)) return;
    const mediaUrls = [
      ...data.services.filter(service => service.mediaType !== "video").map(service => service.media),
      data.announcementImage || "",
      data.rewardImage || "",
      ...data.orders.flatMap(order => (order.messages || []).map(message => message.attachment?.url || "")),
    ].filter((url): url is string => typeof url === "string" && /^https:\/\//i.test(url));
    const prepareOfflineMedia = () => {
      navigator.serviceWorker.controller?.postMessage({ type: "CACHE_MEDIA", urls: mediaUrls });
    };
    prepareOfflineMedia();
    navigator.serviceWorker.addEventListener("controllerchange", prepareOfflineMedia);
    void navigator.serviceWorker.ready.then(registration => {
      (navigator.serviceWorker.controller || registration.active)?.postMessage({ type: "CACHE_MEDIA", urls: mediaUrls });
    }).catch(() => {
      // Local preview actions remain available even when the browser blocks service workers.
    });
    return () => navigator.serviceWorker.removeEventListener("controllerchange", prepareOfflineMedia);
  }, [data.services, data.announcementImage, data.orders, ready]);

  useEffect(() => {
    if (!notice) return;
    const duration = /^(Choose|Add |Enter |The browser|Local preview storage|Could not save)/i.test(notice) ? 6500 : 4200;
    const timeout = window.setTimeout(() => setNotice(current => current === notice ? "" : current), duration);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    if (!pendingConfirm) return;
    const keepDialogAccessible = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setPendingConfirm(null); return; }
      if (event.key !== "Tab") return;
      const dialog = document.querySelector(".sd-confirm-dialog");
      const focusable = dialog?.querySelectorAll<HTMLElement>("button:not([disabled]),a[href],input,select,textarea");
      if (!focusable?.length) { event.preventDefault(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", keepDialogAccessible);
    return () => window.removeEventListener("keydown", keepDialogAccessible);
  }, [pendingConfirm]);

  useEffect(() => {
    if (!ready) return;
    const url = new URL("/", window.location.origin);
    const restore = new URLSearchParams(window.location.search).get("restore") || "";
    if (restore === ":explore" || /^:visitor:[a-z0-9-]{6,80}:(example|own)$/i.test(restore)) url.searchParams.set("restore", restore);
    if (new URLSearchParams(window.location.search).get("setupDraft") === "1") url.searchParams.set("setupDraft", "1");
    if (view === "account") url.searchParams.set("view", "account");
    else if (view === "login") url.hash = "#login";
    else if (view === "admin") url.hash = "#admin";
    window.history.replaceState({}, "", url.toString());
  }, [view, ready]);

  function commitData(update: (current: PreviewData) => PreviewData, successMessage: string) {
    let next = update(data);
    if (adminUnlocked && view === "admin" && successMessage.trim()) {
      const now = new Date();
      const latest = next.events?.[0];
      const duplicate = latest?.kind === "owner-action" && latest.label === successMessage && now.getTime() - new Date(latest.at).getTime() < 2500;
      if (!duplicate) {
        next = {
          ...next,
          events: [({ id: "EV-" + now.getTime().toString(36), kind: "owner-action", label: successMessage.slice(0, 180), at: now.toISOString() } satisfies PreviewEvent), ...(next.events || [])].slice(0, 250),
        };
      }
    }
    try {
      window.localStorage.setItem(getStorageKey(STORAGE_KEY), JSON.stringify(next));
    } catch {
      setNotice("Could not save that change on this device. Check browser storage and try again.");
      return false;
    }
    setData(next);
    if (view !== "admin") setNotice(successMessage);
    return true;
  }

  function toggleService(service: Service) {
    return commitData(current => ({ ...current, services: current.services.map(item => item.id === service.id ? { ...item, active: !item.active } : item) }), `${service.name} ${service.active ? "hidden" : "visible"} in the preview.`);
  }

  const activeServices = data.services.filter(service => service.active);
  const visibleServices = activeServices.filter(service => (catalogueDivision === "All" || service.industry === catalogueDivision) && (!storeSearch.trim() || `${service.name} ${service.industry || ""} ${service.description}`.toLowerCase().includes(storeSearch.trim().toLowerCase())));
  const announcementIsActive = data.announcementActive ?? Boolean(data.announcement.trim() || data.announcementImage);
  const currentHour = new Date().getHours();
  const ownerGreeting = currentHour < 12 ? "Good morning" : currentHour < 17 ? "Good afternoon" : "Good evening";
  function toggleBrandColor(color: string) {
    setBrandColors(current => current.includes(color)
      ? current.length > 1 ? current.filter(item => item !== color) : current
      : current.length < 3 ? [...current, color] : current);
  }
  function addCustomBrandColor() {
    setBrandColors(current => current.includes(customBrandColor)
      ? current
      : current.length < 3 ? [...current, customBrandColor] : [...current.slice(0, 2), customBrandColor]);
  }
  function updateBusinessCurrency(currency: string) {
    if (!supportedCurrencies.includes(currency as typeof supportedCurrencies[number]) || currency === businessCurrency) return;
    const hasPricedCatalogue = data.services.some(service => Number.isFinite(service.price) && service.price > 0);
    if (data.orders.length > 0 || hasPricedCatalogue) {
      setNotice("Business currency is locked because priced catalogue items or customer requests already exist. Changing the label would not convert those amounts. Keep the original currency for existing records.");
      return;
    }
    setBusinessCurrency(currency);
    try {
      window.localStorage.setItem(getStorageKey(CURRENCY_KEY), currency);
    } catch {
      setNotice("Currency selection could not be saved on this device.");
    }
  }

  function openBusinessSetup() {
    const firstService = data.services[0];
    setServiceName(firstService?.name || "");
    setServiceIndustry(firstService?.industry || "");
    setServicePrice(String(firstService?.price ?? 100));
    setServiceDescription(firstService?.description || "");
    setServiceMedia(firstService?.media || "");
    setServiceMediaType(firstService?.mediaType || "image");
    setServiceActive(firstService?.active ?? true);
    setIdentityServiceId(firstService?.id || null);
    setIdentityEditing(true);
    setSetupPathChosen(true);
    setIdentityComplete(false);
    setNotice("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function startNewBusinessSetup() {
    setSetupPathChosen(true);
    setBusinessName("");
    setBusinessCurrency("BWP");
    setBrandColors(["#2458e8"]);
    setCustomBrandColor("#2458e8");
    setServiceName("");
    setServiceIndustry("");
    setServicePrice("100");
    setServiceDescription("");
    setServiceMedia("");
    setServiceMediaType("image");
    setServiceActive(true);
    setAnnouncementDraft("");
    setAnnouncementImageDraft("");
    setAnnouncementEnabledDraft(false);
    setIdentityServiceId(null);
    setIdentityEditing(false);
    setIdentityComplete(false);
    setNotice("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function switchSharedWorkspace(mode: "example" | "own") {
    if (!sharedExample) return;
    const url = new URL(window.location.href);
    url.searchParams.set("workspace", mode);
    window.history.replaceState({}, "", url.toString());
    setIsSharedExampleWorkspace(mode === "example");
  }
  function loadSharedBusinessExample() {
    if (!sharedExample) return;
    switchSharedWorkspace("example");
    const saved = window.localStorage.getItem(getStorageKey(STORAGE_KEY));
    let exampleData: PreviewData;
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as Partial<PreviewData>;
        const savedServices = Array.isArray(parsed.services) ? parsed.services : [];
        const sharedServices = Array.isArray(sharedExample.data?.services) ? sharedExample.data.services : [];
        // The app's initial hydration can create an empty visitor-local record before the visitor opens the shared example.
        // Treat that untouched empty record as first visit so the catalogue embedded in the link is not shadowed.
        // The original shared example is the source of truth on first launch.
        const isInjectedLegacySeed = false;
        const hasNoVisitorActivity = !Array.isArray(parsed.orders) || parsed.orders.length === 0;
        const useSharedSnapshot = sharedServices.length > 0 && hasNoVisitorActivity &&
          (savedServices.length === 0 || isInjectedLegacySeed);
        exampleData = useSharedSnapshot
          ? { ...emptyData, ...sharedExample.data, services: sharedServices, orders: [], events: [], views: 0, receiptProfile: { ...emptyData.receiptProfile! } }
          : { ...emptyData, ...parsed, services: savedServices, orders: Array.isArray(parsed.orders) ? parsed.orders : [], events: Array.isArray(parsed.events) ? parsed.events : [], receiptProfile: { ...emptyData.receiptProfile!, ...(parsed.receiptProfile || {}) } };
      } catch { setNotice("The saved example could not be loaded. Reload the shared link and try again."); return; }
    } else {
      const incoming = sharedExample.data || {};
      exampleData = {
        ...emptyData,
        ...incoming,
        services: Array.isArray(incoming.services) ? incoming.services : [],
        orders: [],
        events: [],
        views: 0,
        receiptProfile: { ...emptyData.receiptProfile! },
      };
    }
    setData(exampleData);
    setAnnouncementDraft(exampleData.announcement || "");
    setAnnouncementEnabledDraft(typeof exampleData.announcementActive === "boolean" ? exampleData.announcementActive : Boolean(exampleData.announcement?.trim() || exampleData.announcementImage?.trim()));
    setAnnouncementImageDraft(exampleData.announcementImage || "");
    setRewardTitleDraft(exampleData.rewardTitle || emptyData.rewardTitle || "Take a quick lap.");
    setRewardDescriptionDraft(exampleData.rewardDescription || emptyData.rewardDescription || "");
    setRewardImageDraft(exampleData.rewardImage || "");
    setRewardDiscountDraft(String(Number(exampleData.discountAmount) > 0 ? Number(exampleData.discountAmount) : 5));
    try {
      window.localStorage.setItem(getStorageKey(STORAGE_KEY), JSON.stringify(exampleData));
      window.localStorage.setItem("prospec:shared-example-visited:" + sharedExample.id, "yes");
    } catch { setNotice("The example loaded, but this browser could not save its local copy. Your changes may not persist."); }
    setBusinessName(sharedExample.businessName);
    setBusinessCurrency(sharedExample.currency);
    setBrandColors(sharedExample.brandColors);
    setIdentityComplete(true);
    setView("shop");
    setNotice(`You are exploring the ${sharedExample.businessName} example. Your changes stay in this browser and do not affect the owner's business.`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function shareBusinessExample() {
    const snapshot: SharedExample = {
      id: "example-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8),
      businessName: businessName.trim() || "Prospec Group",
      currency: businessCurrency,
      brandColors: brandColors.slice(0, 3),
      data: {
        services: data.services.map(service => ({ id: service.id, name: service.name, industry: service.industry, price: service.price, description: service.description, media: service.media, mediaType: service.mediaType, active: service.active, custom: service.custom })),
        availability: data.availability || "available",
        announcement: data.announcement || "",
        announcementActive: announcementIsActive,
        announcementImage: data.announcementImage || "",
        discountAmount: data.discountAmount,
        rewardTitle: data.rewardTitle,
        rewardDescription: data.rewardDescription,
        rewardImage: data.rewardImage,
        rewardActive: data.rewardActive,
      },
    };
    const token = encodeSharedExample(snapshot);
    if (token.length > 16000) { setNotice("This business setup is too large for a share link. Reduce the catalogue or media and try again."); return; }
    const url = new URL(window.location.href);
    url.search = "";
    url.hash = "";
    url.searchParams.set("example", token);
    url.searchParams.set("sample", "1");
    const link = url.toString();
    setShareLink(link);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(link).then(() => setNotice("Business example link copied. Visitors receive an independent browser-local copy.")).catch(() => setNotice("Your share link is ready below. Copy it to share the business example."));
    } else setNotice("Your share link is ready below. Copy it to share the business example.");
  }
  function beginBusinessSetup() {
    if (hasPreviousSetup) startNewBusinessSetup();
    else setSetupPathChosen(true);
  }
  function beginOwnBusinessFromSharedExample() {
    if (sharedExample) switchSharedWorkspace("own");
    startNewBusinessSetup();
  }
  function openSavedBusinessWorkspace(suffix: string) {
    const url = new URL(window.location.href);
    ["explore", "example", "sample", "view", "resume"].forEach(key => url.searchParams.delete(key));
    if (suffix === ":explore" || /^:visitor:[a-z0-9-]{6,80}:(example|own)$/i.test(suffix)) url.searchParams.set("restore", suffix);
    else url.searchParams.delete("restore");
    url.searchParams.set("resume", "1");
    url.hash = "";
    window.location.assign(url.toString());
  }
  function continueYourBusiness() {
    try {
      const draft = window.localStorage.getItem(getStorageKey(SETUP_DRAFT_KEY));
      if (draft) {
        const parsed = JSON.parse(draft) as { businessName?: unknown; serviceName?: unknown; updatedAt?: unknown };
        if ((typeof parsed.businessName === "string" && parsed.businessName.trim()) || (typeof parsed.serviceName === "string" && parsed.serviceName.trim())) {
          const url = new URL(window.location.href);
          ["explore", "example", "sample", "view", "resume"].forEach(key => url.searchParams.delete(key));
          url.searchParams.set("setupDraft", "1");
          url.hash = "";
          window.location.assign(url.toString());
          return;
        }
      }
    } catch { setNotice("The unfinished setup draft could not be read. Existing saved businesses have not been changed."); return; }
    const discovered = findSavedBusinessWorkspaces();
    setSavedBusinessOptions(discovered);
    // Continue the only saved business automatically; ask the owner to choose when several exist.
    if (discovered.length > 1) setShowPreviousBusinessPicker(true);
    else if (discovered.length === 1) openSavedBusinessWorkspace(discovered[0].suffix);
    else setNotice("No previous business was found in this browser. Your saved browser data has not been changed.");
  }
  function loadPreviousBusinessSetup() {
    continueYourBusiness();
  }
  function returnToBusinessSetup() {
    const url = new URL(window.location.href); url.searchParams.delete("explore"); url.searchParams.delete("view"); url.hash = ""; window.location.assign(url.toString());
  }

  function completeBusinessIdentity(confirmedOverwrite = false) {
    if (hasPreviousSetup && !identityEditing && !confirmedOverwrite) {
      setPendingConfirm({ kind: "overwrite-business" });
      return;
    }
    const name = businessName.trim();
    const firstServiceName = serviceName.trim();
    const firstServicePrice = Number(servicePrice);
    if (!name) { setNotice("Enter your business name to continue."); return; }
    if (!firstServiceName) { setNotice("Add at least one product or service before creating your business space."); return; }
    if (!Number.isFinite(firstServicePrice) || firstServicePrice < 0) { setNotice("Enter a valid first product / service price in " + businessCurrency + "."); return; }
    if (serviceMediaUploading || announcementImageUploading) { setNotice("Wait for both media uploads to finish before creating your business space."); return; }
    const announcement = announcementDraft.trim();
    const announcementImage = announcementImageDraft.trim();
    if (announcementImage && !announcementImage.startsWith("idb-media://")) {
      try { const parsed = new URL(announcementImage); if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("Unsupported protocol"); }
      catch { setNotice("Enter a valid announcement image URL or finish the thumbnail upload before continuing."); return; }
    }
    if (serviceMedia.trim() && !serviceMedia.trim().startsWith("idb-media://")) {
      try { const parsed = new URL(serviceMedia.trim()); if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("Unsupported protocol"); }
      catch { setNotice("Enter a valid media URL or finish the upload before continuing."); return; }
    }
    const firstService: Service = { id: identityEditing && identityServiceId ? identityServiceId : "service-" + Date.now().toString(36), name: firstServiceName, industry: serviceIndustry.trim(), price: firstServicePrice, description: serviceDescription.trim(), media: serviceMedia.trim(), mediaType: serviceMediaType, active: serviceActive };
    const nextServices = identityEditing && identityServiceId
      ? data.services.map(item => item.id === identityServiceId ? firstService : item)
      : [firstService];
    // Setup announcements are published as part of business creation. The setup flow has no separate visibility switch, so entered content must not be silently saved as hidden.
    const announcementActive = Boolean(announcement || announcementImage);
    const nextData = identityEditing
      ? { ...data, services: nextServices, announcement, announcementActive, announcementImage }
      : { ...emptyData, services: nextServices, announcement, announcementActive, announcementImage, views: data.views };
    try {
      window.localStorage.setItem(getStorageKey(STORAGE_KEY), JSON.stringify(nextData));
      window.localStorage.setItem(getStorageKey("prospec:business-name:v1"), name.slice(0, 48));
      window.localStorage.setItem(getStorageKey("prospec:business-palette:v1"), JSON.stringify(brandColors.slice(0, 3)));
      window.localStorage.setItem(getStorageKey("prospec:store-theme:v1"), themeColor);
      window.localStorage.setItem(getStorageKey(CURRENCY_KEY), businessCurrency);
      window.localStorage.setItem(getStorageKey("prospec:identity-complete:v1"), "true");
      window.localStorage.removeItem(getStorageKey(SETUP_DRAFT_KEY));
      if (!identityEditing && confirmedOverwrite) {
        window.localStorage.removeItem(getStorageKey("prospec:owner-notes:v1"));
        window.localStorage.removeItem(getStorageKey("prospec:account-extras:v1"));
        setOwnerNotes("");
      }
      setData(nextData);
      setBusinessName(name.slice(0, 48));
      setIdentityComplete(true);
      setHasPreviousSetup(true);
      setView(identityEditing ? "admin" : "shop");
      window.scrollTo({ top: 0, behavior: "smooth" });
      setNotice("Your business OS is ready. Your Store is open; Account and the private Briefcase are available from navigation.");
      resetServiceForm();
    } catch {
      setNotice("Your business setup could not be saved on this device. Check browser storage and try again.");
    }
  }
  // This one-shot launch reuses the shared-example loader; the ref prevents repeat work.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!sharedExample || !isSharedExampleWorkspace || identityComplete || sampleLaunchHandled.current) return;
    if (new URLSearchParams(window.location.search).get("sample") !== "1") return;
    sampleLaunchHandled.current = true;
    let alreadyVisited = false;
    try { alreadyVisited = window.localStorage.getItem("prospec:shared-example-visited:" + sharedExample.id) === "yes"; }
    catch { /* If storage is unavailable, preserve the direct first-visit experience. */ }
    if (!alreadyVisited) loadSharedBusinessExample();
  }, [sharedExample, isSharedExampleWorkspace, identityComplete]);

  const divisionServices = useMemo(() => selectedDivision === "All" ? data.services : data.services.filter(service => service.industry === selectedDivision), [data.services, selectedDivision]);
  const divisionOrders = useMemo(() => selectedDivision === "All" ? data.orders : data.orders.filter(order => {
    const snapshotDivisions = (order.serviceItems || []).map(item => item.industry).filter((industry): industry is string => typeof industry === "string" && Boolean(industry.trim()));
    if (snapshotDivisions.length) return snapshotDivisions.includes(selectedDivision);
    const serviceIds = [order.serviceId, ...(order.serviceItems || []).map(item => item.id)].filter(Boolean);
    const serviceNames = [order.serviceName, ...(order.serviceItems || []).map(item => item.name)].map(name => name.trim().toLowerCase());
    return data.services.some(service => service.industry === selectedDivision && (serviceIds.includes(service.id) || serviceNames.includes(service.name.trim().toLowerCase())));
  }), [data.orders, data.services, selectedDivision]);
  const adminActiveServices = useMemo(() => divisionServices.filter(service => service.active), [divisionServices]);
  const paidTotal = divisionOrders.reduce((sum, order) => sum + (order.paidAmount || 0), 0);
  const completedUnpaid = divisionOrders.filter(order => order.status === "Completed").reduce((sum, order) => sum + Math.max(0, order.price - (order.paidAmount || 0)), 0);
  
  const requestedValue = divisionOrders.filter(order => order.status !== "Declined").reduce((sum, order) => sum + (Number.isFinite(order.requestedPrice) ? order.requestedPrice! : order.price), 0);
  const quotedValue = divisionOrders.filter(order => order.status !== "Declined" && Number.isFinite(order.quotedPrice) && (order.quotedPrice || 0) > 0).reduce((sum, order) => sum + (order.quotedPrice || 0), 0);
  const quotedBalanceDue = divisionOrders.filter(order => order.status !== "Declined" && Number.isFinite(order.quotedPrice) && (order.quotedPrice || 0) > 0).reduce((sum, order) => sum + Math.max(0, (order.quotedPrice || 0) - (order.paidAmount || 0)), 0);
  const projectedValue = divisionOrders.filter(order => ["Accepted", "In progress"].includes(order.status)).reduce((sum, order) => sum + order.price, 0);
  const completedValue = divisionOrders.filter(order => order.status === "Completed").reduce((sum, order) => sum + order.price, 0);
  const customerRecords = Array.from(new Map(divisionOrders.map(order => [order.email.toLowerCase(), { name: order.customerName, email: order.email, jobs: divisionOrders.filter(item => item.email.toLowerCase() === order.email.toLowerCase()) }] as const)).values());
  const selectedServices = [...selectedServiceIds.map(id => data.services.find(service => service.id === id && service.active) || customSelections.find(service => service.id === id)).filter((service): service is Service => Boolean(service)), ...(selected && !selectedServiceIds.includes(selected) ? [data.services.find(service => service.id === selected && service.active)].filter((service): service is Service => Boolean(service)) : [])];
  const selectedService = selectedServices[0] || data.services.find(service => service.id === selected && service.active);
  const currentSpecialFor = (serviceId: string) => (data.specials || []).find(special => special.serviceId === serviceId && (special.status === "Published" || special.status === "Scheduled") && (!special.startAt || new Date(special.startAt).getTime() <= specialClock) && (!special.endAt || new Date(special.endAt).getTime() >= specialClock));
  const selectedPricing = selectedServices.map(service => { const special = currentSpecialFor(service.id); return { service, special, price: special ? special.specialPrice : service.price, regularPrice: special ? special.regularPrice : service.price }; });
  const selectedRequestTotal = selectedPricing.reduce((sum, item) => sum + item.price, 0);
  const statusCounts = useMemo(() => divisionOrders.reduce<Record<string, number>>((acc, order) => { acc[order.status] = (acc[order.status] || 0) + 1; return acc; }, {}), [divisionOrders]);
  const localStorageBytes = useMemo<number | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      let total = 0;
      for (let index = 0; index < window.localStorage.length; index += 1) {
        const key = window.localStorage.key(index);
        if (!key || !key.startsWith("prospec:")) continue;
        total += new Blob([key, window.localStorage.getItem(key) || ""]).size;
      }
      return total;
    } catch { return null; }
  }, [data, ownerNotes, businessName, brandColors, businessCurrency]);
  const localEvents = data.events || [];
  const recordedVisits = Math.max(data.views || 0, localEvents.filter(event => event.kind === "visit").length);
  const serviceSelections = localEvents.filter(event => event.kind === "service").length;
  const accountOpens = localEvents.filter(event => event.kind === "account").length;
  const recentLocalEvents = localEvents.slice(0, 6);
  const localRequestsRecorded = data.orders.length;

  function beginOrder(service: Service) {
    recordActivity("service", "Product / service selected · " + service.name);
    recordJourneyEvent("offer_selected", { serviceId: service.id, serviceName: service.name });
    setSelected(service.id); setSelectedServiceIds(current => current.includes(service.id) ? current : [...current, service.id]);
    try {
      const existing = window.localStorage.getItem(getStorageKey(CUSTOMER_SELECTION_KEY));
      const ids = existing ? JSON.parse(existing) : [];
      const nextIds = Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
      if (!nextIds.includes(service.id)) nextIds.push(service.id);
      window.localStorage.setItem(getStorageKey(CUSTOMER_SELECTION_KEY), JSON.stringify(nextIds));
    } catch { setNotice("The selected item could not be saved on this device. Keep this page open while continuing."); }
    setOrderFormOpen(false); setView("account"); setNotice(`${service.name} added to your selected items. You can return to the Store to add more before continuing.`); setDueDate(""); setBrief(""); setCatalogueQuery("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function openRequestForm() {
    recordJourneyEvent("request_started", { screen: "request-form", serviceId: selectedServices[0]?.id, serviceName: selectedServices.map(item => item.name).join(" + ") });
    // Existing selections are already the completed Items step. Move directly
    // to project details; customers can still go back if they want to edit them.
    setRequestStep(selectedServices.length ? 2 : 1); setOrderFormOpen(true); setView("account");
    window.setTimeout(() => document.getElementById("service-order")?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
  }

  function addCatalogueItem() {
    const name = catalogueQuery.trim();
    if (!name) { setNotice("Type a product / service name first."); return; }
    const match = activeServices.find(item => item.name.toLowerCase() === name.toLowerCase());
    if (match) {
      setSelectedServiceIds(current => current.includes(match.id) ? current : [...current, match.id]);
      setNotice(`${match.name} added from the catalogue.`);
    } else {
      const custom: Service = { id: "CUSTOM-" + Date.now().toString(36), name, price: 0, description: "Custom item · price to be confirmed by the business.", media: "", mediaType: "image", active: true, custom: true };
      setCustomSelections(current => [...current, custom]);
      setSelectedServiceIds(current => [...current, custom.id]);
      setNotice(`${name} added as a custom request item. The business will confirm its price.`);
    }
    setCatalogueQuery("");
  }

  function beginOwnerShift() {
    const now = Date.now();
    const expiresAt = now + sessionDurationHours * 60 * 60 * 1000;
    setShiftStartedAt(now);
    setSessionExpiresAt(expiresAt);
    setSessionNow(now);
    lastAdminActivity.current = now;
    try { window.localStorage.setItem(getStorageKey("prospec:owner-session:v1"), JSON.stringify({ startedAt: now, expiresAt })); } catch { /* the current Briefcase still tracks its active shift */ }
    commitData(current => ({ ...current, events: [{ id: "EV-" + now.toString(36), kind: "shift-start", label: "Owner Briefcase opened · " + new Date(now).toLocaleString(), at: new Date(now).toISOString() }, ...(current.events || [])] }), "Your Briefcase shift has started.");
  }
  function requestAdminLogin() {
    if (adminUnlocked) {
      if (view !== "admin") beginOwnerShift();
      setView("admin");
      return;
    }
    setAdminPassphrase("");
    setView("login");
    setNotice("Enter your owner access word to open the Briefcase.");
  }
  function launchOwnerBriefcase() {
    if (launchingBriefcase) return;
    setLaunchingBriefcase(true);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const enter = () => { requestAdminLogin(); window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" }); setLaunchingBriefcase(false); };
    if (reduced) { enter(); return; }
    window.setTimeout(enter, 420);
  }

  async function submitAdminLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const response = await fetch("/api/growth/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: adminPassphrase }) });
      if (response.ok) {
        setGrowthUnlocked(true);
        setAdminPassphrase("");
        setSelectedDivision("Prospec AG");
        setAdminTab("store");
        setStoreSection("offerings");
        setView("growth");
        return;
      }
      if (response.status !== 401) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        setNotice(result.error || "Growth Desk access could not be checked.");
        return;
      }
    } catch { setNotice("Workspace access could not be checked. Check your connection and try again."); return; }
    try {
      const response = await fetch("/api/admin/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: adminPassphrase }) });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) { setNotice(result.error || "Owner access was not accepted."); return; }
    } catch { setNotice("Owner access could not be checked. Check your connection and try again."); return; }
    setAdminLocked(false);
    setAdminUnlocked(true);
    setAdminPassphrase("");
    beginOwnerShift();
    setView("admin");
  }
  function endOwnerShift(expired = false, signOut = true) {
    const now = Date.now();
    if (shiftStartedAt) commitData(current => ({ ...current, events: [{ id: "EV-" + now.toString(36), kind: expired ? "session-expired" : "shift-end", label: expired ? "Owner Briefcase locked after inactivity or maximum duration" : "Owner Briefcase closed", at: new Date(now).toISOString() }, ...(current.events || [])] }), expired ? "Your Briefcase shift ended and owner access was locked." : "Your Briefcase shift has ended.");
    try { window.localStorage.removeItem(getStorageKey("prospec:owner-session:v1")); } catch { /* no-op */ }
    setShiftStartedAt(null);
    setSessionExpiresAt(null);
    if (signOut) {
      void fetch("/api/admin/session", { method: "DELETE" }).catch(() => {});
      setAdminUnlocked(false);
      setAdminLocked(false);
      setAdminPassphrase("");
      setView("shop");
    }
  }
  endOwnerShiftRef.current = endOwnerShift;
  const previousView = useRef(view);
  useEffect(() => {
    if (previousView.current === "admin" && view !== "admin" && shiftStartedAt) endOwnerShiftRef.current(false, false);
    previousView.current = view;
  }, [view, shiftStartedAt]);
  useEffect(() => {
    if (!shiftStartedAt || view !== "admin") return;
    const closeShift = () => {
      try {
        const key = getStorageKey(STORAGE_KEY);
        const saved = JSON.parse(window.localStorage.getItem(key) || "null") as PreviewData | null;
        if (saved) window.localStorage.setItem(key, JSON.stringify({ ...saved, events: [{ id: "EV-" + Date.now().toString(36), kind: "shift-end", label: "Owner Briefcase screen closed", at: new Date().toISOString() }, ...(saved.events || [])] }));
        window.localStorage.removeItem(getStorageKey("prospec:owner-session:v1"));
      } catch { /* browser shutdown must never block closing the page */ }
    };
    window.addEventListener("pagehide", closeShift);
    return () => window.removeEventListener("pagehide", closeShift);
  }, [shiftStartedAt, view]);
  function setOwnerSessionDuration(value: number) {
    const safeValue = Math.max(1, Math.min(24, Math.round(value)));
    setSessionDurationHours(safeValue);
    try { window.localStorage.setItem(getStorageKey("prospec:owner-session-duration:v1"), String(safeValue)); } catch { /* in-memory setting remains */ }
    if (shiftStartedAt) {
      const expiresAt = shiftStartedAt + safeValue * 60 * 60 * 1000;
      setSessionExpiresAt(expiresAt);
      try { window.localStorage.setItem(getStorageKey("prospec:owner-session:v1"), JSON.stringify({ startedAt: shiftStartedAt, expiresAt })); } catch { /* in-memory timer remains */ }
    }
  }
  function openAdminGuide(target?: "services" | "announcement" | "requests") {
    if (!adminUnlocked) { requestAdminLogin(); return; }
    setView("admin");
    setAdminTab(target === "requests" ? "work" : target === "services" || target === "announcement" ? "store" : "today");
    if (target === "services") setStoreSection("offerings");
    else if (target === "announcement") setStoreSection("announcement");
    const targetId = target === "services" ? "admin-service-tools" : target === "announcement" ? "admin-announcement-tools" : target === "requests" ? "admin-requests-tools" : "admin-tools";
    window.setTimeout(() => document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
  }
  function advanceRequestStep() {
    if (requestStep === 1) {
      if (!selectedServices.length) { setNotice("Choose at least one product or service before continuing."); return; }
      setRequestStep(2);
      return;
    }
    if (requestStep === 2) {
      if (!dueDate || !brief.trim()) { setNotice("Add your requested date and a short project brief to continue."); return; }
      if (dueDate < localDate()) { setNotice("Choose today or a future date for your requested timeline."); return; }
      setRequestStep(3);
    }
  }

  async function submitOrder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedServices.length) { setNotice("Choose at least one product or service for this request."); return; }
    if (!dueDate || !brief.trim()) { setRequestStep(2); setNotice("Add your requested date and project brief before sending."); return; }
    if (!customerName.trim() || !whatsapp.trim()) { setRequestStep(3); setNotice("Complete your name and WhatsApp contact before sending."); return; }
    let customer: Awaited<ReturnType<typeof ensureCustomerAuth>>;
    try {
      customer = await ensureCustomerAuth();
    } catch {
      setNotice("Your customer sign-in could not be checked. Reconnect and try again; your request has not been submitted.");
      return;
    }
    const googleLinked = customer.providerData.some(provider => provider.providerId === "google.com");
    const customerEmail = googleLinked && customer.email ? customer.email.trim().toLowerCase() : "";
    if (!customerEmail) { setRequestStep(3); setNotice("Continue with Google at the top of your Account to use your verified email and submit this request."); return; }
    setEmail(customerEmail);
    const claim = (data.discountClaims || []).find(item => item.code.toLowerCase() === promoCode.trim().toLowerCase() && item.email.toLowerCase() === customerEmail && item.status === "Available");
    if (promoCode.trim() && !claim) { setNotice("That discount code is not available for this customer account."); return; }
    const servicesTotal = selectedServices.reduce((sum, service) => sum + (currentSpecialFor(service.id)?.specialPrice ?? service.price), 0);
    const discountAmount = claim ? Math.min(claim.amount, servicesTotal) : 0;
    if (dueDate < localDate()) { setNotice("Choose today or a future date for your requested timeline."); return; }
    const createdAt = new Date().toISOString();
    const id = "PR-" + Date.now().toString(36).toUpperCase();
    const pricedItems = selectedServices.map(service => { const special = currentSpecialFor(service.id); const price = special ? special.specialPrice : service.price; return { id: service.id, name: service.name, price, regularPrice: special ? special.regularPrice : service.price, ...(special ? { specialPrice: special.specialPrice, specialId: special.id, specialSavings: Math.max(0, special.regularPrice - special.specialPrice), specialPercent: Math.round((special.regularPrice - special.specialPrice) / special.regularPrice * 100) } : {}), custom: Boolean(service.custom || service.price <= 0), industry: service.industry || "" }; });
    const order: PreviewOrder = { id, syncState: "pending", receiptNo: "REQ-" + createdAt.slice(0, 10).replaceAll("-", "") + "-" + id.slice(-5), serviceId: selectedServices[0].id, serviceName: selectedServices.map(service => service.name).join(" + "), serviceItems: pricedItems, quoteRequired: selectedServices.some(service => Boolean(service.custom || service.price <= 0)), price: Math.max(0, servicesTotal - discountAmount), requestedPrice: Math.max(0, servicesTotal - discountAmount), ...(discountAmount ? { originalPrice: servicesTotal, discountAmount, discountCode: claim!.code } : {}), dueDate, customerName: customerName.trim(), email: email.trim(), whatsapp: whatsapp.trim(), notificationOptIn, brief: brief.trim(), status: "New request", createdAt, paymentStatus: "Unpaid", paidAmount: 0 };
    try {
      order.customerId = customer.uid;
      order.email = customerEmail;
      void setDoc(doc(getProspecDb(), "prospecCustomers", customer.uid), { uid: customer.uid, name: customerName.trim(), email: customerEmail, phone: whatsapp.trim(), updatedAt: createdAt }, { merge: true }).catch(() => { /* the enquiry remains the primary customer record */ });
      const { id: _localId, syncState: _syncState, ...enquiryRecord } = order;
      void setDoc(doc(getProspecDb(), "prospecEnquiries", id), { ...enquiryRecord, customerId: customer.uid, messages: [] }, { merge: false }).catch(() => {
        setCloudSyncStatus("error");
        setData(current => ({ ...current, orders: current.orders.map(item => item.id === id ? { ...item, syncState: "failed" } : item) }));
        setNotice("Your request is still saved on this device, but the shared database rejected the sync. Check your connection and retry.");
      });
      setCloudSyncStatus(navigator.onLine ? "connecting" : "offline");
    } catch {
      setNotice("Your customer session could not be established. Please reconnect and try again; your request has not been submitted.");
      return;
    }
    if (!commitData(current => ({ ...current, orders: [order, ...current.orders], discountClaims: claim ? (current.discountClaims || []).map(item => item.id === claim.id ? { ...item, status: "Redeemed" as const } : item) : current.discountClaims, events: [{ id: "EV-"+Date.now().toString(36), kind: "request", label: "Customer request received · "+order.serviceName, at: new Date().toISOString() }, ...(current.events || [])] }), navigator.onLine ? "Request saved. Waiting for Prospec's shared database to confirm it. No payment was taken." : "Request saved on this device and queued to sync when you reconnect. No payment was taken.")) return;
    recordJourneyEvent("request_submitted", { screen: "customer-account", serviceId: order.serviceId, serviceName: order.serviceName, orderId: order.id });
    setView("account"); setOrderFormOpen(false); setSelected(null); setSelectedServiceIds([]); setCustomSelections([]); setCatalogueQuery(""); setPromoCode("");
    try { window.localStorage.removeItem(getStorageKey(CUSTOMER_SELECTION_KEY)); } catch { /* selection state is already cleared in memory */ }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  async function retryCustomerOrder(order: WorkspaceOrder) {
    if (!navigator.onLine || order.syncState !== "failed") return;
    try {
      const customer = await ensureCustomerAuth();
      if (!order.customerId || customer.uid !== order.customerId) throw new Error("This request belongs to a different customer session.");
      setData(current => ({ ...current, orders: current.orders.map(item => item.id === order.id ? { ...item, syncState: "pending" } : item) }));
      setCloudSyncStatus("connecting");
      const { id: _localId, syncState: _syncState, ...record } = order;
      await setDoc(doc(getProspecDb(), "prospecEnquiries", order.id), { ...record, customerId: customer.uid, messages: order.messages || [] }, { merge: false });
      setNotice("Retry accepted. Waiting for Prospec's shared database to confirm the request.");
    } catch {
      setData(current => ({ ...current, orders: current.orders.map(item => item.id === order.id ? { ...item, syncState: "failed" } : item) }));
      setCloudSyncStatus("error");
      setNotice("The request could not sync. It remains saved on this device; check your connection and try again.");
    }
  }
  function buildAdminHubHandoffUrl() {
    const preview = { businessName: businessName.trim() || "Prospec Group", currency: businessCurrency, brandColors: brandColors.slice(0, 3), services: activeServices.slice(0, 8).map(service => ({ name: service.name, industry: service.industry || "", price: service.price, description: service.description || "" })), journey: [...previewJourney, ...(data.orders.length && !previewJourney.includes("Customer request submitted") ? ["Customer request submitted"] : []), ...(data.discountClaims?.length && !previewJourney.includes("Racing discount earned") ? ["Racing discount earned"] : [])] };
    const params = new URLSearchParams({ source: "iteration13", preview: JSON.stringify(preview) });
    return "https://www.adminhub-global.com/?" + params.toString();
  }
  function revealStoreEditor(selector: string) {
    const editor = document.querySelector(selector);
    if (editor instanceof HTMLDetailsElement) editor.open = true;
    window.requestAnimationFrame(() => document.querySelector(selector)?.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" }));
  }
  function startEdit(service: Service) {
    serviceEditorPendingResetRef.current = false;
    setEditingId(service.id); setServiceName(service.name); setServiceIndustry(service.industry || ""); setServicePrice(String(service.price)); setServiceDescription(service.description); setServiceMedia(service.media); setServiceMediaType(service.mediaType); setServiceActive(service.active);
    revealStoreEditor("#admin-service-editor");
  }
  function saveService(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const price = Number(servicePrice);
    if (!serviceName.trim() || !Number.isFinite(price) || price < 0) { setNotice("Enter a product / service name and a valid price."); return; }
    if (serviceMediaUploading) { setNotice("Wait for the media upload to finish before saving the product / service."); return; }
    if (serviceMedia.trim()) { try { const parsedMedia = new URL(serviceMedia.trim()); if (parsedMedia.protocol !== "https:" && parsedMedia.protocol !== "http:") throw new Error("Unsupported protocol"); } catch { setNotice("Enter a valid http:// or https:// media URL, or upload the file first."); return; } }
    const service: Service = { id: editingId || "service-" + Date.now().toString(36), name: serviceName.trim(), industry: serviceIndustry.trim(), price, description: serviceDescription.trim(), media: serviceMedia.trim(), mediaType: serviceMediaType, active: serviceActive };
    const previous = editingId ? data.services.find(item => item.id === editingId) : undefined;
    const mediaChanged = Boolean(previous && previous.media !== service.media);
    const activity = mediaChanged
      ? `${service.mediaType === "video" ? "Product video" : "Product image"} ${service.media ? "changed" : "removed"} · ${service.name}`
      : editingId ? `Product / service updated · ${service.name}` : `Product / service added · ${service.name}`;
    if (!commitData(current => ({ ...current, services: editingId ? current.services.map(item => item.id === editingId ? service : item) : [...current.services, service] }), activity)) return;
    if (ownerCloudReady) {
      serviceEditorPendingResetRef.current = true;
      setStoreSaveFeedback({ tone: "saving", message: "Saved on this device. Confirming the shared Store update…" });
    } else {
      setStoreSaveFeedback({ tone: "local", message: "Saved on this device only. The shared Store is not connected, so customers will not see this change yet." });
      resetServiceForm();
    }
  }
  function resetServiceForm() { serviceEditorPendingResetRef.current = false; setEditingId(null); setServiceName(""); setServiceIndustry(selectedDivision === "All" ? "" : selectedDivision); setServicePrice("100"); setServiceDescription(""); setServiceMedia(""); setServiceMediaType("image"); setServiceActive(true); const editor = document.getElementById("admin-service-editor"); if (editor instanceof HTMLDetailsElement) editor.open = false; }
  function updateOrder(id: string, status: string) {
    const order = data.orders.find(item => item.id === id); const now = new Date().toISOString();
    const changed = order && order.status !== status;
    const saved = commitData(current => ({ ...current, orders: current.orders.map(item => item.id === id ? { ...item, status, statusUpdatedAt: now, ...(status === "Completed" ? { completedAt: now } : {}) } : item), events: [{ id: "EV-"+Date.now().toString(36), kind: status === "Completed" ? "completed" : "request", label: (order?.serviceName || "Job")+" moved to "+status, at: now, test: order?.isTest }, ...(current.events || [])] }), order ? `${order.serviceName} status changed to ${status}. Saved on this device.` : "Request status saved on this device.");
    if (saved && changed) recordJourneyEvent("owner_status_updated", { screen: "briefcase-work", serviceId: order!.serviceId, serviceName: order!.serviceName, orderId: id });
  }
  function recordPreviewPayment(id: string, amount: number) {
    const order = data.orders.find(item => item.id === id);
    if (!order) return;
    const alreadyPaid = Math.max(0, order.paidAmount || 0);
    const outstanding = Math.max(0, order.price - alreadyPaid);
    const payment = Math.round(amount * 100) / 100;
    if (!Number.isFinite(payment) || payment <= 0) { setNotice("Enter a payment amount greater than zero."); return; }
    if (outstanding <= 0) { setNotice("This request is already fully paid in the local preview."); return; }
    if (payment > outstanding) { setNotice("The payment cannot exceed the remaining balance of " + money(outstanding) + "."); return; }
    const now = new Date().toISOString();
    const paidAmount = Math.min(order.price, alreadyPaid + payment);
    const paymentStatus = paidAmount >= order.price ? (ownerCloudReady ? "Paid" as const : "Paid (preview)" as const) : (ownerCloudReady ? "Partially paid" as const : "Partially paid (preview)" as const);
    const receiptNo = (ownerCloudReady ? "MANUAL-" : "PREVIEW-") + now.slice(0, 10).replaceAll("-", "") + "-" + id.slice(-5).toUpperCase() + "-" + String((order.paymentRecords || []).length + 1).padStart(2, "0");
    const paymentRecord: PaymentRecord = { id: "PAY-" + now.replace(/[^0-9]/g, "").slice(0, 17) + "-" + id.slice(-4), amount: payment, recordedAt: now, receiptNo };
    if (commitData(current => ({
      ...current,
      orders: current.orders.map(item => item.id === id ? { ...item, paymentStatus, paidAmount, paidAt: now, receiptNo, paymentRecords: [...(item.paymentRecords || []), paymentRecord] } : item),
      events: [{ id: "EV-" + Date.now().toString(36), kind: "payment", label: (ownerCloudReady ? "Manual payment recorded · " : "Preview payment recorded · ") + money(payment) + " · " + order.serviceName, at: now, test: order.isTest }, ...(current.events || [])]
    }), money(payment) + (ownerCloudReady ? " recorded in the shared workspace as an owner acknowledgement. Verify it against the actual payment source. Remaining balance: " : " recorded in this browser preview only. No money moved. Remaining balance: ") + money(Math.max(0, order.price - paidAmount)) + ".")) {
      setPaymentDrafts(current => ({ ...current, [id]: "" }));
    }
  }

  function sendCustomQuote(id: string) {
    const order = data.orders.find(item => item.id === id);
    if (!order) return;
    const amount = Math.round(Number(quoteDrafts[id]) * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) { setNotice("Enter a quote total greater than zero."); return; }
    const now = new Date().toISOString();
    const message: AccountMessage = { id: "MSG-" + Date.now().toString(36), from: "studio", text: "Your quote is ready: " + money(amount) + " total for this request. This is a proposed amount, not a booking confirmation or payment request.", createdAt: now };
    if (commitData(current => ({ ...current, orders: current.orders.map(item => item.id === id ? { ...item, requestedPrice: Number.isFinite(item.requestedPrice) ? item.requestedPrice : item.price, price: amount, quotedPrice: amount, quoteRequired: false, status: "Reviewing", statusUpdatedAt: now, messages: [...(item.messages || []), message] } : item), events: [{ id: "EV-" + Date.now().toString(36), kind: "request", label: "Custom product / service quote sent · " + order.serviceName, at: now }, ...(current.events || [])] }), "Quote sent to the customer's local Account. No payment was taken.")) {
      setQuoteDrafts(current => ({ ...current, [id]: "" }));
    }
  }

  function assignPromoReward() {
    const normalized = promoAssignEmail.trim().toLowerCase();
    if (!normalized || !normalized.includes("@")) { setNotice("Enter a valid customer email for this promotion."); return; }
    const existing = (data.discountClaims || []).find(item => item.email.toLowerCase() === normalized && item.status === "Available");
    if (existing) { setNotice("This customer already has an unused discount code: " + existing.code); return; }
    const code = "PROMO-" + Math.random().toString(36).slice(2,7).toUpperCase();
    const claim: DiscountClaim = { id: "DISC-" + Date.now().toString(36), email: normalized, code, amount: data.discountAmount ?? 0, lapTime: 0, createdAt: new Date().toISOString(), status: "Available" };
    if (commitData(current => ({ ...current, discountClaims: [claim, ...(current.discountClaims || [])], events: [{ id: "EV-" + Date.now().toString(36), kind: "reward", label: "Promotional discount assigned · " + money(claim.amount), at: new Date().toISOString() }, ...(current.events || [])] }), "Promotional discount assigned to " + normalized + ": " + code)) setPromoAssignEmail("");
  }
  function replyToOrder(id: string) {
    const text = (adminReplyDrafts[id] || "").trim();
    if (!text) { setNotice("Write a reply before sending it."); return; }
    const message: AccountMessage = { id: "MSG-" + Date.now().toString(36), from: "studio", text, createdAt: new Date().toISOString() };
    if (commitData(current => ({ ...current, orders: current.orders.map(order => order.id === id ? { ...order, messages: [...(order.messages || []), message] } : order) }), "Studio reply saved to this browser's preview thread.")) setAdminReplyDrafts(current => ({ ...current, [id]: "" }));
  }

    const namedSavedBusiness = savedBusinessOptions.find(option => option.name.trim() && !/^your business$/i.test(option.name.trim()));
  const savedBusinessName = namedSavedBusiness?.name.trim() || (businessName.trim() && !/^your business$/i.test(businessName.trim()) ? businessName.trim() : "Prospec Group");
  const setupChecklist = [
    { label: "Business name", complete: Boolean(businessName.trim()) },
    { label: "Pricing currency", complete: supportedCurrencies.includes(businessCurrency as typeof supportedCurrencies[number]) },
    { label: "Brand colours", complete: brandColors.length >= 1 && brandColors.length <= 3 },
    { label: "First customer offer", complete: Boolean(serviceName.trim() && serviceIndustry.trim() && servicePrice.trim() && Number.isFinite(Number(servicePrice)) && Number(servicePrice) >= 0) },
  ];
  const setupCompletedCount = setupChecklist.filter(item => item.complete).length;
  const setupReady = setupCompletedCount === setupChecklist.length;
  const noticeIsError = /^(choose|add |enter |the browser|local preview storage|could not save)|could not|did not|rejected|mismatch|failed|denied|invalid|cannot|not confirmed|not available|wait for|enter a valid|choose at least|choose today|choose a future|add your|complete your|unsupported|not accepted|not connected|not be confirmed/i.test(notice);
return <main className="servicePreview serviceDemo" style={{ "--studio-accent": themeColor, "--studio-accent-secondary": secondaryColor, "--studio-accent-highlight": highlightColor, "--studio-accent-ink": accentInk(themeColor), "--studio-accent-text": accentText(themeColor) } as React.CSSProperties}>
    {!identityReady || !ready || !businessNameReady ? <section className="sd-identity-loading" aria-live="polite">Getting Prospec ready for you…</section> : !identityComplete ? <section className="sd-identity-onboarding">
      <div className="sd-identity-onboarding-top"><span>PROSPEC / BUSINESS OS</span><span>{identityEditing ? "BUSINESS IDENTITY" : "SETUP · STORE · ACCOUNT · BRIEFCASE"}</span></div>
      {!setupPathChosen && !identityEditing ? <section className="sd-identity-entry" aria-labelledby="sd-identity-entry-title">
        <span className="sd-kicker">YOUR BUSINESS · ONE CONNECTED SYSTEM</span>
        <h1 id="sd-identity-entry-title">Your business. <em>Your choice.</em></h1>
        <p>Create a new business, or use a previous business saved on this device. Choosing a new setup will not replace the previous one until you confirm that action.</p>
        <div className="sd-identity-entry-actions">
          {sharedExample && <article className="sd-identity-entry-card is-primary"><span className="sd-identity-entry-number">01</span><div><h2>Return to {sharedExample.businessName}</h2><p>Reopen the same shared business example, including its catalogue, announcement and linked images. Your changes remain in your browser.</p></div><button type="button" onClick={loadSharedBusinessExample}>Open this example <span aria-hidden="true">↗</span></button></article>}
          <article className={"sd-identity-entry-card" + (sharedExample ? "" : " is-primary")}><span className="sd-identity-entry-number">{sharedExample ? "02" : "01"}</span><div><h2>Create a new business</h2><p>Set up a separate business name, first offer and brand. Your previous business is not changed unless you explicitly replace it. The shared example remains unchanged.</p></div><button type="button" onClick={sharedExample ? beginOwnBusinessFromSharedExample : beginBusinessSetup}>Create a business <span aria-hidden="true">↗</span></button></article>
          {hasPreviousSetup && <article className="sd-identity-entry-card"><span className="sd-identity-entry-number">02</span><div><h2>Use previous business</h2><p className="sd-identity-saved-name">Continue with {savedBusinessName}</p><p>Reopen {savedBusinessName} and continue working on its Store, customer Account and owner Briefcase.</p></div><button type="button" className="sd-identity-entry-continue" onClick={continueYourBusiness}>Continue {savedBusinessName} <span aria-hidden="true">↗</span></button></article>}
          {showPreviousBusinessPicker && <div className="sd-identity-entry-card sd-identity-saved-business-list"><h2>Choose a saved business</h2><p>These business records were found in this browser. Choose the one you want to reopen.</p>{savedBusinessOptions.map(option => <button type="button" className="sd-identity-entry-continue" key={option.suffix || "default"} onClick={() => openSavedBusinessWorkspace(option.suffix)}>{option.name} · {option.serviceCount} services · {option.customerCount} customer records ↗</button>)}</div>}
        </div>
      </section> : <>
      <section className="sd-identity-progress" aria-label={`Setup progress: ${setupCompletedCount} of 4 complete`}>
        <div className="sd-identity-progress-heading"><div><span>YOUR SETUP</span><strong>{setupCompletedCount} <small>of 4 ready</small></strong></div><p>{setupReady ? "Your business is ready to be created." : "Complete the essentials to open your Business OS."}</p></div>
        <div className="sd-identity-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={4} aria-valuenow={setupCompletedCount} aria-label="Setup essentials completed">{setupChecklist.map(item => <span key={item.label} className={item.complete ? "is-complete" : ""} />)}</div>
        <div className="sd-identity-progress-items">{setupChecklist.map((item,index) => <span key={item.label} className={item.complete ? "is-complete" : ""}><i aria-hidden="true">{item.complete ? "✓" : index+1}</i>{item.label}</span>)}</div>
      </section>
      <div className="sd-identity-onboarding-layout">
        <div className="sd-identity-onboarding-copy">
          <h1><span>{businessName.trim() || "Prospec Group"}</span> <em>at work.</em></h1>
          <section className="sd-identity-setup-step sd-identity-identity-step" aria-labelledby="sd-identity-step-title">
            <div className="sd-identity-step-heading"><span>01 / BUSINESS IDENTITY</span><strong id="sd-identity-step-title">Make it yours</strong></div>
            <label className="sd-identity-name-label">Business name
              <input value={businessName} onChange={event => setBusinessName(event.target.value.slice(0, 48))} maxLength={48} autoComplete="organization" placeholder="Example: Metsi Wellness" />
            </label>
            <small className="sd-identity-helper">This name appears across your Store, Account and Briefcase.</small>
            <section className="sd-identity-currency" aria-labelledby="sd-business-currency-title">
              <div className="sd-identity-currency-heading"><div><span>PRICING CURRENCY</span><strong id="sd-business-currency-title">Which currency do you use?</strong></div><small>For prices and records</small></div>
              <div className="sd-identity-currency-options" role="group" aria-labelledby="sd-business-currency-title">{currencyOptions.map(currency => <button key={currency.code} type="button" disabled={businessCurrency !== currency.code && (data.orders.length > 0 || data.services.some(service => Number.isFinite(service.price) && service.price > 0))} className={businessCurrency === currency.code ? "is-selected" : ""} aria-pressed={businessCurrency === currency.code} onClick={() => updateBusinessCurrency(currency.code)}><span className="sd-identity-currency-flag" aria-hidden="true">{currency.flag}</span><span className="sd-identity-currency-details"><strong>{currency.name}</strong><small>{currency.code}</small></span><b className="sd-identity-currency-symbol">{currency.symbol}</b><span className="sd-identity-currency-check" aria-hidden="true">{businessCurrency === currency.code ? "✓" : ""}</span></button>)}</div>
              <p>Prices display in {businessCurrency}; no exchange-rate conversion is applied.</p>
            </section>
            <div className="sd-identity-palette">
              <div><strong>Brand colours</strong><span>{brandColors.length} selected · up to 3</span></div>
              <div className="sd-identity-swatches">{brandColorOptions.map(option => <button key={option.color} type="button" className={brandColors.includes(option.color) ? "is-selected" : ""} style={{ "--swatch": option.color } as React.CSSProperties} aria-label={option.label} aria-pressed={brandColors.includes(option.color)} onClick={() => toggleBrandColor(option.color)}><span>{brandColors.includes(option.color) ? "✓" : "+"}</span><small>{option.label}</small></button>)}</div>
              <label className="sd-custom-colour">Custom colour <input aria-label="Choose a custom brand colour" type="color" value={customBrandColor} onChange={event => setCustomBrandColor(event.target.value)} /><button type="button" onClick={addCustomBrandColor}>{brandColors.includes(customBrandColor) ? "Already selected" : brandColors.length === 3 ? "Replace highlight" : "Add colour"}</button></label>
            </div>
          </section>
          <section className="sd-identity-first-service sd-identity-offer-setup" aria-labelledby="sd-first-service-title">
            <div className="sd-identity-step-heading"><span>02 / FIRST CUSTOMER OFFER</span><strong id="sd-first-service-title">Add one product or service</strong><p>Give customers one clear offer to start with.</p></div>
            <div className="sd-identity-service-required-fields">
              <label className="sd-identity-field-name">Product / service name<input value={serviceName} onChange={event => setServiceName(event.target.value)} maxLength={64} required placeholder="e.g. Website design, Consultation, Haircut" /></label>
              <label className="sd-identity-field-industry">Industry / line of business<input value={serviceIndustry} onChange={event => setServiceIndustry(event.target.value)} maxLength={48} required placeholder="e.g. Beauty & wellness, automotive, retail" /></label>
              <label className="sd-identity-field-price">Price ({businessCurrency})<input type="number" min="0" step="0.01" value={servicePrice} onChange={event => setServicePrice(event.target.value)} required /></label>
            </div>
            <details className="sd-identity-optional-details">
              <summary><span>Add description or media</span><small>{serviceDescription.trim() || serviceMedia ? "Details added" : "Optional"}</small></summary>
              <div className="sd-identity-service-fields">
                <label>Description <span className="sd-identity-optional">Optional</span><textarea rows={3} maxLength={220} value={serviceDescription} onChange={event => setServiceDescription(event.target.value)} placeholder="Explain what the customer receives." /></label>
                <ServiceMediaPicker value={serviceMedia} type={serviceMediaType} allowVideo={true} online={online} onChange={(url, type) => { setServiceMedia(url); setServiceMediaType(type); }} onUploadingChange={setServiceMediaUploading} />
                <p className="sd-identity-placeholder-note">Add a photo or short video if you have one. A branded placeholder is used otherwise.</p>
              </div>
            </details>
          </section>
          <section className="sd-identity-first-service sd-identity-announcement-setup" aria-labelledby="sd-first-announcement-title">
            <details className="sd-identity-optional-details sd-identity-announcement-details">
              <summary><span id="sd-first-announcement-title">03 / Add an announcement</span><small>{announcementDraft.trim() || announcementImageDraft ? "Announcement added" : "Optional · Store banner"}</small></summary>
              <p className="sd-identity-announcement-hint">Share a launch offer, promotion or important business notice.</p>
              <div className="sd-identity-service-fields">
                <label>Announcement <span className="sd-identity-optional">Optional</span><textarea rows={3} maxLength={180} value={announcementDraft} onChange={event => setAnnouncementDraft(event.target.value)} placeholder="What would you like customers to know?" /></label>
                <AnnouncementImagePicker value={announcementImageDraft} online={online} onChange={setAnnouncementImageDraft} onUploadingChange={setAnnouncementImageUploading} />
              </div>
            </details>
          </section>
          <div className="sd-identity-submit-area">
            <button type="button" className="sd-identity-continue" onClick={() => completeBusinessIdentity()} disabled={!ready || !setupReady || serviceMediaUploading || announcementImageUploading}>{serviceMediaUploading ? "Uploading product / service media…" : announcementImageUploading ? "Uploading announcement thumbnail…" : identityEditing ? "Save business setup" : "Create my Business OS"} <span>↗</span></button>
            <p className="sd-identity-submit-guidance" aria-live="polite">{setupReady ? "All four essentials are ready. Your Store, Account and Briefcase will share this identity." : `Complete ${4-setupCompletedCount} more ${4-setupCompletedCount===1?"item":"items"} to continue.`}</p>
            <p className="sd-identity-local-note">Your setup is saved automatically in this browser. It does not sync across devices.</p>
          </div>{identityEditing && <button type="button" className="sd-small-button" onClick={() => { setIdentityEditing(false); setIdentityServiceId(null); setIdentityComplete(true); }}>Cancel editing</button>}
        </div>

      </div>
      </>}
    {pendingConfirm?.kind === "overwrite-business" && <div className="sd-confirm-backdrop" onClick={() => setPendingConfirm(null)}><section className="sd-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="sd-onboarding-overwrite-title" aria-describedby="sd-onboarding-overwrite-description" onClick={event => event.stopPropagation()}><span className="sd-kicker">CONFIRM ACTION</span><h2 id="sd-onboarding-overwrite-title">Replace the saved business?</h2><p id="sd-onboarding-overwrite-description">This replaces the current business name, colours, currency and products / services. Its saved customer requests, messages and owner notes on this device will also be cleared. This cannot be undone.</p><div className="sd-confirm-actions"><button type="button" className="sd-button sd-outline" autoFocus onClick={() => setPendingConfirm(null)}>Keep existing setup</button><button type="button" className="sd-button sd-primary" onClick={() => { setPendingConfirm(null); completeBusinessIdentity(true); }}>Replace and create</button></div></section></div>}</section> : <>
    <div className="sd-topline"><div className="sd-wrap"><details className="sd-connect-details"><summary className={(online ? "sd-connect" : "sd-connect is-offline") + (offlineShellReady ? " is-offline-ready" : "")} aria-label={offlineShellReady ? "Offline access ready on this device. Currently " + (online ? "online" : "offline") + "; open details" : online ? "Connected to Prospec cloud; open details" : "Offline sync; open details"}><i />{offlineShellReady ? "Offline ready" : online ? "Prospec cloud" : "Offline · sync queued"}<span className="sd-connect-chevron" aria-hidden="true">⌄</span></summary><div className="sd-connect-popover"><strong>{offlineShellReady ? "Offline copy ready on this device. You are currently " + (online ? "online." : "offline.") : "Your Prospec workspace is online."}</strong><span>{offlineShellReady ? "The Store is saved on this device for reopening without internet. This label describes offline preparation, not your current connection." : "Customer requests and messages are saved to the shared Prospec workspace when you are connected."}</span><span>Requests and messages you send while offline are saved on this device and sent when your connection returns. File uploads need internet.</span></div></details></div></div>
    <header className="sd-header"><div className="sd-wrap sd-nav"><button className="sd-brand" onClick={() => { setView("shop"); setNotice(""); window.scrollTo({top:0,behavior:"smooth"}); }} aria-label="Back to Store"><img className="prospec-header-wordmark" src="/ProspecLogo.png" alt="Prospec Group" /></button><nav className="prospec-primary-nav" aria-label="Account"><button type="button" className={view === "account" ? "is-active" : ""} aria-label={`Account, ${data.orders.length} requests`} title="Account" aria-current={view === "account" ? "page" : undefined} onClick={() => { recordPreviewJourney("Customer account opened"); recordActivity("account", "Customer account opened"); setView("account"); setNotice(""); }}><svg className="prospec-account-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M5 20c.7-3.4 3.1-5.2 7-5.2s6.3 1.8 7 5.2"/></svg><span className="sd-count">{data.orders.length}</span></button></nav>
</div></header>

    {view !== "login" && <ServiceGuide
      view={view === "admin" ? "admin" : view === "account" ? "account" : "shop"}
      screen={view === "admin" ? `briefcase-${adminTab}` : view === "account" ? (orderFormOpen ? "request-form" : "customer-account") : "store"}
      onTrack={(event, details) => recordJourneyEvent(event, { ...details, source: "guide" })}
      services={activeServices}
      requestCount={data.orders.length}
      onChooseService={(service) => { setSelectedServiceIds([service.id]); setSelected(service.id); setOrderFormOpen(true); setView("account"); window.setTimeout(() => document.getElementById("service-order")?.scrollIntoView({ behavior: "smooth", block: "start" }), 100); }}
      onOpenAccount={() => { setView("account"); setNotice(""); }}
      onOpenAdmin={openAdminGuide}
      onOpenStorefront={() => { setView("shop"); setNotice(""); }}
    />}


    {view === "shop" && <>
      <section className="sd-services sd-wrap sd-digital-store sd-store-collection prospec-storefront" id="services">
        <div className="prospec-catalogue-heading" id="prospec-catalogue">
          <div className="prospec-catalogue-copy">
            <span className="prospec-eyebrow">THE PROSPEC STORE · BOTSWANA</span>
          </div>
          <StorefrontMedia items={data.storefrontMedia || []} />
           <aside className="prospec-store-signature" aria-label="Prospec Group divisions">
            <span>{(data.storefrontBrand || defaultStorefrontBrand).heading}</span>
            <strong>{(data.storefrontBrand || defaultStorefrontBrand).tagline}</strong>
            <div>{(data.storefrontBrand || defaultStorefrontBrand).divisions.split("·").map((division, index) => <span key={index}>{division.trim()}</span>)}</div>
            <small>{(data.storefrontBrand || defaultStorefrontBrand).descriptor}</small>
          </aside>
        </div>
        <div className="prospec-store-tools">
          <div className="prospec-store-tools-top">
            <span className="prospec-catalogue-count" aria-live="polite">{visibleServices.length} of {activeServices.length} offerings</span>
            
          </div>
          <label className="prospec-store-search"><span aria-hidden="true">⌕</span><input type="search" value={storeSearch} onChange={event=>setStoreSearch(event.target.value)} placeholder="Search products and services" aria-label="Search products and services"/>{storeSearch&&<button type="button" onClick={()=>setStoreSearch("")} aria-label="Clear search">×</button>}</label>
          <div className="prospec-division-filters" role="group" aria-label="Filter catalogue by department">
            <button type="button" aria-pressed={catalogueDivision==="All"} onClick={()=>setCatalogueDivision("All")}>Everything</button>
            {prospecDivisions.map(item=><button key={item.name} type="button" aria-pressed={catalogueDivision===item.name} onClick={()=>setCatalogueDivision(item.name)}><span className="prospec-division-filter-icon" aria-hidden="true">{item.icon==="megaphone"?<Megaphone size={15}/>:item.icon==="package-search"?<PackageSearch size={15}/>:item.icon==="contact-round"?<ContactRound size={15}/>:<Printer size={15}/>}</span><span>{item.publicLabel}</span></button>)}
          </div>
        </div>
        <div className="sd-storefront-bar prospec-store-status">
          <div className="sd-storefront-title"><div><span className="sd-kicker">A CLEAR NEXT STEP</span><p className="prospec-next-step-copy">Browse what we offer. Choose what you need. Track your enquiry in My Account.</p><StoreAnnouncementSlot active={announcementIsActive && Boolean(data.announcement.trim() || data.announcementImage)} message={data.announcement} image={data.announcementImage}/></div></div>
          <div className="sd-storefront-signals"><span className={"sd-store-availability is-"+(data.availability || "available")}><i aria-hidden="true"/>{data.availability==="limited"?"Limited availability":data.availability==="unavailable"?"Temporarily unavailable":"Taking requests"}</span></div>
        </div>
        <div className={"sd-service-grid sd-store-grid prospec-product-grid "+(visibleServices.length===1?"has-featured-item":visibleServices.length>4?"has-catalogue":"has-small-catalogue")}>
          {visibleServices.length ? visibleServices.map((service,index)=><article className="sd-service-card sd-store-card prospec-product-card" key={service.id}>
            <div className={"sd-service-media sd-media-"+(index%4)+(service.mediaType==="video"?" is-video":"")}>
              {!service.media&&<><img className="prospec-placeholder-photo" src={prospecPlaceholderFor(service)} alt="" loading="lazy"/><span className="prospec-image-note">Illustrative image</span></>}
              {service.media&&service.mediaType==="video"?<StoreVideoPreview src={service.media}/>:service.media?<StoreMediaImage src={service.media} alt={service.name+" preview"}/>:null}
              {service.media&&service.mediaType==="video"&&<span className="sd-service-media-badge">VIDEO PREVIEW</span>}
            </div>
            <div className="sd-service-info">
              {service.industry&&<div className="sd-service-meta"><span>{service.industry}</span></div>}
              <div className="sd-service-title"><h3 title={service.name}>{service.name}</h3>{(() => { const special = currentSpecialFor(service.id); return special ? <strong className="prospec-special-prices"><del>{catalogueMoney(special.regularPrice)}</del><b>{catalogueMoney(special.specialPrice)}</b></strong> : <strong>{service.custom||service.price<=0?"Quote on request":catalogueMoney(service.price)}</strong>; })()}</div>{(() => { const special = currentSpecialFor(service.id); return special ? <div className="prospec-special-badge"><b>SPECIAL</b><span>Save {catalogueMoney(special.regularPrice-special.specialPrice)} · {Math.round((special.regularPrice-special.specialPrice)/special.regularPrice*100)}% off</span>{(special.startAt||special.endAt)&&<small>{special.startAt?"From "+new Date(special.startAt).toLocaleDateString("en-BW",{timeZone:"Africa/Gaborone",day:"numeric",month:"short",year:"numeric"}):""}{special.startAt&&special.endAt?" · ":""}{special.endAt?<>Until {new Date(special.endAt).toLocaleDateString("en-BW",{timeZone:"Africa/Gaborone",day:"numeric",month:"short",year:"numeric"})} · <SpecialCountdown endAt={special.endAt}/></>:""}</small>}</div> : null; })()}
              <p>{service.description}</p>
              <button className="sd-order-button" onClick={()=>beginOrder(service)}>Request this item <span aria-hidden="true">↗</span></button>
            </div>
          </article>) : <div className="sd-store-empty"><span aria-hidden="true">⌕</span><strong>No matches just yet.</strong><p>Try another search or choose a different department.</p><button type="button" onClick={()=>{setStoreSearch("");setCatalogueDivision("All");}}>Show all offerings</button></div>}
        </div>
      </section>
      <section className="prospec-contact prospec-contact-refined sd-wrap" aria-labelledby="prospec-contact-title">
        <div><span className="prospec-eyebrow">YOUR NEXT MOVE</span><h2 id="prospec-contact-title">Got a brief? <em>Bring it.</em></h2><p>Choose an offering or send a general request. Your Prospec Account keeps the conversation and updates together.</p><button type="button" onClick={()=>{setView("account");setNotice("Tell Prospec what you need and we’ll route your enquiry to the right division.");}}>Start your request <span aria-hidden="true">↗</span></button></div>
        <div className="prospec-contact-details"><strong>Rooted in Botswana. Ready beyond.</strong><span>Prospec Group serves customers from its Botswana base, with local and international sourcing and services.</span><strong>Home base</strong><span>Gaborone, Botswana · Serving customers locally and internationally</span></div>
      </section>
</>}

    
{view === "account" && <AccountWorkspace businessName={businessName.trim() || "Prospec Group"} currency={businessCurrency} customerUid={customerUid} orders={data.orders} discountClaims={data.discountClaims || []} receiptProfile={data.receiptProfile} accentColor={themeColor} secondaryColor={secondaryColor} highlightColor={highlightColor} availability={data.availability || "available"} onRetryOrder={retryCustomerOrder} customerName={customerName} setCustomerName={setCustomerName} email={email} whatsapp={whatsapp} setWhatsapp={setWhatsapp} setEmail={setEmail} online={online} syncStatus={cloudSyncStatus} announcement={data.announcement} announcementActive={announcementIsActive} specials={(data.specials || []).filter(special => { const offering = data.services.find(service => service.id === special.serviceId); return Boolean(offering?.active && (special.status === "Published" || special.status === "Scheduled") && (!special.startAt || Date.parse(special.startAt) <= specialClock) && (!special.endAt || Date.parse(special.endAt) >= specialClock)); }).map(special => ({ ...special, serviceName: data.services.find(service => service.id === special.serviceId)?.name || "Offering" }))} onNewRequest={openRequestForm} onBrowse={() => { setOrderFormOpen(false); setView("shop"); setNotice(""); }} onUpdateOrder={(orderId, update, message) => { commitData(current => ({ ...current, orders: current.orders.map(order => order.id === orderId ? update(order) : order) }), message); }} selectedServices={selectedPricing.map(({service,special,price,regularPrice})=>({id:service.id,name:service.name,price,custom:Boolean(service.custom),...(special?{regularPrice,specialPrice:price,specialId:special.id}:{})}))} onRemoveSelected={id=>{setSelectedServiceIds(current=>current.filter(value=>value!==id));setCustomSelections(current=>current.filter(item=>item.id!==id));}} onContinueRequest={openRequestForm} requestForm={orderFormOpen && (<section className="sd-account-request-form" id="service-order" aria-labelledby="sd-request-title"><div className="sd-request-modal-head"><div><span className="sd-kicker">CUSTOMER ACCOUNT / NEW REQUEST</span><h2 id="sd-request-title">Send a request</h2><p>Your requested date is reviewed before confirmation. No payment is taken here.</p></div><button type="button" className="sd-form-close" onClick={() => setOrderFormOpen(false)} aria-label="Close request form">×</button></div><form className="sd-order-form" onSubmit={submitOrder}>
<div className="sd-request-progress" aria-label="Request steps"><span className={requestStep===1?"is-current":requestStep>1?"is-complete":""}>1 <b>Items</b></span><i/><span className={requestStep===2?"is-current":requestStep>2?"is-complete":""}>2 <b>Project</b></span><i/><span className={requestStep===3?"is-current":""}>3 <b>Contact</b></span></div>
<div hidden={requestStep!==1} className="sd-request-step" aria-label="Choose products and services"><div className="sd-form-heading"><span>REQUEST DETAILS</span><strong>{selectedServices.length?selectedServices.map(service=>service.name).join(" + "):"Choose a product / service"}</strong>{selectedServices.length>0&&<b>{selectedServices.some(service=>service.custom)?"Quote required":money(selectedRequestTotal)} <small>{selectedServices.some(service=>service.custom)?"custom item included":"estimated total"}</small></b>}</div><div className="sd-catalogue-add"><label htmlFor="customer-catalogue-search">Find a product or service</label><div><input id="customer-catalogue-search" list="customer-catalogue-options" value={catalogueQuery} onChange={event=>setCatalogueQuery(event.target.value)} placeholder="Start typing a name…" autoComplete="off"/><datalist id="customer-catalogue-options">{activeServices.map(item=><option key={item.id} value={item.name}/>)}</datalist><button type="button" onClick={addCatalogueItem}>Add item</button></div><small>Choose from the business catalogue or add a custom request item.</small></div><div className="sd-enquiry-services"><div className="sd-enquiry-services-heading"><strong>Products / services</strong><span>{selectedServices.length} selected</span></div><p>Choose what you need. Open a department to browse its offerings.</p>{Object.entries(activeServices.reduce<Record<string, Service[]>>((groups, service) => { const key = service.industry?.trim() || "Other services"; (groups[key] ||= []).push(service); return groups; }, {})).map(([group, services], index) => <details className="sd-enquiry-category" key={group} open={index===0 || services.some(service=>selectedServiceIds.includes(service.id))}><summary><span>{group}</span><b>{services.filter(service=>selectedServiceIds.includes(service.id)).length ? `${services.filter(service=>selectedServiceIds.includes(service.id)).length} selected · ` : ""}${services.length} items</b></summary><div className="sd-enquiry-category-items">{services.map(service=><label key={service.id}><input type="checkbox" checked={selectedServiceIds.includes(service.id)} onChange={event=>{const next=event.target.checked?[...selectedServiceIds,service.id]:selectedServiceIds.filter(id=>id!==service.id);setSelectedServiceIds(next);setSelected(next[0]||null);}}/><span>{service.name}</span><strong>{(() => { const special=currentSpecialFor(service.id); return special?<><del>{catalogueMoney(special.regularPrice)}</del> <b>{catalogueMoney(special.specialPrice)}</b></>:service.custom?"Quote required":catalogueMoney(service.price); })()}</strong></label>)}</div></details>)}</div>{customSelections.length>0&&<div className="sd-custom-request-items"><strong>Custom items · price to be confirmed</strong>{customSelections.map(item=><div key={item.id}><span>{item.name}</span><button type="button" onClick={()=>{setCustomSelections(current=>current.filter(value=>value.id!==item.id));setSelectedServiceIds(current=>current.filter(id=>id!==item.id));}}>Remove</button></div>)}</div>}
<div className="sd-request-step-actions"><button type="button" className="sd-button sd-outline" onClick={() => setOrderFormOpen(false)}>Cancel</button><button type="button" className="sd-button sd-primary" onClick={advanceRequestStep}>Continue to project details →</button></div>
</div>
<div hidden={requestStep!==2} className="sd-request-step" aria-label="Project details">
<label>Target date<input type="date" value={dueDate} min={localDate()} onChange={event=>setDueDate(event.target.value)}/><small>Your requested date is reviewed before confirmation.</small></label>
<label className="sd-request-brief">Project brief<textarea value={brief} onChange={event=>setBrief(event.target.value)} rows={3} placeholder="What would you like to achieve? Include sizes, quantities, destination, deadlines or anything we should know."/></label>
<div className="sd-request-step-actions"><button type="button" className="sd-button sd-outline" onClick={()=>setRequestStep(1)}>← Back to items</button><button type="button" className="sd-button sd-primary" onClick={advanceRequestStep}>Continue to contact →</button></div>
</div>
<div hidden={requestStep!==3} className="sd-request-step" aria-label="Contact details and review">
<div className="sd-form-two"><label>Your name<input value={customerName} onChange={event=>setCustomerName(event.target.value)} autoComplete="name" placeholder="Name or business"/></label><div className="sd-google-email-confirmation"><strong>Account email</strong><span>Provided securely by your Google sign-in</span><small>Connect Google above. We use the email attached to that account; you do not need to type one here.</small></div></div>
<label>WhatsApp number<input type="tel" value={whatsapp} onChange={event=>setWhatsapp(event.target.value)} autoComplete="tel" placeholder="+267 …"/></label>
{data.rewardActive && <label>Discount code <span className="sd-optional">OPTIONAL</span><input value={promoCode} onChange={event=>setPromoCode(event.target.value.toUpperCase())} placeholder="Enter a reward code" /></label>}
<label className="sd-enquiry-notifications"><input type="checkbox" checked={notificationOptIn} onChange={event=>setNotificationOptIn(event.target.checked)}/> Keep me informed about updates to this enquiry <span>In-app updates appear in your Account. Push and email notifications are not enabled yet.</span></label>
<div className="sd-request-review"><strong>Review your request</strong><p>{selectedServices.map(service=>service.name).join(" + ")}</p>{selectedPricing.map(item=><p key={item.service.id}>{item.service.name}: {item.special?<><del>{money(item.regularPrice)}</del> <b>{money(item.price)}</b> · Special saved at submission</>:item.price>0?money(item.price):"Quote on request"}</p>)}<p>Requested date: {dueDate || "Not selected"}</p><p>{customerName || "Your name"} · {whatsapp || "Your WhatsApp"} · Google account email attached at submission</p><small>Fixed catalogue prices are estimates until Prospec reviews your request. Custom items require a quote. No payment is taken here.</small></div>
<div className="sd-request-step-actions"><button type="button" className="sd-button sd-outline" onClick={()=>setRequestStep(2)}>← Back to project</button><button className="sd-button sd-primary sd-submit" type="submit">Send request <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="20" height="20" style={{ display: "block", flex: "0 0 20px", overflow: "visible" }} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12h15"/><path d="m13 5 7 7-7 7"/></svg></button></div>
<p className="sd-privacy-note">Saved to your Prospec account · no payment taken</p>
</div>
</form></section>)}>{data.rewardActive && <section className="sd-racing-promo sd-wrap" id="racing-rewards">
        <div className="sd-racing-promo-copy"><span className="sd-kicker">PLAY / EARN A LITTLE EXTRA</span><h2>Race for a little extra.</h2><p>{data.rewardDescription || "Drive for eight seconds and keep it clean to unlock a discount for your next request."}</p></div>
        <details className="sd-racing-details" onToggle={event => { if (event.currentTarget.open) recordPreviewJourney("Racing discount explored"); }}><summary><span aria-hidden="true">🏁</span><strong>8-second sprint · {money(data.discountAmount ?? 0)} OFF</strong><span className="sd-racing-open">Play now ↗</span></summary>
          <RacingWarmup embedded discountAmount={data.discountAmount ?? 0} sprintDuration={8} promoTitle={data.rewardTitle || ""} promoDescription={data.rewardDescription || "Drive for eight seconds. Keep it clean to unlock the published discount on your next request."} promoImage={data.rewardImage || ""} rewardEnabled={true} onDiscountEarned={(customerEmail, lapTime) => { const normalized = customerEmail.trim().toLowerCase(); if (!normalized || !normalized.includes("@")) { setNotice("Enter your email in the racing panel to receive a discount."); return; } const existing = (data.discountClaims || []).find(item => item.email.toLowerCase() === normalized && item.status === "Available"); if (existing) { setNotice("You already have an unused discount code in this browser account: "+existing.code); return; } const code = "RACE-"+Math.random().toString(36).slice(2,7).toUpperCase(); const claim: DiscountClaim = { id:"DISC-"+Date.now().toString(36), email:normalized, code, amount:data.discountAmount ?? 0, lapTime, createdAt:new Date().toISOString(), status:"Available" }; commitData(current=>({...current,discountClaims:[claim,...(current.discountClaims||[])],events:[{id:"EV-"+Date.now().toString(36),kind:"reward",label:"Racing discount earned · "+money(claim.amount),at:new Date().toISOString()},...(current.events||[])]}),"You earned "+money(claim.amount)+" off. Code "+code+" is saved for "+normalized+"."); }} />
        </details>
      </section>}</AccountWorkspace>}

    {view === "login" && <section className="sd-admin sd-wrap"><div className="sd-admin-panel sd-admin-login-card" style={{maxWidth:480,margin:"clamp(28px,8vh,84px) auto",padding:24}}><span className="sd-kicker">PROSPEC GROUP / PRIVATE WORKSPACE</span><h1 style={{fontSize:"clamp(1.8rem,5vw,2.5rem)",margin:"8px 0"}}>Open your <em>workspace.</em></h1><p className="sd-admin-help">Enter your owner access word for the full Briefcase, or the assigned staff access number for Growth Desk.</p><form className="sd-admin-form" onSubmit={submitAdminLogin}><label>Access number or owner word<input type="password" inputMode="numeric" autoComplete="off" value={adminPassphrase} onChange={event=>setAdminPassphrase(event.target.value)} placeholder="Enter access details" required /></label><button className="sd-button sd-primary" type="submit">{adminLocked ? "Resume my Briefcase →" : "Continue →"}</button></form><p className="sd-admin-help" style={{marginTop:12}}>Growth Desk provides access to division catalogue, images, prices and customer announcements. The owner Briefcase retains full business controls.</p><button className="sd-button sd-outline" type="button" onClick={() => { setView("shop"); setNotice(""); }}>← Back to Store</button></div></section>}

    {((view === "admin" && adminUnlocked) || (view === "growth" && growthUnlocked)) && <section className={"sd-admin sd-wrap" + (view === "growth" ? " sd-growth-workspace" : "")} data-admin-current={adminTab} data-store-section={storeSection}><div className="sd-os-heading"><div><span className="sd-kicker">PROSPEC GROUP / OWNER BRIEFCASE</span><small className="sd-owner-greeting">{ownerGreeting}</small><h1>Run Prospec. <em>One Briefcase.</em></h1><p><strong>{businessName.trim() || "Prospec Group"}</strong><span>Enquiries · Delivery · Customers · Finance</span></p></div><span className="sd-os-status" title={ownerCloudReady ? "Shared Prospec records are connected" : "This Briefcase is showing device-only preview records"}>{ownerCloudReady ? "LIVE WORKSPACE" : "LOCAL PREVIEW"}</span><div className="sd-growth-heading"><span className="sd-kicker">PROSPEC GROUP / GROWTH DESK</span><small className="sd-owner-greeting">{ownerGreeting}</small><h1>Marketing &amp; <em>Sales.</em></h1><p>Manage the customer-facing Store across all four divisions.</p><button className="sd-button sd-outline" type="button" onClick={() => { void fetch("/api/growth/session", { method: "DELETE" }); setGrowthUnlocked(false); setView("shop"); setNotice("Growth Desk signed out."); }}>Sign out</button></div></div>
<div className="sd-division-switcher" aria-label="Owner workspace division">
  <div className="sd-division-switcher-heading"><span className="sd-kicker">WORKING DIVISION</span><button type="button" className={selectedDivision === "All" ? "is-selected" : ""} aria-pressed={selectedDivision === "All"} onClick={() => setSelectedDivision("All")}>All divisions</button></div>
  <div className="sd-division-rail">{prospecDivisions.map(division => <button type="button" key={division.name} className={selectedDivision === division.name ? "is-selected" : ""} aria-pressed={selectedDivision === division.name} onClick={() => setSelectedDivision(division.name)}><strong>{division.name.toUpperCase()}</strong><span>{division.subtitle}</span></button>)}</div>
  <p className="sd-division-scope" aria-live="polite">{selectedDivision === "All" ? "Group-wide view · all client work, finance and Store catalogue" : `Showing ${divisionOrders.length} client ${divisionOrders.length === 1 ? "record" : "records"} and ${divisionServices.length} catalogue ${divisionServices.length === 1 ? "item" : "items"} for ${selectedDivision}`}</p>
</div>
{!ownerCloudReady && <section className="sd-workspace-connection-warning" role="status"><strong>{ownerCloudError ? "Your shared workspace is not connected." : "Connecting to your shared workspace…"}</strong><p>{ownerCloudError ? "This Briefcase is not connected to Prospec’s shared database. Records and changes here stay on this device only; customers and other devices cannot see them." : "Connecting your shared records. Please wait before making changes."}</p></section>}
<details className="sd-owner-shift-panel sd-owner-shift-details" data-admin-tab="today">
  <summary className="sd-owner-shift-title"><span className="sd-shift-clock" aria-hidden="true">◷</span><div><span className="sd-kicker">YOUR SHIFT</span><strong>Shift active</strong></div><span className="sd-shift-live"><i /> ACTIVE</span><span className="sd-shift-summary-hint">Manage shift</span></summary>
  <div className="sd-owner-shift-metrics"><div><small>Time on shift</small><strong>{shiftStartedAt ? new Date(Math.max(0,sessionNow-shiftStartedAt)).toISOString().slice(11,19) : "00:00:00"}</strong><span>Started {shiftStartedAt ? new Date(shiftStartedAt).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}) : "just now"}</span></div><div><small>Session expires in</small><strong>{sessionExpiresAt ? (()=>{const ms=Math.max(0,sessionExpiresAt-sessionNow);return [Math.floor(ms/3600000),Math.floor(ms%3600000/60000),Math.floor(ms%60000/1000)].map(v=>String(v).padStart(2,"0")).join(":")})() : "12:00:00"}</strong><span>Automatic expiry</span></div></div>
  <div className="sd-owner-shift-controls"><label>Maximum session (applies to this shift) <select value={sessionDurationHours} onChange={event=>setOwnerSessionDuration(Number(event.target.value))}>{[1,2,4,6,8,10,12,16,20,24].map(hours=><option key={hours} value={hours}>{hours} hours</option>)}</select></label><button type="button" className="sd-button sd-outline" onClick={()=>endOwnerShift(false)}>End shift / Sign out</button></div>
  <p>Shift counts while the Briefcase is open. It ends when you leave, after 30 minutes idle, at maximum duration or when you sign out.</p>
</details>
<section className="sd-availability-control" data-admin-tab="today" aria-label="Business availability">
  <div><span className="sd-kicker">STORE STATUS</span><strong>Customer availability</strong><small>What customers see in their account.</small></div>
  <div className="sd-availability-options">
    {([{value:"available",label:"Available",color:"#16866a"},{value:"limited",label:"Limited",color:"#b7791f"},{value:"unavailable",label:"Unavailable",color:"#c04444"}] as const).map(option=><button key={option.value} type="button" aria-pressed={(data.availability || "available")===option.value} style={{"--availability-color":option.color} as React.CSSProperties} onClick={()=>commitData(current=>({...current,availability:option.value}),"Customer availability updated.")}><i />{option.label}</button>)}
  </div>
</section>
<nav className="sd-os-nav" aria-label="Business OS sections"><button type="button" aria-pressed={adminTab==="today"} onClick={()=>setAdminTab("today")}>Overview</button><button type="button" aria-pressed={adminTab==="work"} onClick={()=>setAdminTab("work")}>Client work</button><button type="button" aria-pressed={adminTab==="money"} onClick={()=>setAdminTab("money")}>Finance</button><button type="button" aria-pressed={adminTab==="store"} onClick={()=>{setStoreSection("offerings");setAdminTab("store");}}>Store &amp; offers</button><button type="button" aria-pressed={adminTab==="notes"} onClick={()=>setAdminTab("notes")}>Notes</button><button type="button" aria-pressed={adminTab==="insights"} onClick={()=>setAdminTab("insights")}>Performance</button></nav><div className="sd-admin-head"><div><span className="sd-kicker">{adminTab === "today" ? "OVERVIEW" : adminTab === "work" ? "CLIENT WORK" : adminTab === "money" ? "FINANCE" : adminTab === "store" ? "STORE & OFFERS" : adminTab === "notes" ? "NOTES" : "PERFORMANCE"}</span><h2>{adminTab === "today" ? "Today at Prospec" : adminTab === "work" ? "Clients & delivery" : adminTab === "money" ? "Finance & records" : adminTab === "store" ? "Storefront & offers" : adminTab === "notes" ? "Working notes" : "Business performance"}</h2></div><div className="sd-admin-head-actions"><button className="sd-button sd-outline" onClick={() => setView("shop")}>View storefront ↗</button><button className="sd-button sd-outline" onClick={() => setView("account")}>Customer account ↗</button></div></div><nav className="sd-store-design-nav" data-admin-tab="store" aria-label="Jump to Store design tools"><button type="button" aria-pressed={storeSection==="identity"} onClick={()=>{setStoreSection("identity");document.getElementById("store-identity")?.scrollIntoView({behavior:"smooth",block:"start"});}}>Identity &amp; appearance</button><button type="button" aria-pressed={storeSection==="offerings"} onClick={()=>{setStoreSection("offerings");document.getElementById("admin-service-tools")?.scrollIntoView({behavior:"smooth",block:"start"});}}>Products &amp; services</button>{adminUnlocked&&<button type="button" aria-pressed={storeSection==="specials"} onClick={()=>{setStoreSection("specials");document.getElementById("admin-special-tools")?.scrollIntoView({behavior:"smooth",block:"start"});}}>Specials</button>}<button type="button" aria-pressed={storeSection==="announcement"} onClick={()=>{setStoreSection("announcement");document.getElementById("admin-announcement-tools")?.scrollIntoView({behavior:"smooth",block:"start"});}}>Announcement</button></nav><div id="store-identity" className="sd-store-design-group" data-admin-tab="store" data-store-panel="identity"><section className="sd-business-identity" aria-label="Business identity">
  <div className="sd-business-identity-fields">
    <label>Business name<input value={businessName} onChange={event => setBusinessName(event.target.value.slice(0, 48))} maxLength={48} autoComplete="organization" /></label>
    <small>Example: Metsi Wellness. Use a real or fictional name. Your Store, Account and Briefcase rebrand together instantly.</small>
    
  </div>
  <div className="sd-business-identity-preview" style={{borderColor:themeColor}}><span className="sd-kicker">LIVE BUSINESS IDENTITY</span><strong>{businessName.trim() || "Prospec Group"}</strong><small>Store · Account · Briefcase</small><button type="button" className="sd-small-button" onClick={openBusinessSetup}>Edit business setup ↗</button></div>
  {adminUnlocked && <StorefrontMedia items={data.storefrontMedia || []} editable onChange={items=>commitData(current=>({...current,storefrontMedia:items}),"Storefront presentation updated.")} />}
   {adminUnlocked && <div className="prospec-brand-editor" aria-label="Storefront brand copy editor"><div><span className="sd-kicker">PUBLIC STORE / BRAND SIGNATURE</span><strong>Edit the words customers see</strong><small>Seeded with the current Prospec wording. Changes publish to the shared Store.</small></div><label>Brand heading<input value={(data.storefrontBrand || defaultStorefrontBrand).heading} maxLength={80} onChange={event=>commitData(current=>({...current,storefrontBrand:{...(current.storefrontBrand || defaultStorefrontBrand),heading:event.target.value}}),"Storefront heading updated.")} /></label><label>Tagline<input value={(data.storefrontBrand || defaultStorefrontBrand).tagline} maxLength={120} onChange={event=>commitData(current=>({...current,storefrontBrand:{...(current.storefrontBrand || defaultStorefrontBrand),tagline:event.target.value}}),"Storefront tagline updated.")} /></label><label>Division labels<input value={(data.storefrontBrand || defaultStorefrontBrand).divisions} maxLength={180} onChange={event=>commitData(current=>({...current,storefrontBrand:{...(current.storefrontBrand || defaultStorefrontBrand),divisions:event.target.value}}),"Storefront division labels updated.")} /><small>Separate labels with ·. Internal division IDs and catalogue ownership stay unchanged.</small></label><label>Descriptor<input value={(data.storefrontBrand || defaultStorefrontBrand).descriptor} maxLength={120} onChange={event=>commitData(current=>({...current,storefrontBrand:{...(current.storefrontBrand || defaultStorefrontBrand),descriptor:event.target.value}}),"Storefront descriptor updated.")} /></label></div>}
<div className="sd-business-share"><div><span className="sd-kicker">SHARE YOUR BUSINESS EXAMPLE</span><p>Share this exact Store, Account and Briefcase setup. Visitors get their own browser-local copy; your customer records and owner notes are never included.</p></div><button type="button" className="sd-button sd-outline" onClick={shareBusinessExample}>Generate share link ↗</button>{shareLink && <label>Share link<input readOnly value={shareLink} onFocus={event=>event.currentTarget.select()} aria-label="Business example share link" /></label>}</div>
</section>
<div className="sd-theme-control sd-palette-control" data-admin-tab="store" aria-label="Business brand colours"><div><strong>Brand palette · {brandColors.length} of 3 colours</strong><small>One to three brand colours shared by Store, Account, Briefcase and receipts.</small></div><div className="sd-admin-palette-swatches">{brandColorOptions.map(option => <button key={option.color} type="button" className={brandColors.includes(option.color) ? "is-selected" : ""} style={{ "--swatch": option.color } as React.CSSProperties} aria-label={option.label} aria-pressed={brandColors.includes(option.color)} onClick={() => toggleBrandColor(option.color)}>{brandColors.includes(option.color) ? "✓" : "+"}</button>)}<label title="Choose a custom brand colour"><input type="color" value={customBrandColor} onChange={event=>setCustomBrandColor(event.target.value)} aria-label="Custom brand colour"/><button type="button" onClick={addCustomBrandColor}>Add</button></label></div></div></div><div className="sd-stats sd-pulse-metrics" id="admin-today" data-admin-tab="today">
 <article className="is-primary"><span>Enquiries received</span><strong>{divisionOrders.length}</strong><small>{ownerCloudReady ? "Shared customer records" : "Device-only preview"}</small><i aria-hidden="true">↗</i></article>
 <article><span>Needs first response</span><strong>{statusCounts["New request"] || 0}</strong><small>New customer requests</small><i aria-hidden="true">✳</i></article>
 <article><span>Open work</span><strong>{divisionOrders.filter(order => !["Completed", "Declined"].includes(order.status)).length}</strong><small>Not completed or declined</small><i aria-hidden="true">◷</i></article>
 <article><span>Payments received</span><strong>{money(paidTotal)}</strong><small>{ownerCloudReady ? "Owner-recorded amounts" : "Preview payment records"}</small><i aria-hidden="true">↗</i></article>
 </div>
 <section className="sd-admin-panel sd-today-notifications" data-admin-tab="today" aria-labelledby="sd-notifications-title"><div className="sd-panel-head"><div><span className="sd-kicker">OWNER NOTIFICATIONS</span><h3 id="sd-notifications-title">What needs your attention</h3></div><span className="sd-local-pill">{statusCounts["New request"]||0} TO REVIEW</span></div><div className="sd-notification-list">{divisionOrders.filter(order=>order.status==="New request").slice(0,5).map(order=><article key={order.id}><span className="sd-notification-dot"/><div><strong>New request · {order.customerName}</strong><small>{order.serviceName}</small></div><button type="button" onClick={()=>setAdminTab("work")}>Review →</button></article>)}{(statusCounts["New request"]||0)===0&&<p className="sd-admin-empty">All clear. New requests will appear here.</p>}</div></section><section className="sd-business-pulse" data-admin-tab="today" aria-labelledby="sd-business-pulse-title">
  <div className="sd-business-pulse-head"><div><span className="sd-kicker">{ownerCloudReady ? "REQUEST PIPELINE / SHARED WORKSPACE" : "REQUEST PIPELINE / LOCAL PREVIEW"}</span><h3 id="sd-business-pulse-title">Enquiry &amp; job pipeline</h3><p>{ownerCloudReady ? "Request status is based on the customer records in your shared Prospec workspace." : "Request status is based on preview records saved in this browser."}</p></div><span className="sd-pulse-total">{divisionOrders.length} {divisionOrders.length===1?"request":"requests"}</span></div>
  <div className="sd-status-breakdown" role="list" aria-label="Requests by status">
   {([{label:"New",key:"New request",tone:"new"},{label:"Reviewing",key:"Reviewing",tone:"review"},{label:"Accepted",key:"Accepted",tone:"accepted"},{label:"In progress",key:"In progress",tone:"progress"},{label:"Completed",key:"Completed",tone:"complete"},{label:"Declined",key:"Declined",tone:"declined"}] as const).map(item=>{const count=statusCounts[item.key]||0;const ratio=divisionOrders.length?count/divisionOrders.length*100:0;return <div className="sd-status-row" role="listitem" key={item.key}><div><span className={"sd-status-mark is-"+item.tone}/><b>{item.label}</b></div><div className="sd-status-track" aria-label={item.label+" requests: "+count}><span className={"is-"+item.tone} style={{width:ratio+"%"}}/></div><strong>{count}</strong></div>;})}
  </div>
  <div className="sd-pulse-foot"><span><b>{adminActiveServices.length}</b> live catalogue items</span><span><b>{data.views}</b> Store visits · local count</span><span><b>{divisionOrders.length}</b> Requests in selected division</span></div>
 </section><section className="sd-owner-action-desk" data-admin-tab="today" aria-labelledby="sd-owner-action-title"><div className="sd-owner-action-copy"><span className="sd-kicker">YOUR NEXT MOVES</span><h2 id="sd-owner-action-title">Keep the business moving.</h2><p>{ownerCloudReady ? "Start with the work that needs your attention. These counts come from the shared Prospec customer records." : "Start with the work that needs your attention. These counts come from preview requests saved in this browser."}</p></div><div className="sd-owner-action-grid"><article><span className="sd-owner-action-icon" aria-hidden="true">↗</span><div><strong>{statusCounts["New request"] || 0}</strong><b>New requests</b><small>Waiting for your first review</small></div><button type="button" onClick={() => setAdminTab("work")}>Review requests</button></article><article><span className="sd-owner-action-icon" aria-hidden="true">◷</span><div><strong>{divisionOrders.filter(order => !["Completed", "Declined"].includes(order.status)).length}</strong><b>Active jobs</b><small>Not yet completed or declined</small></div><button type="button" onClick={() => setAdminTab("work")}>Open job list</button></article><article><span className="sd-owner-action-icon" aria-hidden="true">▦</span><div><strong>{adminActiveServices.length}</strong><b>Live products / services</b><small>Visible in your customer Store</small></div><button type="button" onClick={() => setAdminTab("store")}>Manage Store</button></article></div></section><section className="sd-admin-panel sd-finance-panel" id="admin-finance" data-admin-tab="money">
  <div className="sd-panel-head"><div><span className="sd-kicker">{ownerCloudReady ? "FINANCE / SHARED WORKSPACE" : "FINANCE / LOCAL PREVIEW"}</span><h2>Finance &amp; records</h2></div><span className="sd-local-pill">{ownerCloudReady ? "MANUAL PAYMENT RECORDS" : "PREVIEW RECORDS"}</span></div>
  <section className="sd-finance-position" aria-labelledby="sd-finance-position-title">
    <div className="sd-subsection-heading"><div><span className="sd-kicker">MONEY POSITION</span><h3 id="sd-finance-position-title">Your current financial picture</h3></div><span className="sd-finance-division">{selectedDivision === "All" ? "All divisions" : selectedDivision}</span></div>
    <div className="sd-finance-metrics sd-finance-primary-metrics">
      <article><small>Payments received</small><strong>{money(paidTotal)}</strong><span>Manually recorded by owner</span></article>
      <article><small>Completed work value</small><strong>{money(completedValue)}</strong><span>Value of completed requests</span></article>
      <article><small>Accepted work pipeline</small><strong>{money(projectedValue)}</strong><span>Accepted and in-progress requests only</span></article>
    </div>
    <div className="sd-finance-secondary-metrics">
      <article><span>Requested value <small>All except declined · original requested amount when captured</small></span><strong>{money(requestedValue)}</strong></article>
      <article><span>Completed · unpaid <small>Remaining value on completed work</small></span><strong>{money(completedUnpaid)}</strong></article>
      <article><span>Quoted value <small>Owner-issued quotes, excluding declined requests</small></span><strong>{money(quotedValue)}</strong></article>
      <article><span>Quoted balance due <small>Quoted totals less owner-recorded payments</small></span><strong>{money(quotedBalanceDue)}</strong></article>
    </div>
    <p className="sd-admin-help">Only manually recorded payments count as received; no payment gateway is connected. Completed-unpaid and active pipeline are work values, not cash in the bank.</p>
  </section>
  <details className="sd-finance-ledger">
    <summary><span><strong>Request ledger</strong><small>{divisionOrders.length} records · latest 20 shown · {ownerCloudReady ? "shared workspace" : "this device"}</small></span><b>View records</b></summary>
    <div className="sd-finance-ledger-list">
      {divisionOrders.length ? divisionOrders.slice(0,20).map(order => <article key={order.id}>
        <div className="sd-finance-ledger-top"><div><strong>{order.serviceName}</strong><small>{order.customerName} · {order.id} · {new Date(order.createdAt).toLocaleDateString("en-BW",{timeZone:"Africa/Gaborone"})}</small></div><span>{order.status}</span></div>
        <div className="sd-finance-ledger-values">
          <span>Requested<strong>{money(order.requestedPrice ?? order.price)}</strong></span>
          <span>Quote<strong>{order.quotedPrice ? money(order.quotedPrice) : "Pending"}</strong></span>
          <span>Paid<strong>{money(order.paidAmount || 0)}</strong></span>
          <span>Quoted balance<strong>{order.quotedPrice ? money(Math.max(0,order.quotedPrice-(order.paidAmount||0))) : "—"}</strong></span>
        </div>
        <small className="sd-finance-ledger-history">{order.paymentRecords?.length ? order.paymentRecords.length + " individual payment " + (order.paymentRecords.length===1?"entry":"entries") : order.paidAmount ? "Legacy cumulative payment · no individual entries" : "No payment recorded"}</small>
      </article>) : <p className="sd-admin-empty">No request records are available in this workspace yet.</p>}
    </div>
    {divisionOrders.length>20 && <p className="sd-admin-help">Showing the latest 20 records. Open Client work for the full request history.</p>}
    <button className="sd-small-button" type="button" onClick={()=>setAdminTab("work")}>Open Client work →</button>
  </details>
  <section className="sd-finance-currency" aria-labelledby="sd-business-currency-settings-title">
    <div className="sd-subsection-heading"><div><span className="sd-kicker">PRICING SETTINGS</span><h3 id="sd-business-currency-settings-title">Business currency</h3></div><span className="sd-finance-current-currency">{businessCurrency}</span></div>
    <div className="sd-identity-currency-options" role="group" aria-labelledby="sd-business-currency-settings-title">{currencyOptions.map(currency => <button key={currency.code} type="button" disabled={businessCurrency !== currency.code && (data.orders.length > 0 || data.services.some(service => Number.isFinite(service.price) && service.price > 0))} className={businessCurrency === currency.code ? "is-selected" : ""} aria-pressed={businessCurrency === currency.code} onClick={() => updateBusinessCurrency(currency.code)}><span className="sd-identity-currency-flag" aria-hidden="true">{currency.flag}</span><span className="sd-identity-currency-details"><strong>{currency.name}</strong><small>{currency.code}</small></span><b className="sd-identity-currency-symbol">{currency.symbol}</b><span className="sd-identity-currency-check" aria-hidden="true">{businessCurrency === currency.code ? "✓" : ""}</span></button>)}</div>
    <p>{data.orders.length > 0 || data.services.some(service => Number.isFinite(service.price) && service.price > 0) ? "Currency is locked because priced offerings or customer requests already exist. This protects saved amounts: changing the currency label would not convert them." : "Choose the currency used for catalogue prices and financial records. Changing it later will not convert saved amounts."}</p>
  </section>
  <AdminMoneyInsights mode="money" businessName={businessName} currency={businessCurrency} brandColor={themeColor} />
  <details className="sd-receipt-profile">
    <summary><span><strong>Business details on receipts</strong><small>Legal name, tax reference, address and receipt footer</small></span><b>Manage details</b></summary>
    <p className="sd-admin-help">These details are shared on customer receipts. The contact number remains on this device and is not published to the Store or customer receipts.</p>
    <div className="sd-form-two">
      <label>Registered / legal name (if different)<input value={data.receiptProfile?.legalName || ""} onChange={event=>commitData(current=>({...current,receiptProfile:{...emptyData.receiptProfile!,...(current.receiptProfile||{}),legalName:event.target.value}}),"Receipt business name saved on this device.")}/></label>
      <label>Tax / BURS reference<input value={data.receiptProfile?.registration || ""} onChange={event=>commitData(current=>({...current,receiptProfile:{...emptyData.receiptProfile!,...(current.receiptProfile||{}),registration:event.target.value}}),"Tax reference saved on this device.")}/></label>
      <label>Business address<input value={data.receiptProfile?.address || ""} onChange={event=>commitData(current=>({...current,receiptProfile:{...emptyData.receiptProfile!,...(current.receiptProfile||{}),address:event.target.value}}),"Receipt address saved on this device.")}/></label>
      <label>Contact number<input value={data.receiptProfile?.phone || ""} onChange={event=>commitData(current=>({...current,receiptProfile:{...emptyData.receiptProfile!,...(current.receiptProfile||{}),phone:event.target.value}}),"Receipt contact saved on this device.")}/></label>
    </div>
    <label className="sd-admin-label">Receipt footer / tax note<textarea rows={2} value={data.receiptProfile?.footer || ""} onChange={event=>commitData(current=>({...current,receiptProfile:{...emptyData.receiptProfile!,...(current.receiptProfile||{}),footer:event.target.value}}),"Receipt footer saved on this device.")}/></label>
  </details>
</section><section className="sd-admin-panel sd-customers-panel" id="admin-customers" data-admin-tab="work"><div className="sd-panel-head"><div><span className="sd-kicker">CUSTOMER DIRECTORY</span><h2>Customers</h2></div><span className="sd-local-pill">{customerRecords.length} {ownerCloudReady ? "CUSTOMER RECORDS" : "PREVIEW CONTACTS"}</span></div>
{customerRecords.length ? <div className="sd-customer-list">{customerRecords.map(customer=><article key={customer.email}><div><strong>{customer.name}</strong><span>{customer.email}</span></div><b>{customer.jobs.length} {customer.jobs.length===1?"job":"jobs"}</b><small>{money(customer.jobs.reduce((sum,job)=>sum+job.price,0))} total request value</small></article>)}</div> : <p className="sd-admin-empty">Customer profiles appear here when someone submits a Store request.</p>}</section><section className="sd-admin-panel sd-activity-panel sd-performance-workspace" id="admin-activity" data-admin-tab="insights">
  <div className="sd-panel-head"><div><span className="sd-kicker">PERFORMANCE / {selectedDivision === "All" ? "ALL DIVISIONS" : selectedDivision.toUpperCase()}</span><h2>Business performance</h2></div><span className="sd-local-pill">{ownerCloudReady ? "SHARED WORKSPACE" : "LOCAL PREVIEW"}</span></div>
  <p className="sd-admin-help">A live operating snapshot of the selected division. Enquiries, job status and catalogue figures use workspace records; visitor and journey activity is kept separate on this device.</p>
  <div className="sd-performance-summary">
    <article><span>Customer enquiries</span><strong>{divisionOrders.length}</strong><small>Recorded requests and jobs</small></article>
    <article><span>Open work</span><strong>{divisionOrders.filter(order => !["Completed", "Declined"].includes(order.status)).length}</strong><small>Still in progress or awaiting action</small></article>
    <article><span>Completed work</span><strong>{divisionOrders.filter(order => order.status === "Completed").length}</strong><small>{divisionOrders.length ? Math.round(divisionOrders.filter(order => order.status === "Completed").length / divisionOrders.length * 100) : 0}% of enquiries</small></article>
    <article><span>New enquiries</span><strong>{statusCounts["New request"] || 0}</strong><small>Awaiting first review</small></article>
  </div>
  <div className="sd-performance-detail-grid">
    <section className="sd-performance-detail">
      <div className="sd-subsection-heading"><div><span className="sd-kicker">CATALOGUE</span><h3>Customer-facing availability</h3></div><strong>{divisionServices.length ? Math.round(adminActiveServices.length / divisionServices.length * 100) : 0}%</strong></div>
      <div className="sd-performance-track"><span style={{width: (divisionServices.length ? adminActiveServices.length / divisionServices.length * 100 : 0) + "%"}}/></div>
      <p>{adminActiveServices.length} of {divisionServices.length} offerings are currently visible in the Store for this division.</p>
    </section>
    <section className="sd-performance-detail">
      <div className="sd-subsection-heading"><div><span className="sd-kicker">WORK STATUS</span><h3>Where enquiries stand</h3></div><strong>{divisionOrders.length ? Math.round((divisionOrders.filter(order => order.status === "Completed").length + divisionOrders.filter(order => order.status === "Declined").length) / divisionOrders.length * 100) : 0}%</strong></div>
      <div className="sd-performance-track"><span style={{width: (divisionOrders.length ? (divisionOrders.filter(order => order.status === "Completed").length + divisionOrders.filter(order => order.status === "Declined").length) / divisionOrders.length * 100 : 0) + "%"}}/></div>
      <p>{divisionOrders.filter(order => order.status === "Completed").length} completed · {divisionOrders.filter(order => order.status === "Declined").length} declined · {divisionOrders.filter(order => !["Completed", "Declined"].includes(order.status)).length} still open.</p>
    </section>
  </div>
  <div className="sd-journey-funnel">
    <div className="sd-panel-head"><div><span className="sd-kicker">CUSTOMER JOURNEY / THIS DEVICE</span><h3>Store activity and follow-through</h3></div><span className="sd-local-pill">LOCAL SIGNALS</span></div>
    <div className="sd-activity-summary"><span><strong>{data.views}</strong> Store visits</span><span><strong>{data.events?.length || 0}</strong> recent events</span><span><strong>{(data.journeyEvents || []).length}</strong> journey events</span></div>
    <p className="sd-admin-help">These are recorded actions in this browser, not unique people. They are not divided into shared enquiries to calculate a conversion rate.</p>
    {(() => { const events = data.journeyEvents || []; const count = (name: string) => events.filter(item => item.event === name).length; const steps = [{label:"Store reached",value:count("store_viewed")},{label:"Offers selected",value:count("offer_selected")+count("offer-selected")},{label:"Requests started",value:count("request_started")+count("request-started")},{label:"Requests submitted",value:count("request_submitted")},{label:"Owner updates",value:count("owner_status_updated")}]; const guideOpens = events.filter(item => item.source === "guide" && ["guide-opened","guide-opened-from-teaser"].includes(item.event)).length; const guideActions = events.filter(item => item.source === "guide" && item.event.startsWith("action:")).length; const unfinished = Math.max(0,steps[2].value-steps[3].value); const max = Math.max(1,...steps.map(step=>step.value)); return <><div className="sd-journey-steps">{steps.map(step=><article key={step.label}><div><span>{step.label}</span><strong>{step.value}</strong></div><div className="sd-performance-track"><span style={{width:(step.value/max*100)+"%"}}/></div></article>)}</div><div className="sd-journey-highlights"><article><span>Unfinished request starts</span><strong>{unfinished}</strong><small>May include people still deciding or returning later</small></article><article><span>Guide opens</span><strong>{guideOpens}</strong><small>Scripted guide opened in this tab</small></article><article><span>Guide actions</span><strong>{guideActions}</strong><small>Shortcuts selected from the guide</small></article></div></>; })()}
  </div>
  <details className="sd-performance-disclosure"><summary>Recent activity <span>{(data.events || []).length} recorded events</span></summary><div className="sd-event-list">{(data.events || []).slice(0,8).map(event=><article key={event.id}><i className={"sd-event-dot "+(event.test?"is-test":"")}/><div><strong>{event.label}</strong><small>{new Date(event.at).toLocaleString()} {event.test?"· TEST":""}</small></div></article>)}</div><p className="sd-admin-help">The event trail is saved in this browser. Vercel Analytics and Speed Insights are installed at application level, but this panel does not read private Vercel dashboard analytics or Firebase Analytics.</p></details>
  <details className="sd-performance-disclosure"><summary>What the operating fee supports <span>Infrastructure overview</span></summary><AdminMoneyInsights mode="insights" businessName={businessName} currency={businessCurrency} brandColor={themeColor} /></details>
</section>
<section className="sd-admin-panel" data-admin-tab="store" aria-label="Customer rewards"><div className="sd-discount-admin"><div className="sd-panel-head"><div><span className="sd-kicker">CUSTOMER REWARDS</span><h3>Sprint discount promotion</h3><p className="sd-admin-help">Edit the special offer customers see beside the racing game. Save to publish it to the shared Prospec Store.</p></div><div className="sd-reward-header-actions"><button className="sd-small-button" type="button" onClick={() => revealStoreEditor("#sd-reward-editor")}>Edit promotion ↓</button><span className="sd-local-pill">OWNER CONTROLLED</span></div></div><div className="sd-reward-editor" id="sd-reward-editor"><label>Promotion headline<input maxLength={80} value={rewardTitleDraft} onChange={event=>setRewardTitleDraft(event.target.value)} placeholder="Race for a discount." /></label><label>Customer announcement<textarea rows={3} maxLength={280} value={rewardDescriptionDraft} onChange={event=>setRewardDescriptionDraft(event.target.value)} placeholder="Tell customers what the reward is and how to earn it." /></label><label>Discount for a clean eight-second sprint ({businessCurrency})<input type="number" min="0.01" max="5000" step="0.01" value={rewardDiscountDraft} onChange={event=>setRewardDiscountDraft(event.target.value)} /></label><AnnouncementImagePicker value={rewardImageDraft} online={online} adminOnly onChange={setRewardImageDraft} onUploadingChange={setRewardImageUploading} /><div className="sd-reward-admin-actions"><button className="sd-small-button" type="button" disabled={rewardImageUploading} onClick={()=>{const amount=Number(rewardDiscountDraft);const rewardImage=rewardImageDraft.trim();if(!rewardTitleDraft.trim()||!rewardDescriptionDraft.trim()){setNotice("Add a promotion headline and customer announcement first.");return;}if(!Number.isFinite(amount)||amount<=0||amount>5000){setNotice("Enter a valid discount amount in " + businessCurrency + ".");return;}if(rewardImage.startsWith("idb-media://")){setNotice("The reward thumbnail is saved on this device and still Pending Sync. Reconnect and wait for its upload to finish before publishing.");return;}if(rewardImage){try{const parsed=new URL(rewardImage);if(parsed.protocol!=="https:")throw new Error("Secure image URL required");}catch{setNotice("Use a secure https:// image URL or finish the thumbnail upload before publishing.");return;}}if (commitData(current=>({...current,rewardTitle:rewardTitleDraft.trim(),rewardDescription:rewardDescriptionDraft.trim(),rewardImage,discountAmount:amount,rewardActive:true}),rewardImage !== data.rewardImage ? "Sprint reward image changed" : "Sprint discount published")) setStoreSaveFeedback(ownerCloudReady ? { tone: "saving", message: "Promotion saved on this device. Confirming the shared Store update…" } : { tone: "local", message: "Promotion saved on this device only. Connect the shared Store to publish it to customers." });}}>Save &amp; publish reward</button><button className="sd-small-button" type="button" onClick={()=>commitData(current=>({...current,rewardActive:false}),"Sprint discount hidden from the customer Store.")}>Hide reward</button><button className="sd-small-button" type="button" onClick={()=>{setRewardTitleDraft("");setRewardDescriptionDraft("");setRewardImageDraft("");setRewardDiscountDraft("5");commitData(current=>({...current,rewardTitle:"",rewardDescription:"",rewardImage:"",discountAmount:5,rewardActive:false}),"Sprint discount removed from this device.");}}>Remove promotion</button></div>{storeSaveFeedback && <p className={"sd-store-save-feedback is-" + storeSaveFeedback.tone} role={storeSaveFeedback.tone === "error" ? "alert" : "status"} aria-live="polite">{storeSaveFeedback.message}</p>}<div className="sd-reward-preview"><span>STORE PREVIEW</span><div>{rewardImageDraft?<img src={rewardImageDraft} alt="Lap reward thumbnail preview"/>:<span className="sd-reward-preview-fallback">🏁</span>}<section><strong>{rewardTitleDraft||"Your promotion headline"}</strong><p>{rewardDescriptionDraft||"Your customer announcement will appear here."}</p><b>{money(Number(rewardDiscountDraft)>0?Number(rewardDiscountDraft):0)} OFF</b></section></div><small>{data.rewardActive===false?"Currently hidden":"Currently published"} · save to apply edits</small></div></div><label>Customer email for a direct promotion<input type="email" value={promoAssignEmail} onChange={event=>setPromoAssignEmail(event.target.value)} placeholder="customer@example.com" /></label><button className="sd-small-button" type="button" onClick={assignPromoReward}>Assign discount to customer →</button><div className="sd-discount-claims">{(data.discountClaims || []).length ? (data.discountClaims || []).slice(0,8).map(claim=><article key={claim.id}><strong>{claim.code}</strong><span>{claim.email}</span><b>{money(claim.amount)} · {claim.status}</b></article>) : <p className="sd-admin-empty">No racing rewards earned yet.</p>}</div></div></section>
{adminUnlocked&&<section className="sd-admin-panel prospec-specials-admin" id="admin-special-tools" data-admin-tab="store" data-store-panel="specials"><div className="sd-panel-head"><div><span className="sd-kicker">OFFERING PROMOTIONS</span><h2>Specials</h2><p className="sd-admin-help">Time-bound prices for individual offerings. Separate from Customer Rewards and announcements.</p></div><span className="sd-local-pill">OWNER ONLY</span></div>
<form className="prospec-special-form" onSubmit={event=>{event.preventDefault();const service=data.services.find(item=>item.id===specialServiceId);const regular=Number(specialRegularPrice);const specialValue=Number(specialPrice);if(!service||!service.industry){setNotice("Choose an offering with a division assigned.");return;}if(!Number.isFinite(regular)||regular<=0||!Number.isFinite(specialValue)||specialValue<=0||specialValue>=regular){setNotice("The special price must be greater than zero and lower than the regular price.");return;}let start="",end="";try{start=specialStartAt?new Date(specialStartAt).toISOString():"";end=specialEndAt?new Date(specialEndAt).toISOString():"";}catch{setNotice("Check the special dates and try again.");return;}if(start&&end&&new Date(end).getTime()<=new Date(start).getTime()){setNotice("The expiry must be later than the start date.");return;}const now=new Date().toISOString();const existing=(data.specials||[]).find(item=>item.id===specialEditingId);const next:Special={id:existing?.id||"SP-"+Date.now().toString(36).toUpperCase(),serviceId:service.id,division:service.industry,regularPrice:regular,specialPrice:specialValue,...(start?{startAt:start}:{}),...(end?{endAt:end}:{}),status:existing?.status||"Draft",createdAt:existing?.createdAt||now,updatedAt:now};if(commitData(current=>({...current,specials:[...(current.specials||[]).filter(item=>item.id!==next.id),next]}),existing?"Special updated · "+service.name:"Special drafted · "+service.name)){setSpecialEditingId(null);setSpecialServiceId("");setSpecialRegularPrice("");setSpecialPrice("");setSpecialStartAt("");setSpecialEndAt("");setStoreSaveFeedback(ownerCloudReady?{tone:"saving",message:"Special saved. Confirming the shared Store update…"}:{tone:"local",message:"Special saved on this device only. Connect the shared Store to publish it."});}}}>
<div className="prospec-special-fields"><label>Offering<select required value={specialServiceId} onChange={event=>{const service=data.services.find(item=>item.id===event.target.value);setSpecialServiceId(event.target.value);if(service)setSpecialRegularPrice(String(service.price));}}><option value="">Choose an offering</option>{data.services.filter(item=>item.industry&&item.price>0).map(item=><option key={item.id} value={item.id}>{item.name} · {item.industry}</option>)}</select></label><label>Regular price ({businessCurrency})<input type="number" min="0.01" step="0.01" required value={specialRegularPrice} onChange={event=>setSpecialRegularPrice(event.target.value)}/></label><label>Special price ({businessCurrency})<input type="number" min="0.01" step="0.01" required value={specialPrice} onChange={event=>setSpecialPrice(event.target.value)}/></label><label>Starts (optional)<input type="datetime-local" value={specialStartAt} onChange={event=>setSpecialStartAt(event.target.value)}/></label><label>Expires (optional)<input type="datetime-local" value={specialEndAt} onChange={event=>setSpecialEndAt(event.target.value)}/></label></div>
<p className="sd-admin-help">{Number(specialRegularPrice)>0&&Number(specialPrice)>0&&Number(specialPrice)<Number(specialRegularPrice)?`Customer saves ${money(Number(specialRegularPrice)-Number(specialPrice))} · ${Math.round((Number(specialRegularPrice)-Number(specialPrice))/Number(specialRegularPrice)*100)}%`: "Enter a lower special price to calculate customer savings."}</p><div className="sd-form-two"><button className="sd-button sd-primary" type="submit">{specialEditingId?"Save special":"Create special draft"}</button><button className="sd-button sd-outline" type="button" onClick={()=>{setSpecialEditingId(null);setSpecialServiceId("");setSpecialRegularPrice("");setSpecialPrice("");setSpecialStartAt("");setSpecialEndAt("");}}>Clear form</button></div></form>
<div className="prospec-special-list">{(data.specials||[]).filter(item=>selectedDivision==="All"||item.division===selectedDivision).map(item=>{const service=data.services.find(entry=>entry.id===item.serviceId);const now=specialClock;const lifecycle=item.status==="Archived"?"Archived":item.status==="Paused"?"Paused":item.status==="Draft"?"Draft":item.startAt&&new Date(item.startAt).getTime()>now?"Scheduled":item.endAt&&new Date(item.endAt).getTime()<now?"Expired":"Published";const active=(item.status==="Published"||item.status==="Scheduled")&&(!item.startAt||new Date(item.startAt).getTime()<=now)&&(!item.endAt||new Date(item.endAt).getTime()>=now)&&Boolean(service?.active);const savings=item.regularPrice-item.specialPrice;return <article key={item.id}><div className="prospec-special-list-head"><div><strong>{service?.name||"Offering removed"}</strong><span>{item.division} · {lifecycle}</span></div><b>{money(item.specialPrice)} <del>{money(item.regularPrice)}</del></b></div><p>Save {money(savings)} · {Math.round(savings/item.regularPrice*100)}%{item.startAt?" · Starts "+new Date(item.startAt).toLocaleString():""}{item.endAt?" · Expires "+new Date(item.endAt).toLocaleString():""}</p><div className="prospec-special-actions"><button type="button" onClick={()=>{setSpecialEditingId(item.id);setSpecialServiceId(item.serviceId);setSpecialRegularPrice(String(item.regularPrice));setSpecialPrice(String(item.specialPrice));setSpecialStartAt(item.startAt?new Date(Date.parse(item.startAt)-new Date(item.startAt).getTimezoneOffset()*60000).toISOString().slice(0,16):"");setSpecialEndAt(item.endAt?new Date(Date.parse(item.endAt)-new Date(item.endAt).getTimezoneOffset()*60000).toISOString().slice(0,16):"");document.getElementById("admin-special-tools")?.scrollIntoView({behavior:"smooth"});}}>Edit</button>{!["Archived","Paused"].includes(item.status)&&<button type="button" onClick={()=>commitData(current=>({...current,specials:(current.specials||[]).map(entry=>entry.id===item.id?{...entry,status:"Paused" as const,updatedAt:new Date().toISOString()}:entry)}),"Special paused.")}>Pause</button>}{item.status==="Paused"&&<button type="button" onClick={()=>commitData(current=>({...current,specials:(current.specials||[]).map(entry=>entry.id===item.id?{...entry,status:"Published" as const,updatedAt:new Date().toISOString()}:entry)}),"Special resumed.")}>Resume</button>}<button type="button" onClick={()=>commitData(current=>({...current,specials:(current.specials||[]).map(entry=>entry.id===item.id?{...entry,status:"Archived" as const,updatedAt:new Date().toISOString()}:entry)}),"Special archived.")}>Archive</button>{item.status==="Draft"&&<button type="button" onClick={()=>commitData(current=>({...current,specials:(current.specials||[]).map(entry=>entry.id===item.id?{...entry,status:entry.startAt&&new Date(entry.startAt).getTime()>Date.now()?"Scheduled" as const:"Published" as const,updatedAt:new Date().toISOString()}:entry)}),"Special published or scheduled.")}>{item.startAt&&new Date(item.startAt).getTime()>Date.now()?"Schedule":"Publish"}</button>}<button type="button" className="sd-danger" onClick={()=>setPendingConfirm({kind:"delete-special",specialId:item.id,specialName:service?.name||"this special"})}>Delete</button></div><div className={"prospec-special-preview"+(active?" is-live":"")}><span>{active?"ACTIVE IN STORE":"PREVIEW ONLY · "+lifecycle.toUpperCase()}</span><strong>{money(item.specialPrice)}</strong><del>{money(item.regularPrice)}</del><small>Save {money(savings)} ({Math.round(savings/item.regularPrice*100)}%)</small></div></article>})}{!(data.specials||[]).length&&<p className="sd-admin-empty">No specials yet. Create a draft for a published offering.</p>}</div>{storeSaveFeedback&&<p className={"sd-store-save-feedback is-"+storeSaveFeedback.tone} role="status">{storeSaveFeedback.message}</p>}</section>}
<section className="sd-admin-panel sd-showcase-preview" data-admin-tab="store" aria-live="polite">
  <div className="sd-panel-head"><div><span className="sd-kicker"><span aria-hidden="true">🏪</span> LIVE STOREFRONT / SHOWCASE</span><h2>{businessName.trim() || "Prospec Group"}</h2></div><span className="sd-local-pill">{ownerCloudReady ? "LIVE STORE DATA" : "LOCAL PREVIEW"}</span></div>
  <div className="sd-showcase-preview-head"><div><span>YOUR BUSINESS / CUSTOMER VIEW</span><strong>What customers see</strong><p>Your selected colour, business name and currently visible products / services.</p></div><button className="sd-small-button" type="button" onClick={() => { setView("shop"); window.scrollTo({top:0,behavior:"smooth"}); }}>Open full Store ↗</button></div>
  <StoreAnnouncementSlot active={announcementIsActive && Boolean(data.announcement.trim() || data.announcementImage)} message={data.announcement} image={data.announcementImage} preview />
  <div className="sd-showcase-preview-grid">{adminActiveServices.length ? adminActiveServices.map((service,index)=><article key={service.id}><div className="sd-showcase-preview-media sd-service-media">{service.media&&service.mediaType==="video"?<StoreVideoPreview src={service.media} />:service.media?<img src={service.media} alt={service.name+" preview"} loading="lazy"/>:<div className="sd-showcase-media-fallback"><span>{serviceEmoji(service.name)}</span></div>}<span className="sd-service-emoji" aria-hidden="true">{serviceEmoji(service.name)}</span></div><div className="sd-showcase-preview-copy"><span className="sd-showcase-preview-index">0{index+1}</span><strong>{service.name}</strong><b>{money(service.price)}</b><p>{service.description || "An item from this business."}</p></div></article>) : <p className="sd-admin-empty">No visible products or services yet. Add one below to populate the Store preview.</p>}</div>
  <div className="sd-showcase-footer"><button className="sd-owner-briefcase" type="button" disabled aria-label="Preview of the owner Briefcase icon" title="Owner Briefcase"><span aria-hidden="true">💼</span></button><p>Built to be explored online and offline.</p></div><p className="sd-admin-help">{ownerCloudReady ? "This panel previews the customer-facing Store. Catalogue, availability and announcement changes are published to the shared Store when the server confirms the save." : "This is a device-only preview. Changes here are not visible to customers or other devices until the shared workspace connects."} The footer Briefcase symbol matches the customer-facing Store.</p>
</section>
<div className="sd-admin-grid"><section className="sd-admin-panel" id="admin-service-tools" data-store-panel="offerings"><div className="sd-panel-head"><div><span className="sd-kicker">01 / PRODUCT & SERVICE CATALOGUE</span><h2>Product / service catalogue</h2></div><button className="sd-small-button" type="button" onClick={() => { resetServiceForm(); revealStoreEditor("#admin-service-editor"); setNotice("New product / service form ready."); }}>+ New product / service</button></div>{storeSaveFeedback && <p className={"sd-store-save-feedback is-" + storeSaveFeedback.tone} role={storeSaveFeedback.tone === "error" ? "alert" : "status"} aria-live="polite">{storeSaveFeedback.message}</p>}<div className="sd-admin-services">{divisionServices.map(service => <article key={service.id}><div><strong>{service.name}</strong><span>{money(service.price)} · {service.active ? "Visible" : "Hidden"}</span></div><div className="sd-row-actions"><button type="button" onClick={() => { startEdit(service); setNotice(`Editing ${service.name}. The editor is ready above the catalogue.`); }}>Edit</button><button onClick={() => toggleService(service)}>{service.active ? "Hide" : "Show"}</button><button className="sd-danger" onClick={() => setPendingConfirm({ kind: "delete-service", serviceId: service.id, serviceName: service.name })}>Delete</button></div></article>)}</div>
      <button className="sd-button sd-primary sd-store-editor-cta" type="button" onClick={() => { resetServiceForm(); revealStoreEditor("#admin-service-editor"); }}>＋ Add a product / service</button><details className="sd-store-editor" id="admin-service-editor"><summary><strong>{editingId ? "Edit product / service" : "Product / service editor"}</strong><span>Expand or collapse form</span></summary>
<form className="sd-admin-form" id="admin-service-form" onSubmit={saveService}><h3>{editingId ? "Edit product / service" : "Add a product / service"}</h3><label>Product / service name<input value={serviceName} onChange={event => setServiceName(event.target.value)} maxLength={64} required /></label><label>Industry / line of business<input value={serviceIndustry} onChange={event => setServiceIndustry(event.target.value)} placeholder="e.g. Beauty & wellness, automotive, retail, consulting" maxLength={48} required /></label><p className="sd-admin-help">Classify each product or service by its industry. A business can offer items across different industries.</p><label>Price ({businessCurrency})<input type="number" min="0" step="0.01" value={servicePrice} onChange={event => setServicePrice(event.target.value)} required /></label><label>Description<textarea rows={3} value={serviceDescription} onChange={event => setServiceDescription(event.target.value)} maxLength={220} /></label><ServiceMediaPicker value={serviceMedia} type={serviceMediaType} online={online} adminOnly onChange={(url, type) => { setServiceMedia(url); setServiceMediaType(type); }} onUploadingChange={setServiceMediaUploading} /><label className="sd-check"><input type="checkbox" checked={serviceActive} onChange={event => setServiceActive(event.target.checked)} /> Show on customer storefront</label><div className="sd-form-two"><button className="sd-button sd-primary" type="submit" disabled={serviceMediaUploading}>{serviceMediaUploading ? "Uploading media…" : editingId ? "Save changes" : "Add product / service"}</button><button className="sd-button sd-outline" type="button" onClick={resetServiceForm}>Cancel</button></div>{storeSaveFeedback && (storeSaveFeedback.tone === "saving" || storeSaveFeedback.tone === "error") && <p className={"sd-store-save-feedback is-" + storeSaveFeedback.tone} role={storeSaveFeedback.tone === "error" ? "alert" : "status"} aria-live="polite">{storeSaveFeedback.message}</p>}</form>
</details></section>
      <section className="sd-admin-panel" id="admin-announcement-tools"><div data-store-panel="announcement"><div className="sd-panel-head"><div><span className="sd-kicker">02 / CUSTOMER NOTICE</span><h2>Special announcement</h2></div></div><p className="sd-admin-help">Publish a special offer, discount or product / service update. Include the amount, dates and any important terms so customers know exactly what is being offered.</p><button className="sd-button sd-primary sd-store-editor-cta" type="button" onClick={() => revealStoreEditor("#admin-announcement-tools .sd-announcement-editor")}>Edit announcement →</button><details className="sd-store-editor sd-announcement-editor"><summary><strong>Announcement editor</strong><span>Expand or collapse form</span></summary>
<label className="sd-admin-label">Announcement<textarea rows={4} value={announcementDraft} onChange={event => setAnnouncementDraft(event.target.value)} maxLength={180} placeholder="Example: 15% off all bookings made before 30 November…" /><small className="sd-copy-limit">{announcementDraft.length}/180 characters · Keep the offer clear and concise.</small></label><AnnouncementImagePicker value={announcementImageDraft} online={online} adminOnly onChange={setAnnouncementImageDraft} onUploadingChange={setAnnouncementImageUploading} /><label className="sd-check sd-announcement-toggle"><input type="checkbox" checked={announcementEnabledDraft} onChange={event => { const enabled = event.target.checked; setAnnouncementEnabledDraft(enabled); commitData(current => ({ ...current, announcementActive: enabled }), enabled ? "Announcement switched on in the preview Store." : "Announcement switched off in the preview Store."); }} /><span><strong>Show announcement in Store</strong><small>{announcementEnabledDraft ? "Visible to customers" : "Hidden from customers"}</small></span></label><button className="sd-button sd-primary" disabled={announcementImageUploading} onClick={() => { const announcement = announcementDraft.trim(); const announcementImage = announcementImageDraft.trim(); if (announcementImage) { try { const parsed = new URL(announcementImage); if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("Unsupported protocol"); } catch { setNotice("Enter a valid image URL or upload the thumbnail before publishing."); return; } } const announcementActivity = announcementImage !== data.announcementImage ? "Announcement image changed" : announcementEnabledDraft && (announcement || announcementImage) ? "Announcement published" : "Announcement content updated";
if (commitData(current => ({ ...current, announcement, announcementActive: announcementEnabledDraft, announcementImage }), announcementActivity)) { setAnnouncementDraft(announcement); setAnnouncementImageDraft(announcementImage); setStoreSaveFeedback(ownerCloudReady ? { tone: "saving", message: "Announcement saved on this device. Confirming the shared Store update…" } : { tone: "local", message: "Announcement saved on this device only. Connect the shared Store to publish it to customers." }); } }}>{announcementImageUploading ? "Uploading thumbnail…" : "Save announcement"}</button>{storeSaveFeedback && <p className={"sd-store-save-feedback is-" + storeSaveFeedback.tone} role={storeSaveFeedback.tone === "error" ? "alert" : "status"} aria-live="polite">{storeSaveFeedback.message}</p>}
</details></div>
<div className="sd-panel-head sd-request-head" id="admin-requests-tools"><div><span className="sd-kicker">03 / INCOMING WORK</span><h2>Customer requests</h2></div></div>{divisionOrders.length === 0 ? <div className="sd-admin-empty">No requests yet. Submit a customer request from the Store to see it appear here.</div> : <div className="sd-admin-orders">{divisionOrders.map(order => <article key={order.id}><div className="sd-admin-order-top"><strong>{order.serviceName} · {order.quoteRequired && !order.quotedPrice ? (order.price > 0 ? "Listed subtotal " + money(order.price) + " · quote pending" : "Quote pending") : money(order.price)} {order.isTest && <span className="sd-test-label">TEST</span>}</strong><span>{order.id}</span></div><p>{order.customerName} · {order.email}{order.whatsapp ? " · WhatsApp " + order.whatsapp : ""}</p><p>Requested date: <b>{order.dueDate}</b></p>{order.serviceItems?.some(item => item.specialId) && <p className="prospec-order-special-snapshot"><strong>Special price snapshot:</strong> {order.serviceItems.filter(item=>item.specialId).map(item=>`${item.name}: ${money(item.regularPrice || item.price)} → ${money(item.specialPrice || item.price)} · ${item.specialId}`).join(" · ")}</p>}{order.serviceItems?.some(item => item.price === 0) && !order.quotedPrice && <div className="sd-admin-quote"><strong>Custom product / service · quote needed</strong><label>Total quote ({businessCurrency})<input type="number" min="0.01" step="0.01" value={quoteDrafts[order.id] || ""} onChange={event => setQuoteDrafts(current => ({ ...current, [order.id]: event.target.value }))} placeholder="Enter the full request total"/></label><button type="button" className="sd-small-button" onClick={() => sendCustomQuote(order.id)}>Send quote to Customer Account →</button></div>}{order.quotedPrice && <p><strong>Business quote:</strong> {money(order.quotedPrice)} · sent to customer</p>}<p>Payment: <b>{order.paymentStatus || "Unpaid"}</b> · {money(order.paidAmount || 0)} recorded · {money(Math.max(0,order.price-(order.paidAmount||0)))} due</p>{order.paymentRecords?.length ? <div className="sd-payment-history"><strong>Payment history · {order.paymentRecords.length} {order.paymentRecords.length === 1 ? "record" : "records"}</strong>{order.paymentRecords.map(payment => <p key={payment.id}>{money(payment.amount)} · {new Date(payment.recordedAt).toLocaleString("en-BW", { timeZone: "Africa/Gaborone" })} · {payment.receiptNo}</p>)}</div> : order.paidAmount ? <p className="sd-admin-help">Legacy recorded balance; individual payment entries were not captured for this earlier record.</p> : null}{order.discountAmount ? <p>Discount: <b>{money(order.discountAmount)} off · {order.discountCode}</b> (regular {money(order.originalPrice || order.price + order.discountAmount)})</p> : null}{order.brief && <p>{order.brief}</p>}<div className="sd-order-admin-actions">{Math.max(0, order.price - (order.paidAmount || 0)) > 0 && <label className="sd-payment-entry">{ownerCloudReady ? "Record manual payment" : "Record preview payment"}<span><input type="number" min="0.01" max={Math.max(0, order.price - (order.paidAmount || 0))} step="0.01" value={paymentDrafts[order.id] ?? String(Math.max(0, order.price - (order.paidAmount || 0)))} onChange={event=>setPaymentDrafts(current=>({...current,[order.id]:event.target.value}))} aria-label={"Payment amount for "+order.serviceName}/><button className="sd-small-button" type="button" onClick={()=>recordPreviewPayment(order.id,Number(paymentDrafts[order.id] ?? Math.max(0, order.price - (order.paidAmount || 0))))}>Record amount</button></span></label>}<label>Request status<select value={order.status} onChange={event => updateOrder(order.id, event.target.value)}><option>New request</option><option>Reviewing</option><option>Accepted</option><option>In progress</option><option>Completed</option><option>Declined</option></select></label></div><ReceiptDocument businessName={businessName.trim() || "Prospec Group"} currency={businessCurrency} accentColor={themeColor} receiptProfile={data.receiptProfile} order={order}/><div className="sd-admin-thread"><strong>Customer conversation · {(order.messages || []).length} messages</strong>{(order.messages || []).map(message => <div className={"sd-admin-thread-message is-" + message.from} key={message.id}><b>{message.from === "customer" ? "Customer" : "Studio / Admin"}</b><small>{new Date(message.createdAt).toLocaleString()}</small>{message.text && <p>{message.text}</p>}{message.attachment && <a href={message.attachment.url} target="_blank" rel="noreferrer">↗ {message.attachment.name}</a>}</div>)}<form onSubmit={event => { event.preventDefault(); replyToOrder(order.id); }}><label>Reply to customer<textarea rows={2} value={adminReplyDrafts[order.id] || ""} onChange={event => setAdminReplyDrafts(current => ({ ...current, [order.id]: event.target.value }))} placeholder="Write a project update or question…" maxLength={1200}/></label><button className="sd-small-button" type="submit" disabled={!(adminReplyDrafts[order.id] || "").trim()}>Send reply to customer →</button></form></div></article>)}</div>}</section></div><section className="sd-admin-panel sd-capacity-reference" data-admin-tab="insights">
  <div className="sd-panel-head"><div><span className="sd-kicker">PERFORMANCE / TRAFFIC &amp; ACTIVITY</span><h2>Work happening behind the scenes</h2></div><span className="sd-local-pill">MULTIPLE SOURCES</span></div>
  <VercelAnalyticsReport />
  <p className="sd-admin-help">Store visits, product / service selections and account opens are recorded in this browser. Enquiry totals come from the shared workspace when connected. These are activity signals—not proof that a sale has happened.</p>
  <div className="sd-capacity-grid sd-local-activity-grid">
    <article><strong>{recordedVisits.toLocaleString()}</strong><span>Store visits recorded in this browser</span></article>
    <article><strong>{serviceSelections.toLocaleString()}</strong><span>Product / service selections started</span></article>
    <article><strong>{accountOpens.toLocaleString()}</strong><span>Customer account opens</span></article>
    <article><strong>{divisionOrders.length.toLocaleString()}</strong><span>{ownerCloudReady ? "Enquiries in shared workspace" : "Preview enquiries on this device"}</span></article>
  </div>
  <div className="sd-local-analytics-columns">
    <article className="sd-local-footprint-card"><span className="sd-kicker">LOCAL DATA FOOTPRINT</span><strong>{formatLocalBytes(localStorageBytes)}</strong><p>Approximate saved data measured in this browser, including business setup, notes and preview records.</p><span className="sd-local-pill">Measured locally · this device</span></article>
    <article className="sd-data-connection-card"><span className="sd-kicker">SHARED DATA</span><strong>{ownerCloudReady ? "Connected to Prospec" : ownerCloudError ? "Connection needs attention" : "Connecting to Prospec"}</strong><p>{ownerCloudReady ? "The Store catalogue and customer enquiries are connected to the shared workspace. Visitor activity, owner notes and selected preview tools remain on this browser." : ownerCloudError ? "The shared workspace could not be confirmed. Do not treat device-only changes as live customer records." : "Loading the shared catalogue and customer enquiries from Prospec."}</p><span className="sd-local-pill">{ownerCloudReady ? "SHARED WORKSPACE" : "NOT CONFIRMED"}</span></article>
  </div>
  <details className="sd-insights-activity"><summary><span><strong>Recent recorded work</strong><small>{recentLocalEvents.length} latest events · this browser</small></span><b>View activity</b></summary>
  <div className="sd-local-activity-feed">
    <div className="sd-local-activity-heading"><div><span className="sd-kicker">RECENT RECORDED WORK</span><h3>Activity trail</h3></div><span>{recentLocalEvents.length} latest events</span></div>
    {recentLocalEvents.length ? <ol>{recentLocalEvents.map(event => <li key={event.id}><span className={"sd-activity-dot is-" + event.kind} aria-hidden="true" /><div><strong>{event.label}</strong><time dateTime={event.at}>{new Date(event.at).toLocaleString()}</time></div></li>)}</ol> : <p className="sd-admin-empty">No activity has been recorded yet. Open the Store, choose a product / service or visit the Account to start the local activity trail.</p>}
  </div>
  <p className="sd-admin-help sd-local-analytics-boundary">Important boundary: these events remain local to this browser. Site-wide traffic is reported separately by Vercel above; customer requests and owner-managed Store records sync through Firestore. Prospec does not currently send customer journey events to a shared Firebase analytics dataset.</p>
  </details>
</section><section className="sd-admin-panel sd-owner-notes" id="admin-notes" data-admin-tab="notes"><div className="sd-panel-head"><div><span className="sd-kicker">PRIVATE BRIEFCASE / NOTES</span><h2>My Notes</h2></div><span className="sd-local-pill">THIS DEVICE</span></div><p className="sd-admin-help">Capture priorities, decisions, reminders and ideas for the business. Notes are private to this browser profile in this preview; they are not synced or encrypted as an owner account.</p><label className="sd-admin-label" htmlFor="owner-notes">Working notes</label><textarea id="owner-notes" rows={8} maxLength={12000} value={ownerNotes} onChange={event => setOwnerNotes(event.target.value)} placeholder="Today’s priorities…&#10;Decisions to revisit…&#10;Ideas to develop…" /><div className="sd-notes-meta"><span>{ownerNotes.length.toLocaleString()} / 12,000 characters</span><span>{notesReady ? "Auto-saves on this device" : "Loading notes…"}</span></div></section><div className="sd-admin-footer"><button className="sd-button sd-outline" onClick={() => setPendingConfirm({ kind: "reset-preview" })}>Reset preview data</button><p>{ownerCloudReady ? "Customer and Store records are connected to the shared Prospec workspace. Notes and activity counts remain on this device." : "Preview only · records on this screen are saved in this browser and are not shared."}</p></div></section>}



    <footer className="sd-footer"><div className="sd-wrap sd-footer-inner"><div className="sd-footer-systems" role="group" aria-label="Owner access"><button className="sd-owner-briefcase prospec-owner-entry" type="button" onClick={launchOwnerBriefcase} aria-label="Open Prospec owner Briefcase" title="Owner Briefcase"><img src="/briefcase-mark.svg" alt="" aria-hidden="true"/></button></div><span className="prospec-footer-signoff">PROSPEC GROUP · PITBULLS OF BRANDING</span></div></footer>{launchingBriefcase&&<div className="sd-system-transition" role="status" aria-live="polite"><div className="sd-transition-emblem">💼</div><span>PROSPEC GROUP · BUSINESS OPERATING SYSTEM</span><strong>Your Briefcase is opening</strong><small>Preparing owner access…</small></div>}
    {pendingConfirm && <div className="sd-confirm-backdrop" onClick={() => setPendingConfirm(null)}><section className="sd-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="sd-confirm-title" aria-describedby="sd-confirm-description" onClick={event => event.stopPropagation()}><span className="sd-kicker">CONFIRM ACTION</span><h2 id="sd-confirm-title">{pendingConfirm.kind === "reset-preview" ? "Reset preview data?" : pendingConfirm.kind === "overwrite-business" ? "Replace the saved business?" : pendingConfirm.kind === "delete-special" ? `Delete ${pendingConfirm.specialName || "this special"} promotion?` : `Delete ${pendingConfirm.serviceName || "this product / service"}?`}</h2><p id="sd-confirm-description">{pendingConfirm.kind === "reset-preview" ? "This clears local requests, product / service edits and the announcement, restoring the starter examples on this device." : pendingConfirm.kind === "overwrite-business" ? "This replaces the current business name, colours, currency and products / services. Its saved customer requests, messages and owner notes on this device will also be cleared. This cannot be undone." : pendingConfirm.kind === "delete-special" ? "This removes the promotion from the shared Store. Existing customer enquiries keep their saved price and promotion snapshot." : "This removes the product / service from this browser preview. Existing requests keep their saved product / service name and price."}</p><div className="sd-confirm-actions"><button type="button" className="sd-button sd-outline" autoFocus onClick={() => setPendingConfirm(null)}>Keep it</button><button type="button" className="sd-button sd-primary" onClick={() => { const action = pendingConfirm; setPendingConfirm(null); if (action.kind === "reset-preview") { if (commitData(() => ({ ...emptyData, views: data.views }), "Preview data reset on this device.")) { setAnnouncementDraft(""); setAnnouncementImageDraft(""); setAnnouncementEnabledDraft(false); resetServiceForm(); } } else if (action.kind === "overwrite-business") { completeBusinessIdentity(true); } else if (action.kind === "delete-special" && action.specialId) { commitData(current => ({ ...current, specials: (current.specials || []).filter(item => item.id !== action.specialId) }), `${action.specialName || "Special"} promotion deleted.`); } else if (action.serviceId) { if (commitData(current => ({ ...current, services: current.services.filter(item => item.id !== action.serviceId), specials: (current.specials || []).filter(item => item.serviceId !== action.serviceId) }), `${action.serviceName || "Service"} deleted from this preview.`) && editingId === action.serviceId) resetServiceForm(); } }}>Confirm</button></div></section></div>}
     {notice && (view !== "admin" || noticeIsError) && <div className="sd-toast-region"><div className={"sd-toast" + (noticeIsError ? " is-error" : " is-success")} role={noticeIsError ? "alert" : "status"}><span className="sd-toast-mark" aria-hidden="true">{noticeIsError ? "!" : "✓"}</span><p>{notice}</p><button type="button" aria-label="Dismiss message" onClick={() => setNotice("")}>×</button></div></div>}
    </>}
  </main>;
}
