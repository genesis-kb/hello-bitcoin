// Book covers and conference badges from the redesign. The art is drawn in code (no images):
// the secp256k1-style curve y^2 = x^3 + 7 over F_223, and the genesis block hash.
import Link from "next/link";
import { CURVE_PATH } from "@/lib/curve";

const GENESIS = "000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f";
const XS = Array.from({ length: 8 }, (_, i) => 12.5 + 25 * i);

export function CurveArt({ color, width = 3.6, className = "" }: { color: string; width?: number; className?: string }) {
  return (
    <svg viewBox="-4 -4 230 230" preserveAspectRatio="xMidYMid meet" aria-hidden="true" className={className}>
      <path d={CURVE_PATH} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" />
    </svg>
  );
}

function HashArt({ className = "" }: { className?: string }) {
  const rows = Array.from({ length: 8 }, (_, r) => GENESIS.slice(r * 8, r * 8 + 8));
  return (
    <svg viewBox="0 0 200 216" preserveAspectRatio="xMidYMid meet" aria-hidden="true" className={className}>
      {/* the leading zeros are the proof of work: picked out in black */}
      <path d="M3 0H197a3 3 0 0 1 3 3V24a3 3 0 0 1-3 3H50V51a3 3 0 0 1-3 3H3a3 3 0 0 1-3-3V3a3 3 0 0 1 3-3Z" fill="#000000" />
      <g fontFamily="var(--font-mono)" fontSize="21" textAnchor="middle">
        {rows.map((row, r) =>
          row.split("").map((ch, i) => {
            const zero = r === 0 || (r === 1 && i < 2);
            return (
              <text key={`${r}-${i}`} x={XS[i]} y={27 * r + 19.5} fill={zero ? "var(--color-btc)" : "#000000"}>
                {ch}
              </text>
            );
          }),
        )}
      </g>
    </svg>
  );
}

type Book = { slug: string; title: string; author: string };

// Books with a fixed design from the mocks. Any other book gets one picked from its slug, so its cover
// looks the same on the dashboard, the shelf and its own page.
const DESIGN: Record<string, "curve" | "hash"> = {
  "programming-bitcoin": "curve",
  "grokking-bitcoin": "hash",
};

function designFor(slug: string): "curve" | "hash" {
  if (Object.hasOwn(DESIGN, slug)) return DESIGN[slug];
  let sum = 0;
  for (const ch of slug) sum += ch.charCodeAt(0);
  return sum % 2 === 0 ? "curve" : "hash";
}

/**
 * A book cover: the black curve design or the orange hash design.
 * With `standalone`, it's the large cover on the book's own page: not a link, rounded on the right.
 */
export function BookCover({
  book,
  standalone = false,
  className = "",
}: {
  book: Book;
  standalone?: boolean;
  className?: string;
}) {
  const dark = designFor(book.slug) === "curve";
  const cls = `relative flex aspect-[26/37] min-w-0 flex-col gap-3 overflow-hidden pb-4 pl-[26px] pr-4 pt-5 no-underline ${
    standalone ? "rounded-[3px_12px_12px_3px]" : "rounded-[3px_12px_0_0]"
  } ${dark ? "bg-ink text-white" : "bg-btc text-ink"} ${className}`;
  const inner = (
    <>
      <span aria-hidden="true" className={`absolute bottom-0 left-[9px] top-0 w-0.5 ${dark ? "bg-[#333]" : "bg-black/20"}`} />
      <span className="relative text-[clamp(18px,1.75vw,25px)] font-extrabold leading-[1.02] tracking-[-0.02em]">
        {book.title}
      </span>
      {dark ? (
        <CurveArt color="var(--color-btc)" className="min-h-0 w-full flex-1" />
      ) : (
        <HashArt className="min-h-0 w-full flex-1" />
      )}
      <span className={`relative text-[15px] font-medium ${dark ? "text-[#d4d4d4]" : "text-railtext"}`}>{book.author || "—"}</span>
    </>
  );
  if (standalone) {
    return (
      <div aria-hidden="true" className={cls}>
        {inner}
      </div>
    );
  }
  return (
    <Link href={`/book/?slug=${encodeURIComponent(book.slug)}`} className={cls}>
      {inner}
    </Link>
  );
}

type Conference = { slug: string; name: string; year: number | null };

function BadgeCard({ conf, tall }: { conf: Conference; tall: boolean }) {
  return (
    <span
      className={`flex flex-col self-stretch overflow-hidden rounded-[14px] border-[3px] border-ink bg-white ${tall ? "aspect-[20/27]" : "aspect-[20/21] sm:aspect-[20/27]"}`}
    >
      <span aria-hidden="true" className="mt-3.5 h-2.5 w-11 shrink-0 self-center rounded-md border-[2.5px] border-ink" />
      <span className="flex-auto px-3.5 pt-3 text-[19px] font-extrabold leading-[1.08] tracking-[-0.02em] sm:px-4 sm:pt-[18px] sm:text-[clamp(19px,1.95vw,28px)]">
        {conf.name}
      </span>
      <span className="bg-ink px-4 pb-[13px] pt-3 text-xl font-bold text-btc">{conf.year ?? "—"}</span>
    </span>
  );
}

/**
 * A conference badge hanging from a lanyard (a link to the conference). With `standalone`, it's the
 * badge on the conference's own page: no lanyard, not a link.
 */
export function ConferenceBadge({
  conf,
  standalone = false,
  strap = "h-6 sm:h-[92px]",
  className = "",
}: {
  conf: Conference;
  standalone?: boolean;
  /** Lanyard length classes. */
  strap?: string;
  className?: string;
}) {
  if (standalone) {
    return (
      <div aria-hidden="true" className={`flex min-w-0 flex-col ${className}`}>
        <BadgeCard conf={conf} tall />
      </div>
    );
  }
  return (
    <Link
      href={`/conference/?slug=${encodeURIComponent(conf.slug)}`}
      className={`flex min-w-0 flex-col items-center text-ink no-underline ${className}`}
    >
      <span aria-hidden="true" className={`w-4 bg-ink ${strap}`} />
      <span aria-hidden="true" className="-mt-0.5 h-3.5 w-8 rounded-[5px] border-[3px] border-ink" />
      <span className="-mt-[3px] flex flex-col self-stretch">
        <BadgeCard conf={conf} tall={false} />
      </span>
    </Link>
  );
}
