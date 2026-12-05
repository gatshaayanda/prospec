"use client";

import { useEffect, useState } from "react";
import { generateReactHelpers } from "@uploadthing/react";
import type { OurFileRouter } from "@/app/api/uploadthing/core";

const { useUploadThing } = generateReactHelpers<OurFileRouter>();
export type StorefrontMediaItem = { id: string; url: string; type: "image" | "video"; alt: string };
type Props = { items: StorefrontMediaItem[]; editable?: boolean; onChange?: (items: StorefrontMediaItem[]) => void };

export default function StorefrontMedia({ items, editable = false, onChange }: Props) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [focused, setFocused] = useState(false);
  const [message, setMessage] = useState("");
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  useEffect(() => {
    if (items.length < 2 || paused || focused) return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (media.matches) return;
    const timer = window.setInterval(() => setIndex(value => (value + 1) % items.length), 6500);
    return () => window.clearInterval(timer);
  }, [items.length, paused, focused]);

  useEffect(() => {
    if (index >= items.length) setIndex(Math.max(0, items.length - 1));
  }, [index, items.length]);

  const move = (direction: number) => {
    setIndex(value => (value + direction + items.length) % items.length);
  };
  const { startUpload, isUploading } = useUploadThing("adminMediaUploader", {
    onUploadProgress: progress => setUploadProgress(Math.max(0, Math.min(100, Math.round(progress)))),
    onClientUploadComplete: files => {
      setUploadProgress(null);
      const file = files?.[0];
      const url = file?.ufsUrl || file?.url;
      if (!url || !onChange) { setMessage("Upload did not return a media URL. Nothing was added."); return; }
      const type = file.type.startsWith("video/") ? "video" : "image";
      onChange([...items, { id: crypto.randomUUID(), url, type, alt: file.name.replace(/\.[^.]+$/, "").slice(0, 100) }]);
      setMessage("Media uploaded. It will appear on the public Store after the shared save is confirmed.");
    },
    onUploadError: error => { setUploadProgress(null); setMessage(error.message || "Upload failed. Existing media was kept."); }
  });
  const current = items[index];
  if (!editable && !current) return null;
  return <section className={editable ? "prospec-store-media-editor" : "prospec-store-media"} aria-label={editable ? "Store presentation media editor" : "Store presentation"} aria-roledescription="carousel" onFocusCapture={() => setFocused(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false); }}>
    {editable && <div className="prospec-store-media-head"><div><span className="sd-kicker">PUBLIC STORE / PRESENTATION</span><strong>Storefront media</strong><small>Add up to 6 images, animated GIFs or videos. Customers can move through them manually.</small></div><label className="prospec-media-add">＋ Add image, GIF or video<input type="file" accept="image/*,video/*" disabled={isUploading || items.length >= 6} onChange={async event => { const file = event.target.files?.[0]; if (!file) return; const video = file.type.startsWith("video/"); const image = file.type.startsWith("image/"); const limit = video ? 16 : 4; if ((!video && !image) || file.size > limit * 1024 * 1024) { setMessage("Choose an image/GIF up to 4 MB or a video up to 16 MB."); event.target.value = ""; return; } setUploadProgress(0); setMessage(""); try { await startUpload([file]); } catch { setUploadProgress(null); setMessage("Upload could not complete. Your existing presentation is unchanged."); } event.target.value = ""; }} /></label></div>}
    {editable && isUploading && <div className="sd-media-progress" role="status" aria-live="polite"><div className="sd-media-progress-copy"><strong>Uploading storefront media</strong><span>{uploadProgress === null ? "Preparing…" : `${uploadProgress}%`}</span></div><div className="sd-media-progress-track" role="progressbar" aria-label="Storefront media upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={uploadProgress ?? 0}><span style={{ width: `${uploadProgress ?? 0}%` }} /></div><small>{uploadProgress === null ? "Preparing your file for upload." : "Keep this page open while the file uploads."}</small></div>}
    {editable && items.length === 0 && <p className="prospec-media-empty">No presentation media yet. The Store will keep its current text-led layout until you add media.</p>}
    {current && <div className="prospec-media-stage">{current.type === "video" ? <video src={current.url} controls playsInline preload="metadata" onPlay={() => setPaused(true)} /> : <img src={current.url} alt={current.alt || "Prospec Group presentation"} />}</div>}
    {items.length > 1 && <div className="prospec-media-controls">
      <button type="button" onClick={() => move(-1)} aria-label="Previous media">←</button>
      <span aria-label={`Slide ${index + 1} of ${items.length}`}>{String(index + 1).padStart(2, "0")} / {String(items.length).padStart(2, "0")}</span>
      <button type="button" onClick={() => move(1)} aria-label="Next media">→</button>
      <button type="button" onClick={() => setPaused(value => !value)} aria-pressed={paused} aria-label={paused ? "Resume automatic slideshow" : "Pause automatic slideshow"}>{paused ? "Play" : "Pause"}</button>
    </div>}
    {editable && current && <div className="prospec-media-item-tools"><label>Image description<input value={current.alt} maxLength={100} onChange={event => onChange?.(items.map((item, i) => i === index ? { ...item, alt: event.target.value } : item))} placeholder="Describe this image" /></label><div><button type="button" disabled={index === 0} onClick={() => { const next = [...items]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; onChange?.(next); setIndex(index - 1); }}>Move earlier</button><button type="button" disabled={index === items.length - 1} onClick={() => { const next = [...items]; [next[index + 1], next[index]] = [next[index], next[index + 1]]; onChange?.(next); setIndex(index + 1); }}>Move later</button><button type="button" onClick={() => { onChange?.(items.filter((_, i) => i !== index)); setIndex(Math.max(0, index - 1)); setMessage("Removed from the Store presentation. The uploaded file itself is retained."); }}>Remove</button></div></div>}
    {editable && message && <p className="prospec-media-message" role="status">{message}</p>}
  </section>;
}
