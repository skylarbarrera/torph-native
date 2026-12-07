import React from "react";
import { Testbench } from "./testbench";
import { SideBySide } from "./side-by-side";
import { StyledParts } from "./styled-parts";
import { Native } from "./native";
import styles from "./app.module.css";

const PAGES = [
  { hash: "#/", label: "Testbench", Page: Testbench },
  { hash: "#/side-by-side", label: "Side by side", Page: SideBySide },
  { hash: "#/styled-parts", label: "Styled parts", Page: StyledParts },
  { hash: "#/native", label: "Native", Page: Native },
];

function useHash() {
  const [hash, setHash] = React.useState(location.hash || "#/");
  React.useEffect(() => {
    const on = () => setHash(location.hash || "#/");
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return hash;
}

export function App() {
  const hash = useHash();
  const current = PAGES.find((p) => p.hash === hash) ?? PAGES[0]!;
  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.left}>
          <a href="#/">
            <h1>&lt;TextMorph /&gt;</h1>
          </a>
          <p>Text continuity for interfaces on the web, iOS and Android.</p>
        </div>
        <nav className={styles.nav}>
          {PAGES.map((p) => (
            <a key={p.hash} href={p.hash} className={styles.link} aria-current={p === current ? "page" : undefined}>
              {p.label}
            </a>
          ))}
        </nav>
      </header>
      <current.Page />
    </div>
  );
}
