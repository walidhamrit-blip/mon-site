"use client";

/**
 * Diagnostic TEMPORAIRE et LECTURE SEULE des images de /tg.
 * Actif uniquement avec `?perf=1`. Aucune donnée personnelle : seules les
 * noms de fichiers d'assets publics et des mesures numériques sont relevés.
 * Réversible : ne touche ni aux images, ni aux composants, ni aux styles.
 */
function renderImgDiagnostics(): void {
  const OVERLAY_ID = "tg-img-diag-overlay";
  const previous = document.getElementById(OVERLAY_ID);
  if (previous) previous.remove();

  type Status = "ok" | "erreur-vide" | "dimensions-zero" | "css-invisible" | "chargement";
  interface ImgRow {
    i: number;
    zone: "bande" | "grille" | "autre";
    fichier: string;
    src: boolean;
    cur: boolean;
    via: "currentSrc" | "src" | "vide";
    complete: boolean;
    natural: string;
    rect: string;
    parent: string;
    disp: string;
    vis: string;
    op: string;
    status: Status;
  }

  const classify = (img: HTMLImageElement): ImgRow["zone"] => {
    if (img.closest('[class*="brandTile"]')) return "bande";
    if (img.closest('[class*="cover"]')) return "grille";
    return "autre";
  };

  // Seul le nom de fichier est exposé, jamais l'URL complète (pas de fuite).
  const fileName = (src: string): string => {
    try {
      const u = new URL(src, location.href);
      let path = u.pathname;
      if (u.pathname === "/_next/image") {
        const inner = u.searchParams.get("url");
        if (inner) path = new URL(inner, location.href).pathname;
      }
      return (path.split("/").pop() || path).slice(0, 60);
    } catch {
      return "(inconnu)";
    }
  };

  const imgs = Array.from(document.querySelectorAll("img"));
  const rows = imgs
    .map((el, i): ImgRow | null => {
      const img = el as HTMLImageElement;
      const srcAttr = img.getAttribute("src") || "";
      const current = img.currentSrc || "";
      // Lecture seule : exclure les photos utilisateur (CDN Telegram) — aucune donnée sensible.
      if (/^data:/.test(srcAttr) || /telegram\.org|t\.me|web\.t\.me/.test(srcAttr)) return null;
      const util = current || srcAttr;
      const r = img.getBoundingClientRect();
      const pr = img.parentElement ? img.parentElement.getBoundingClientRect() : null;
      const cs = getComputedStyle(img);
      const w = Math.round(r.width);
      const h = Math.round(r.height);
      const pw = pr ? Math.round(pr.width) : 0;
      const ph = pr ? Math.round(pr.height) : 0;
      const complete = img.complete;
      const nw = img.naturalWidth;
      const nh = img.naturalHeight;
      let status: Status;
      if (!complete) status = "chargement";
      else if (nw === 0) status = "erreur-vide";
      else if (w === 0 || h === 0) status = "dimensions-zero";
      else if (cs.visibility === "hidden" || cs.opacity === "0") status = "css-invisible";
      else status = "ok";
      return {
        i,
        zone: classify(img),
        fichier: fileName(util),
        src: srcAttr.length > 0,
        cur: current.length > 0,
        via: current ? "currentSrc" : srcAttr ? "src" : "vide",
        complete,
        natural: `${nw}x${nh}`,
        rect: `${w}x${h}`,
        parent: `${pw}x${ph}`,
        disp: cs.display,
        vis: cs.visibility,
        op: cs.opacity,
        status,
      };
    })
    .filter((r): r is ImgRow => r !== null);

  // Totaux GLOBALISÉS distincts : le nombre réel d'images, sans supposer
  // un nombre fixe (le catalogue peut être vide ou plus grand).
  const totalImgs = imgs.length;
  const exclusData = imgs.filter((el) => /^data:/.test(el.getAttribute("src") || "")).length;
  const exclusTelegram = imgs.filter((el) =>
    /telegram\.org|t\.me|web\.t\.me/.test(el.getAttribute("src") || ""),
  ).length;
  const contenantsBande = document.querySelectorAll('[class*="brandTile"]').length;
  const contenantsGrille = document.querySelectorAll('[class*="cover"]').length;
  const totals: Record<"bande" | "grille" | "autre", number> = { bande: 0, grille: 0, autre: 0 };
  for (const row of rows) totals[row.zone] += 1;

  const counters: Record<
    "bande" | "grille",
    { détectées: number; chargées: number; erreur: number; dimensions: number; invisibles: number }
  > = {
    bande: { détectées: 0, chargées: 0, erreur: 0, dimensions: 0, invisibles: 0 },
    grille: { détectées: 0, chargées: 0, erreur: 0, dimensions: 0, invisibles: 0 },
  };
  for (const row of rows) {
    if (row.zone !== "bande" && row.zone !== "grille") continue;
    const c = counters[row.zone];
    c.détectées += 1;
    if (row.status === "ok") c.chargées += 1;
    else if (row.status === "erreur-vide") c.erreur += 1;
    else if (row.status === "dimensions-zero") c.dimensions += 1;
    else if (row.status === "css-invisible") c.invisibles += 1;
  }

  const overlay = document.createElement("div");
  overlay.id = OVERLAY_ID;
  overlay.style.cssText =
    "position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.95);color:#cfe;" +
    "font:12px/1.5 ui-monospace,Menlo,Consolas,monospace;padding:14px;overflow:auto;box-sizing:border-box;";

  const header = document.createElement("div");
  header.style.cssText =
    "display:flex;justify-content:space-between;align-items:center;gap:12px;" +
    "margin-bottom:10px;border-bottom:1px solid #3a5;padding-bottom:8px;";
  const title = document.createElement("strong");
  title.style.color = "#6f6";
  title.textContent = "TG IMG DIAG — lecture seule (?perf=1)";
  header.appendChild(title);
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.textContent = "Fermer ✕";
  closeBtn.style.cssText =
    "background:#234;color:#cfe;border:1px solid #4a7;border-radius:6px;" +
    "padding:4px 12px;font:inherit;cursor:pointer;";
  closeBtn.onclick = () => overlay.remove();
  header.appendChild(closeBtn);
  overlay.appendChild(header);

  const summary = document.createElement("div");
  summary.style.cssText = "margin-bottom:10px;white-space:pre;";
  const zoneLabel = (z: "bande" | "grille") => (z === "bande" ? "BANDEAU" : "GRILLE");
  summary.textContent =
    "Compteurs\n" +
    `TOTAL <img> : ${totalImgs} (bande=${totals.bande}, grille=${totals.grille}, autre=${totals.autre})\n` +
    `Exclus : data:=${exclusData}, telegram=${exclusTelegram}\n` +
    `Contenus : bandeau=${contenantsBande}, grille=${contenantsGrille}\n` +
    (["bande", "grille"] as const)
      .map((z) => {
        const c = counters[z];
        return `${zoneLabel(z)} : détectées=${c.détectées}, chargées=${c.chargées}, ` +
          `erreur=${c.erreur}, dimensions=${c.dimensions}, invisibles=${c.invisibles}`;
      })
      .join("\n");
  overlay.appendChild(summary);

  const list = document.createElement("div");
  list.style.cssText = "white-space:pre;";
  const statusLabel = (s: Status): string => {
    switch (s) {
      case "ok": return "OK";
      case "erreur-vide": return "ERREUR/VIDE";
      case "dimensions-zero": return "DIMENSIONS=0";
      case "css-invisible": return "CSS-INVISIBLE";
      case "chargement": return "CHARGEMENT";
    }
  };
  list.textContent = rows
    .map(
      (r) =>
        `[${r.zone.toUpperCase()}] #${r.i} -> ${statusLabel(r.status)}\n` +
        `   fichier=${r.fichier} src=${r.src ? "ok" : "absent"} cur=${r.cur ? "ok" : "absent"} via=${r.via}\n` +
        `   complete=${r.complete} natural=${r.natural} rect=${r.rect} parent=${r.parent}\n` +
        `   disp=${r.disp} vis=${r.vis} op=${r.op}`,
    )
    .join("\n");
  overlay.appendChild(list);
  document.body.appendChild(overlay);
}

