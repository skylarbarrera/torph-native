// What `figure()` and `markStyles` do that two morphs side by side can't: five cards, each with
// the same text as one morph with styled parts and as separate morphs. Clips are read from
// public/styled-parts/{ios,android}/manifest.json: `<slug>` for one morph, `<slug>-split` for two.
import React from "react";
import { PlatformTabs } from "./codeblock";
import code from "./codeblock/styles.module.css";
import styles from "./pages.module.css";

type Code = { rn: string; swift: string; kotlin: string };

type Example = {
  /** The clip's id in each platform's manifest; the two-morph clip is `<slug>-split`. */
  slug: string;
  title: string;
  /** What the card shows, in product terms. */
  context: string;
  values: string;
  caption: string;
  one: Code;
  split: Code;
};

// Colours as each platform writes them.
const GREY = { rn: '"rgba(255,255,255,0.5)"', swift: "UIColor(white: 1, alpha: 0.5)", kotlin: "0x80FFFFFF.toInt()" };
const WHITE = { rn: '"#fff"', swift: ".white", kotlin: "Color.WHITE" };

export const EXAMPLES: Example[] = [
  {
    slug: "shared-motion",
    title: "Shared motion",
    context: "Wallet balance",
    values: "$999.99 → $1,000.00 → $12,345.67",
    caption: "The cents slide as the dollars grow, in the same motion. Two morphs jump.",
    one: {
      rn: `const cents = { fontSize: 15, color: ${GREY.rn} };

<TextMorph
  plugins={[figure()]}
  markStyles={{ "figure.point": cents, "figure.fraction": cents }}
  style={{ fontSize: 28, color: ${WHITE.rn} }}
>
  {balance}
</TextMorph>`,
      swift: `let cents = TorphMarkStyle(fontSize: 15, color: ${GREY.swift})

TextMorph(balance, style: TorphTextStyle(fontSize: 28, color: ${WHITE.swift}))
  .plugins([.figure])
  .markStyle("figure.point", cents)
  .markStyle("figure.fraction", cents)`,
      kotlin: `val cents = TorphMarkStyle(fontSize = 15f, color = ${GREY.kotlin})

TextMorph(
  balance,
  style = TorphTextStyle(fontSize = 28f, color = ${WHITE.kotlin}),
  plugins = listOf(TorphPlugin.figure),
  markStyles = mapOf("figure.point" to cents, "figure.fraction" to cents),
)`,
    },
    split: {
      rn: `// "$1,000" and ".00": each morphs on its own.
<View style={{ flexDirection: "row", alignItems: "baseline" }}>
  <TextMorph style={{ fontSize: 28, color: ${WHITE.rn} }}>{dollars}</TextMorph>
  <TextMorph style={{ fontSize: 15, color: ${GREY.rn} }}>{cents}</TextMorph>
</View>`,
      swift: `// "$1,000" and ".00": each morphs on its own.
HStack(alignment: .firstTextBaseline, spacing: 0) {
  TextMorph(dollars, style: TorphTextStyle(fontSize: 28, color: ${WHITE.swift}))
  TextMorph(cents, style: TorphTextStyle(fontSize: 15, color: ${GREY.swift}))
}`,
      kotlin: `// "$1,000" and ".00": each morphs on its own.
Row(verticalAlignment = Alignment.Bottom) {
  TextMorph(dollars, style = TorphTextStyle(fontSize = 28f, color = ${WHITE.kotlin}))
  TextMorph(cents, style = TorphTextStyle(fontSize = 15f, color = ${GREY.kotlin}))
}`,
    },
  },
  {
    slug: "follows-meaning",
    title: "Styles follow meaning",
    context: "Price",
    values: "$12 → $12.5 → $1,204.10 → $9",
    caption: "The fraction stays styled however long the number gets, with no manual splitting.",
    one: {
      rn: `<TextMorph
  plugins={[figure()]}
  markStyles={{ "figure.fraction": { fontSize: 15, color: ${GREY.rn} } }}
  style={{ fontSize: 28, color: ${WHITE.rn} }}
>
  {price}
</TextMorph>`,
      swift: `TextMorph(price, style: TorphTextStyle(fontSize: 28, color: ${WHITE.swift}))
  .plugins([.figure])
  .markStyle("figure.fraction", TorphMarkStyle(fontSize: 15, color: ${GREY.swift}))`,
      kotlin: `TextMorph(
  price,
  style = TorphTextStyle(fontSize = 28f, color = ${WHITE.kotlin}),
  plugins = listOf(TorphPlugin.figure),
  markStyles = mapOf(
    "figure.fraction" to TorphMarkStyle(fontSize = 15f, color = ${GREY.kotlin}),
  ),
)`,
    },
    split: {
      rn: `// The app finds the fraction itself, for every value.
const [whole, fraction] = price.split(".");

<View style={{ flexDirection: "row", alignItems: "baseline" }}>
  <TextMorph style={{ fontSize: 28, color: ${WHITE.rn} }}>
    {fraction ? \`\${whole}.\` : whole}
  </TextMorph>
  <TextMorph style={{ fontSize: 15, color: ${GREY.rn} }}>{fraction ?? ""}</TextMorph>
</View>`,
      swift: `// The app finds the fraction itself, for every value.
let parts = price.split(separator: ".", maxSplits: 1).map(String.init)

HStack(alignment: .firstTextBaseline, spacing: 0) {
  TextMorph(parts.count > 1 ? parts[0] + "." : parts[0],
            style: TorphTextStyle(fontSize: 28, color: ${WHITE.swift}))
  TextMorph(parts.count > 1 ? parts[1] : "",
            style: TorphTextStyle(fontSize: 15, color: ${GREY.swift}))
}`,
      kotlin: `// The app finds the fraction itself, for every value.
val whole = price.substringBefore(".")
val fraction = price.substringAfter(".", "")

Row(verticalAlignment = Alignment.Bottom) {
  TextMorph(
    if (fraction.isEmpty()) whole else "$whole.",
    style = TorphTextStyle(fontSize = 28f, color = ${WHITE.kotlin}),
  )
  TextMorph(fraction, style = TorphTextStyle(fontSize = 15f, color = ${GREY.kotlin}))
}`,
    },
  },
  {
    slug: "sign-moves",
    title: "The sign moves",
    context: "Currency by locale",
    values: "$1,234.56 (en) → 1.234,56 € (de)",
    caption: "The currency sign moves from front to back in one morph, which two views can’t do.",
    one: {
      rn: `const sign = { fontSize: 15, color: ${GREY.rn} };

<TextMorph
  plugins={[figure()]}
  locale={locale}
  markStyles={{ "figure.prefix": sign, "figure.suffix": sign }}
  style={{ fontSize: 28, color: ${WHITE.rn} }}
>
  {amount}
</TextMorph>`,
      swift: `let sign = TorphMarkStyle(fontSize: 15, color: ${GREY.swift})

TextMorph(amount, style: TorphTextStyle(fontSize: 28, color: ${WHITE.swift}),
          options: TextMorphOptions(locale: locale))
  .plugins([.figure])
  .markStyle("figure.prefix", sign)
  .markStyle("figure.suffix", sign)`,
      kotlin: `val sign = TorphMarkStyle(fontSize = 15f, color = ${GREY.kotlin})

TextMorph(
  amount,
  style = TorphTextStyle(fontSize = 28f, color = ${WHITE.kotlin}),
  options = TextMorphOptions(locale = locale),
  plugins = listOf(TorphPlugin.figure),
  markStyles = mapOf("figure.prefix" to sign, "figure.suffix" to sign),
)`,
    },
    split: {
      rn: `// The sign is its own view, so it can't travel: it leaves
// one side and reappears on the other.
const sign = <TextMorph style={{ fontSize: 15, color: ${GREY.rn} }}>{symbol}</TextMorph>;

<View style={{ flexDirection: "row", alignItems: "baseline" }}>
  {before && sign}
  <TextMorph locale={locale} style={{ fontSize: 28, color: ${WHITE.rn} }}>{number}</TextMorph>
  {!before && sign}
</View>`,
      swift: `// The sign is its own view, so it can't travel: it leaves
// one side and reappears on the other.
let sign = TextMorph(symbol, style: TorphTextStyle(fontSize: 15, color: ${GREY.swift}))

HStack(alignment: .firstTextBaseline, spacing: 4) {
  if before { sign }
  TextMorph(number, style: TorphTextStyle(fontSize: 28, color: ${WHITE.swift}),
            options: TextMorphOptions(locale: locale))
  if !before { sign }
}`,
      kotlin: `// The sign is its own view, so it can't travel: it leaves
// one side and reappears on the other.
val sign = @Composable {
  TextMorph(symbol, style = TorphTextStyle(fontSize = 15f, color = ${GREY.kotlin}))
}

Row(verticalAlignment = Alignment.Bottom) {
  if (before) sign()
  TextMorph(
    number,
    style = TorphTextStyle(fontSize = 28f, color = ${WHITE.kotlin}),
    options = TextMorphOptions(locale = locale),
  )
  if (!before) sign()
}`,
    },
  },
  {
    slug: "one-sentence",
    title: "Numbers inside a sentence",
    context: "Task progress",
    values: "3 of 12 tasks done → 11 of 12 tasks done → All 12 tasks done",
    caption: "Numbers stand out inside text that wraps as one paragraph.",
    one: {
      rn: `const number = { fontSize: 22, fontWeight: "600", color: ${WHITE.rn} };

<TextMorph
  plugins={[figure()]}
  markStyles={{ "figure.whole": number, "figure.group": number }}
  style={{ width: 160, fontSize: 15, color: ${GREY.rn} }}
>
  {progress}
</TextMorph>`,
      swift: `let number = TorphMarkStyle(fontSize: 22, fontWeight: 600, color: ${WHITE.swift})

TextMorph(progress, style: TorphTextStyle(fontSize: 15, color: ${GREY.swift}))
  .plugins([.figure])
  .markStyle("figure.whole", number)
  .markStyle("figure.group", number)
  .frame(width: 160, alignment: .leading)`,
      kotlin: `val number = TorphMarkStyle(fontSize = 22f, fontWeight = 600, color = ${WHITE.kotlin})

TextMorph(
  progress,
  modifier = Modifier.width(160.dp),
  style = TorphTextStyle(fontSize = 15f, color = ${GREY.kotlin}),
  plugins = listOf(TorphPlugin.figure),
  markStyles = mapOf("figure.whole" to number, "figure.group" to number),
)`,
    },
    split: {
      rn: `// A morph per piece: each wraps as a block, and
// "All 12 tasks done" needs a different set of views.
// big, small: the number and word styles.
<View style={{ width: 160, flexDirection: "row", flexWrap: "wrap", alignItems: "baseline" }}>
  <TextMorph style={big}>{done}</TextMorph>
  <TextMorph style={small}> of </TextMorph>
  <TextMorph style={big}>{total}</TextMorph>
  <TextMorph style={small}> tasks done</TextMorph>
</View>`,
      swift: `// A morph per piece: each wraps as a block, and
// "All 12 tasks done" needs a different set of views.
// big, small: the number and word styles.
HStack(alignment: .firstTextBaseline, spacing: 0) {
  TextMorph(done, style: big)
  TextMorph(" of ", style: small)
  TextMorph(total, style: big)
  TextMorph(" tasks done", style: small)
}
.frame(width: 160, alignment: .leading)`,
      kotlin: `// A morph per piece: each wraps as a block, and
// "All 12 tasks done" needs a different set of views.
// big, small: the number and word styles.
FlowRow(modifier = Modifier.width(160.dp)) {
  TextMorph(done, style = big)
  TextMorph(" of ", style = small)
  TextMorph(total, style = big)
  TextMorph(" tasks done", style = small)
}`,
    },
  },
  {
    slug: "any-plugin",
    title: "Works with any plugin",
    context: "Odometer",
    values: "9.99 → 10.00 → 99.99 → 100.00",
    caption: "Digits roll across the styled boundary, carrying from cents into dollars.",
    one: {
      rn: `const cents = { fontSize: 15, color: ${GREY.rn} };

<TextMorph
  plugins={[odometer(), figure()]}
  markStyles={{ "figure.point": cents, "figure.fraction": cents }}
  style={{ fontSize: 28, color: ${WHITE.rn} }}
>
  {value}
</TextMorph>`,
      swift: `let cents = TorphMarkStyle(fontSize: 15, color: ${GREY.swift})

TextMorph(value, style: TorphTextStyle(fontSize: 28, color: ${WHITE.swift}))
  .plugins([.odometer(), .figure])
  .markStyle("figure.point", cents)
  .markStyle("figure.fraction", cents)`,
      kotlin: `val cents = TorphMarkStyle(fontSize = 15f, color = ${GREY.kotlin})

TextMorph(
  value,
  style = TorphTextStyle(fontSize = 28f, color = ${WHITE.kotlin}),
  plugins = listOf(TorphPlugin.odometer(), TorphPlugin.figure),
  markStyles = mapOf("figure.point" to cents, "figure.fraction" to cents),
)`,
    },
    split: {
      rn: `// Two odometers: each rolls alone, so the carry from
// cents into dollars isn't one motion.
<View style={{ flexDirection: "row", alignItems: "baseline" }}>
  <TextMorph plugins={[odometer()]} style={{ fontSize: 28, color: ${WHITE.rn} }}>
    {dollars}
  </TextMorph>
  <TextMorph plugins={[odometer()]} style={{ fontSize: 15, color: ${GREY.rn} }}>
    {cents}
  </TextMorph>
</View>`,
      swift: `// Two odometers: each rolls alone, so the carry from
// cents into dollars isn't one motion.
HStack(alignment: .firstTextBaseline, spacing: 0) {
  TextMorph(dollars, style: TorphTextStyle(fontSize: 28, color: ${WHITE.swift}))
    .plugins([.odometer()])
  TextMorph(cents, style: TorphTextStyle(fontSize: 15, color: ${GREY.swift}))
    .plugins([.odometer()])
}`,
      kotlin: `// Two odometers: each rolls alone, so the carry from
// cents into dollars isn't one motion.
Row(verticalAlignment = Alignment.Bottom) {
  TextMorph(
    dollars,
    style = TorphTextStyle(fontSize = 28f, color = ${WHITE.kotlin}),
    plugins = listOf(TorphPlugin.odometer()),
  )
  TextMorph(
    cents,
    style = TorphTextStyle(fontSize = 15f, color = ${GREY.kotlin}),
    plugins = listOf(TorphPlugin.odometer()),
  )
}`,
    },
  },
];

