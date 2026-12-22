"use client";

import { useEffect, useId, useRef, useState, type ComponentProps, type CSSProperties } from "react";
import { MarqueePauseButton } from "@/components/marquee-pause-button";
import { trackEvent } from "@/lib/analytics";
import { whatsappLink } from "@/lib/utils";
import { PriceFigure } from "./price";
import { Pill } from "./ui";

/** Lien WhatsApp avec message prérempli et mesure du clic (jamais de contenu saisi). */
export function WhatsAppPill({ source, ...props }: ComponentProps<typeof Pill> & { source: string }) {
  return <Pill {...props} onClick={() => trackEvent({ name: "whatsapp_click", source })} />;
}

/** Bandeau des noms de services, avec pause au clavier et au toucher (WCAG 2.2.2). */
export function NamesMarquee({ names, label, ar }: { names: ReadonlyArray<string>; label: string; ar: boolean }) {
  const [paused, setPaused] = useState(false);
  return (
    <div className="svx-marquee" data-paused={paused || undefined}>
      <MarqueePauseButton paused={paused} onToggle={() => setPaused((value) => !value)} ar={ar} label={label} className="svx-marquee-pause" />
      <div aria-hidden="true" className="svx-marquee-track">
        {[0, 1].map((copy) => (
          <div key={copy}>
            {names.map((name) => (
              <span key={name} className="svx-display">
                {name}
                <i />
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Questions en accordéon : une réponse ouverte à la fois. */
export function FaqList({ items }: { items: ReadonlyArray<{ question: string; answer: string }> }) {
  const [open, setOpen] = useState(0);
  const base = useId();
  return (
    <div className="svx-faq">
      {items.map((item, index) => {
        const on = open === index;
        return (
          <div key={item.question} className="svx-faq-item" data-open={on || undefined} data-reveal="">
            <h3>
              <button
                type="button"
                id={`${base}-q${index}`}
                aria-expanded={on}
                aria-controls={`${base}-a${index}`}
                onClick={() => setOpen(on ? -1 : index)}
              >
                <span aria-hidden="true" className="svx-label svx-num">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="svx-display">{item.question}</span>
                <span aria-hidden="true" className="svx-faq-sign" />
              </button>
            </h3>
            <div id={`${base}-a${index}`} role="region" aria-labelledby={`${base}-q${index}`} className="svx-faq-panel">
              <div>
                <p>{item.answer}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export interface QuoteTexts {
  pick: string;
  brief: string;
  placeholder: string;
  send: string;
  note: string;
  privacy: string;
  /** « Services sélectionnés : {count} », annoncé aux lecteurs d'écran. */
  selected: string;
  general: string;
  /** Message WhatsApp, avec `{services}`. */
  greeting: string;
  details: string;
  separator: string;
  newTab: string;
}

/**
 * Demande de devis : services cochés et description courte composent un message
 * WhatsApp. Rien n'est envoyé ni stocké par le site. C'est un lien et non un
 * formulaire vers wa.me, que la politique de sécurité (`form-action 'self'`)
 * bloquerait.
 */
export function QuoteBuilder({
  services,
  whatsapp,
  texts,
}: {
  services: ReadonlyArray<{ id: string; title: string; tint: string; priceUsd: number }>;
  whatsapp: string;
  texts: QuoteTexts;
}) {
  const [picked, setPicked] = useState<ReadonlyArray<string>>([]);
  const [brief, setBrief] = useState("");
  const briefId = useId();

  const names = services.filter((service) => picked.includes(service.id)).map((service) => service.title);
  const opening = names.length > 0 ? texts.greeting.replace("{services}", () => names.join(texts.separator)) : texts.general;
  const message = brief.trim() ? `${opening}\n${texts.details}: ${brief.trim()}` : opening;

  const toggle = (id: string) =>
    setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));

  return (
    <div className="svx-quote">
      <fieldset>
        <legend className="svx-label">{texts.pick}</legend>
        <div className="svx-quote-options">
          {services.map((service) => (
            <button
              key={service.id}
              type="button"
              aria-pressed={picked.includes(service.id)}
              onClick={() => toggle(service.id)}
              style={{ "--svx-tint": service.tint } as CSSProperties}
            >
              <span aria-hidden="true" className="svx-quote-tick">
                <svg width="9" height="9" viewBox="0 0 12 12" fill="none">
                  <path d="M2.5 6.3l2.4 2.4 4.6-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              {service.title}
              <PriceFigure usd={service.priceUsd} />
            </button>
          ))}
        </div>
        <p className="sr-only" aria-live="polite">
          {texts.selected.replace("{count}", String(picked.length))}
        </p>
      </fieldset>

      <div className="svx-quote-brief">
        <label htmlFor={briefId} className="svx-label">
          {texts.brief}
        </label>
        <textarea
          id={briefId}
          name="brief"
          autoComplete="off"
          rows={3}
          maxLength={500}
          value={brief}
          onChange={(event) => setBrief(event.target.value)}
          placeholder={texts.placeholder}
          aria-describedby={`${briefId}-privacy`}
          className="svx-textarea"
        />
        <p id={`${briefId}-privacy`}>{texts.privacy}</p>
      </div>

      <div className="svx-quote-send">
        <WhatsAppPill href={whatsappLink(whatsapp, message)} source="services-quote" tone="paper" newTab={texts.newTab}>
          {texts.send}
        </WhatsAppPill>
        <p>{texts.note}</p>
      </div>
    </div>
  );
}

/** Copie d'une coordonnée, avec confirmation visible et annoncée. */
export function CopyButton({ value, label, done }: { value: string; label: string; done: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return; // Presse-papiers refusé : l'adresse reste lisible et sélectionnable.
    }
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button type="button" className="svx-copy" onClick={copy} aria-label={`${label} — ${value}`}>
      <span aria-live="polite">{copied ? done : label}</span>
    </button>
  );
}