/** Opt-in DevTools diagnostics: /tg?perf=1. No beacon, cookies or user data. */
export function startMiniAppDiagnostics(): () => void {
  if (new URLSearchParams(location.search).get("perf") !== "1") return () => {};
  performance.mark("tg_hydrated");
  // Diagnostic images : état immédiat, puis redos après `load` et différés,
  // sans supposer que l'événement `load` n'a pas déjà été déclenché.
  const timers: number[] = [];
  const listeners: Array<{ target: EventTarget; type: string; handler: () => void }> = [];
  const schedule = (ms: number) => {
    const id = window.setTimeout(renderImgDiagnostics, ms);
    timers.push(id);
  };
  renderImgDiagnostics(); // 1) hydratation
  schedule(1500); // 2) filet intermédiaire
  schedule(3000); // 3) filet différé
  const runAfterLoad = () => renderImgDiagnostics();
  if (document.readyState === "complete") {
    runAfterLoad(); // `load` déjà passé → on ne l'attend pas, on passe au différé.
  } else {
    window.addEventListener("load", runAfterLoad, { once: true });
    listeners.push({ target: window, type: "load", handler: runAfterLoad });
  }
  const vitals: Record<string, number> = {};
  const observers: PerformanceObserver[] = [];
  for (const type of ["paint", "largest-contentful-paint", "longtask"]) {
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (type === "paint") vitals[entry.name] = entry.startTime;
          if (type === "largest-contentful-paint") vitals.lcpMs = entry.startTime;
          if (type === "longtask") vitals.longTasksMs = (vitals.longTasksMs ?? 0) + entry.duration;
        }
      });
      observer.observe({ type, buffered: true });
      observers.push(observer);
    } catch { /* Old WebViews do not implement every observer type. */ }
  }
  const snapshot = () => {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const resources = (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
      .filter((entry) => ["img", "script", "link", "css", "fetch"].includes(entry.initiatorType))
      .map((entry) => {
        const url = new URL(entry.name);
        const image = entry.initiatorType === "img" || /\.(webp|png|jpe?g|avif)$/.test(url.pathname);
        const original = url.pathname === "/_next/image" ? url.searchParams.get("url") : null;
        const publicAsset = original && /^\/(game-covers|digital-products|telegram-mini-app)\/[^?#]+$/.test(original) ? original : null;
        return {
          // Strip queries and remote paths: never expose signed URLs or tokens.
          resource: publicAsset ?? (url.origin === location.origin ? url.pathname : url.hostname),
          kind: image ? "image" : entry.initiatorType,
          durationMs: entry.duration, startMs: entry.startTime,
          bytes: entry.transferSize, responseEndMs: entry.responseEnd,
        };
      });
    return {
      version: 1,
      navigation: nav ? {
        ttfbMs: nav.responseStart - nav.startTime,
        serverWaitMs: nav.responseStart - nav.requestStart,
        dnsMs: nav.domainLookupEnd - nav.domainLookupStart,
        connectMs: nav.connectEnd - nav.connectStart,
        downloadMs: nav.responseEnd - nav.responseStart,
        domContentLoadedMs: nav.domContentLoadedEventEnd,
        loadMs: nav.loadEventEnd,
        transferBytes: nav.transferSize,
      } : null,
      hydratedMs: performance.getEntriesByName("tg_hydrated")[0]?.startTime,
      telegramReadyMs: performance.getEntriesByName("tg_sdk_ready")[0]?.startTime,
      vitals: { ...vitals },
      serverTiming: document.querySelector('meta[name="nokhba-tg-server-timing"]')?.getAttribute("content"),
      resources,
      slowest: [...resources].sort((a, b) => b.durationMs - a.durationMs).slice(0, 10),
      // Zero transferSize may mean browser cache OR cross-origin timing restrictions.
      note: "Client clock only. Zero bytes does not prove a cache hit. Server stages may overlap.",
    };
  };
  const target = window as Window & { nokhbaTgPerformance?: typeof snapshot };
  target.nokhbaTgPerformance = snapshot;
  return () => {
    document.getElementById("tg-img-diag-overlay")?.remove();
    timers.forEach((id) => window.clearTimeout(id));
    listeners.forEach((l) => l.target.removeEventListener(l.type, l.handler));
    observers.forEach((observer) => observer.disconnect());
    delete target.nokhbaTgPerformance;
  };
}
