// After torph's site/src/components/codeblock: highlighted code that morphs when it changes.
import React from "react";
import { TextMorph } from "torph/react";
import { highlight, tokenize } from "./highlight";
import styles from "./styles.module.css";

const PLUGINS = [highlight()];

const Tokens = ({ code }: { code: string }) => (
  <>
    {tokenize(code).map(({ string, kind }, i) =>
      kind ? (
        <span key={i} data-kind={kind}>
          {string}
        </span>
      ) : (
        string
      ),
    )}
  </>
);

export function CodeBlock({ code, lang, morph }: { code: string; lang?: "bash" | "text"; morph?: boolean }) {
  const [mounted, setMounted] = React.useState(false);
  React.useLayoutEffect(() => setMounted(true), []);
  const plain = lang === "bash" || lang === "text";
  return (
    <div className={styles.container}>
      <pre>
        {plain ? (
          morph ? <TextMorph>{code}</TextMorph> : code
        ) : morph && mounted ? (
          <TextMorph plugins={PLUGINS}>{code}</TextMorph>
        ) : (
          <Tokens code={code} />
        )}
      </pre>
    </div>
  );
}

/** The same thing on each platform, one at a time, the code morphing between them. */
export function PlatformTabs({ tabs }: { tabs: { name: string; code: string }[] }) {
  const [at, setAt] = React.useState(0);
  return (
    <div className={styles.tabs}>
      <div className={styles.controls}>
        {tabs.map(({ name }, i) => (
          <button key={name} type="button" className={styles.button} aria-pressed={at === i} onClick={() => setAt(i)}>
            {name}
          </button>
        ))}
      </div>
      <CodeBlock code={tabs[at]!.code} morph />
    </div>
  );
}