// ── Clips ──

const PLATFORMS = [
  { key: "ios", label: "iOS" },
  { key: "android", label: "Android" },
] as const;
type Platform = (typeof PLATFORMS)[number]["key"];
type Clips = Map<string, string>;

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// The recorder's manifest: a list (or { clips | examples | items }) of entries naming an example
// (id, slug, name, title or example) and its file (file, src, path, video or url), relative to the manifest.
function readManifest(json: unknown, base: string): Clips {
  const clips: Clips = new Map();
  const o = json as Record<string, unknown>;
  const list: unknown[] = Array.isArray(json)
    ? json
    : ((o?.clips ?? o?.examples ?? o?.items) as unknown[] | undefined) ??
      Object.entries(o ?? {}).map(([id, v]) => (typeof v === "string" ? { id, file: v } : { id, ...(v as object) }));
  if (!Array.isArray(list)) return clips;
  for (const entry of list) {
    const e = entry as Record<string, unknown>;
    const name = e.id ?? e.slug ?? e.name ?? e.title ?? e.example;
    const file = e.file ?? e.src ?? e.path ?? e.video ?? e.url;
    if (typeof name !== "string" || typeof file !== "string") continue;
    clips.set(slug(name), /^(https?:)?\//.test(file) ? file : `${base}${file}`);
  }
  return clips;
}

function clipFor(clips: Clips | undefined, slug: string) {
  return clips?.get(slug);
}

/** Each platform's clips; re-read every few seconds until every example has one. */
function useClips() {
  const [clips, setClips] = React.useState<Partial<Record<Platform, Clips>>>({});
  React.useEffect(() => {
    let live = true;
    let timer = 0;
    const load = async () => {
      const next: Partial<Record<Platform, Clips>> = {};
      for (const { key } of PLATFORMS) {
        const base = `${import.meta.env.BASE_URL}styled-parts/${key}/`;
        try {
          const r = await fetch(`${base}manifest.json`, { cache: "no-store" });
          const type = r.headers.get("content-type") ?? "";
          if (r.ok && !type.includes("html")) next[key] = readManifest(await r.json(), base);
        } catch {
          // Not recorded yet.
        }
      }
      if (!live) return;
      setClips(next);
      const done = PLATFORMS.every(({ key }) => EXAMPLES.every((e) => clipFor(next[key], e.slug) && clipFor(next[key], `${e.slug}-split`)));
      if (!done) timer = window.setTimeout(load, 8000);
    };
    load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, []);
  return clips;
}

function Clip({ src, label }: { src: string | undefined; label: string }) {
  return (
    <figure className={styles.clip}>
      <figcaption>{label}</figcaption>
      {!src ? (
        <div className={styles.clipEmpty}>Recording on its way</div>
      ) : /\.(webp|gif|png|apng|jpe?g)$/i.test(src) ? (
        <img src={src} alt={`${label} recording`} />
      ) : (
        <video src={src} autoPlay loop muted playsInline aria-label={`${label} recording`} />
      )}
    </figure>
  );
}

const MODES = [
  { key: "split", label: "Two morphs" },
  { key: "one", label: "One morph" },
] as const;
type Mode = (typeof MODES)[number]["key"];

function Card({ e, clips }: { e: Example; clips: Partial<Record<Platform, Clips>> }) {
  const [mode, setMode] = React.useState<Mode>("one");
  const snippet = mode === "one" ? e.one : e.split;
  const id = mode === "one" ? e.slug : `${e.slug}-split`;
  return (
    <section id={e.slug} className={styles.example}>
      <div className={styles.exampleHead}>
        <div className={styles.exampleTitle}>
          <h3>
            {e.title} <span>({e.context.toLowerCase()})</span>
          </h3>
          <div className={styles.modes} role="group" aria-label="Compare">
            {MODES.map((m) => (
              <button
                key={m.key}
                type="button"
                className={code.button}
                aria-pressed={mode === m.key}
                onClick={() => setMode(m.key)}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <p>{e.caption}</p>
        <p className={styles.values}>{e.values}</p>
      </div>
      <div className={styles.exampleBody}>
        <PlatformTabs
          tabs={[
            { name: "React Native", code: snippet.rn },
            { name: "SwiftUI", code: snippet.swift },
            { name: "Compose", code: snippet.kotlin },
          ]}
        />
        <div className={styles.clips}>
          {PLATFORMS.map((p) => (
            <Clip key={p.key} label={`${p.label} · ${mode === "one" ? "one morph" : "two morphs"}`} src={clipFor(clips[p.key], id)} />
          ))}
        </div>
      </div>
    </section>
  );
}

export function StyledParts() {
  const clips = useClips();
  return (
    <div className={styles.page}>
      <section className={styles.intro}>
        <h2>Styled parts</h2>
        <p>
          <code>figure()</code> names a number’s parts: prefix, whole, group, point, fraction and suffix.{" "}
          <code>markStyles</code> styles each part, and the text stays one morph. Each card below shows something that
          two morphs side by side can’t do.
        </p>
      </section>

      {EXAMPLES.map((e) => (
        <Card key={e.slug} e={e} clips={clips} />
      ))}
    </div>
  );
}
