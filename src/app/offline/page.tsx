import Link from "next/link";

export default function OfflinePage() {
  return (
    <main className="orderPage">
      <div className="orderWrap">
        <div className="orderHeader">
          <Link href="/" className="logo"><span className="logoMark">P</span><span>Prospec Group</span></Link>
        </div>
        <section className="orderCard confirm">
          <div className="confirmIcon">📶</div>
          <span className="kicker">Offline mode</span>
          <h1>Prospec Group is still here.</h1>
          <p>The Store can reopen on this device without an internet connection. You may see older product details until you reconnect and refresh.</p>
          <p>Previously loaded customer information remains available from this device. Supported customer requests and text messages can be saved in Firestore and queued for sync when your connection returns. Keep this page open until the request shows as synced.</p>
          <p>The owner Briefcase needs an internet connection to save shared business changes. Do not treat an offline owner edit as published.</p>
          <p>Sending photos or videos, Google sign-in, and other online services still need internet. If a request says “Sync needs attention”, reconnect and use its Retry sync action.</p>
          <p><strong>Before going offline:</strong> open the Store while connected so the latest pages and available images are ready on this device.</p>
          <div className="actions centered">
            <Link className="button buttonPrimary" href="/#service-order">Try customer journey</Link>
            <Link className="button buttonLight" href="/">Open home</Link>
          </div>
        </section>
      </div>
    </main>
  );
}
