import type { AnchorHTMLAttributes, CSSProperties, ReactNode } from "react";
import { LocalizedLink } from "@/components/localized-link";
import type { TitleLine } from "@/lib/services-experience";
import { cn } from "@/lib/utils";

/** Flèche diagonale, retournée en arabe par `.svx-arrow`. */
export function Arrow({ size = 16 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 16 16" fill="none" className="svx-arrow">
      <path d="M4 12L12 4M12 4H5.5M12 4v6.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Signe et nom de la marque. */
export function Brand({ name }: { name: string }) {
  return (
    <span className="svx-brand">
      <span aria-hidden="true" className="svx-brand-mark" />
      <span className="svx-brand-name">{name}</span>
    </span>
  );
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn("svx-eyebrow svx-label", className)}>
      <span aria-hidden="true" />
      {children}
    </p>
  );
}

type PillProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href: string;
  tone?: "solid" | "paper" | "signal" | "ghost";
  small?: boolean;
  magnetic?: boolean;
  /** Mention lue par les lecteurs d'écran quand le lien ouvre un nouvel onglet. */
  newTab?: string;
};

/** Bouton pastille : lien interne localisé, ancre de page ou lien externe. */
export function Pill({ href, tone = "solid", small, magnetic, newTab, className, children, ...rest }: PillProps) {
  const props = {
    ...rest,
    className: cn("svx-btn", `svx-btn--${tone}`, small && "svx-btn--small", className),
    "data-magnetic": magnetic ? "" : undefined,
  };
  const content = (
    <>
      <span>
        {children}
        {newTab ? <span className="sr-only"> ({newTab})</span> : null}
      </span>
      <span className="svx-btn-chip">
        <Arrow />
      </span>
    </>
  );
  if (href.startsWith("/")) {
    return (
      <LocalizedLink href={href} {...props}>
        {content}
      </LocalizedLink>
    );
  }
  return (
    <a href={href} {...props} {...(newTab ? { target: "_blank", rel: "noopener noreferrer" } : null)}>
      {content}
    </a>
  );
}

/** Retard d'apparition d'un bloc `data-reveal`, en millisecondes. */
export function delay(milliseconds: number): CSSProperties {
  return { "--d": `${milliseconds}ms` } as CSSProperties;
}

/**
 * Titre de section composé en lignes. La ligne mise en valeur passe en
 * italique (naskh en arabe) sur un trait de surligneur.
 *
 * Les styles visibles sont portés par un bloc intérieur : les règles de titres
 * du site (`.site-main h1`, `h2`…) gardent la main sur la balise, sans
 * surenchère de spécificité.
 */
export function DisplayTitle({
  as: Tag = "h2",
  id,
  size,
  lines,
}: {
  as?: "h2" | "h3";
  id?: string;
  size: string;
  lines: ReadonlyArray<TitleLine>;
}) {
  return (
    <Tag id={id} className="svx-title">
      <span className={`svx-display svx-t-${size}`}>
        {lines.map((line, index) => (
          <span key={line.text} className="svx-line">
            <span className="svx-line-in" data-reveal="" style={delay(index * 110)}>
              {line.accent ? <span className="svx-accent svx-mark">{line.text}</span> : line.text}
            </span>{" "}
          </span>
        ))}
      </span>
    </Tag>
  );
}

/** Titre d'ouverture : les mots montent un à un, puis le surligneur se trace. */
export function HeroTitle({ lines }: { lines: ReadonlyArray<TitleLine> }) {
  const offsets = lines.map((_, index) =>
    lines.slice(0, index).reduce((total, line) => total + line.text.split(" ").length, 0),
  );
  return (
    <h1 className="svx-title">
      <span className="svx-display svx-t-hero">
        {lines.map((line, index) => {
          const words = line.text.split(" ").map((word, position) => (
            <span key={`${position}-${word}`}>
              {position > 0 ? " " : null}
              <span className="svx-word" style={{ "--i": offsets[index] + position } as CSSProperties}>
                {word}
              </span>
            </span>
          ));
          return (
            <span key={line.text} className="svx-line">
              {line.accent ? (
                <span className="svx-accent svx-mark svx-mark--drawn" style={{ "--i": offsets[index] } as CSSProperties}>
                  {words}
                </span>
              ) : (
                words
              )}{" "}
            </span>
          );
        })}
      </span>
    </h1>
  );
}
