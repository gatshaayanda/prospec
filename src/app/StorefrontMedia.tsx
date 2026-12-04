"use client";

import { useState } from "react";
import { generateReactHelpers } from "@uploadthing/react";
import type { OurFileRouter } from "@/app/api/uploadthing/core";

const { useUploadThing } = generateReactHelpers<OurFileRouter>();
export type StorefrontMediaItem = { id: string; url: string; type: "image" | "video"; alt: string };
type Props = { items: StorefrontMediaItem[]; editable?: boolean; onChange?: (items: StorefrontMediaItem[]) => void };

export default function StorefrontMedia({ items, editable = false, onChange }: Props) {
  const [index, setIndex] = useState(0);
  const [message, setMessage] = useState("");
  const { startUpload, isUploading } = useUploadThing("adminMediaUploader", {
    onClientUploadComplete: files => {
      const file = files?.[0];
      const url = file?.ufsUrl || file?.url;
      if (!url || !onChange) { setMessage("Upload did not return a media URL. Nothing was added."); return; }
      const type = file.type.startsWith("video/") ? "video" : "image";
      onChange([...items, { id: crypto.randomUUID(), url, type, alt: file.name.replace(/\.[^.]+$/, "").slice(0, 100) }]);
      setMessage("Media uploaded. It will appear on the public Store after the shared save is confirmed.");
    },
    onUploadError: error => setMessage(error.message || "Upload failed. Existing media was kept.")
  });
  const current = items[index];
  if (!editable && !current) return null;
  return <section className={editable ? "prospec-store-media-editor" : "prospec-store-media"} aria-label={editable ? "Store presentation media editor" : "Store presentation"}>
    {editable && <div className="prospec-store-media-head"><div><span className="sd-kicker">PUBLIC STORE / PRESENTATION</span><strong>Storefront media</strong><small>Add up to 6 images, animated GIFs or videos. Customers can move through them manually.</small></div><label className="prospec-media-add">＋ Add image, GIF or video<input type="file" accept="image/*,video/*" disabled={isUploading || items.length >= 6} onChange={async event => { const file = event.target.files?.[0]; if (!file) return; const video = file.type.startsWith("video/"); const image = file.type.startsWith("image/"); const limit = video ? 16 : 4; if ((!video && !image) || file.size > limit * 1024 * 1024) { setMessage("Choose an image/GIF up to 4 MB or a video up to 16 MB."); event.target.value = ""; return; } setMessage("Uploading…"); try { await startUpload([file]); } catch { setMessage("Upload could not complete. Your existing presentation is unchanged."); } event.target.value = ""; }} /></label></div>}
    {editable && items.length === 0 && <p className="prospec-media-empty">No presentation media yet. The Store will keep its current text-led layout until you add media.</p>}
    {current && <div className="prospec-media-stage">{current.type === "video" ? <video src={current.url} controls playsInline preload="metadata" /> : <img src={current.url} alt={current.alt || "Prospec Group presentation"} />}</div>}
    {items.length > 1 && <div className="prospec-media-controls"><button type="button" onClick={() => setIndex(i => (i - 1 + items.length) % items.length)} aria-label="Previous media">←</button><span>{index + 1} / {items.length}</span><button type="button" onClick={() => setIndex(i => (i + 1) % items.length)} aria-label="Next media">→</button></div>}
    {editable && current && <div className="prospec-media-item-tools"><label>Image description<input value={current.alt} maxLength={100} onChange={event => onChange?.(items.map((item, i) => i === index ? { ...item, alt: event.target.value } : item))} placeholder="Describe this image" /></label><div><button type="button" disabled={index === 0} onClick={() => { const next = [...items]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; onChange?.(next); setIndex(index - 1); }}>Move earlier</button><button type="button" disabled={index === items.length - 1} onClick={() => { const next = [...items]; [next[index + 1], next[index]] = [next[index], next[index + 1]]; onChange?.(next); setIndex(index + 1); }}>Move later</button><button type="button" onClick={() => { onChange?.(items.filter((_, i) => i !== index)); setIndex(Math.max(0, index - 1)); setMessage("Removed from the Store presentation. The uploaded file itself is retained."); }}>Remove</button></div></div>}
    {editable && message && <p className="prospec-media-message" role="status">{message}</p>}
  </section>;
}
