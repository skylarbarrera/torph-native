// The three ways to use torph-native, how to install it, and how it is checked against torph.
import { CodeBlock } from "./codeblock";
import styles from "./pages.module.css";

const APIS = [
  {
    name: "React Native",
    note: "A Nitro view with the same props as torph’s TextMorph.",
    code: `import {
  TextMorph,
  blur,
} from "react-native-torph-native";

<TextMorph style={{ fontSize: 32 }}>
  {label}
</TextMorph>

<TextMorph plugins={[blur()]}>
  {copied ? "Copied" : "Copy"}
</TextMorph>`,
  },
  {
    name: "SwiftUI",
    note: "TextMorph, or TextMorphView for UIKit.",
    code: `import TorphCore

TextMorph(label, style: TorphTextStyle(
  fontFamily: "Inter",
  fontSize: 32,
  fontWeight: 600
))

TextMorph(copied ? "Copied" : "Copy")
  .plugins([.blur()])`,
  },
  {
    name: "Compose",
    note: "TextMorph, or TextMorphView for Views.",
    code: `import torph.compose.TextMorph
import torph.core.*

TextMorph(
  label,
  style = TorphTextStyle(fontSize = 32f),
)

TextMorph(
  if (copied) "Copied" else "Copy",
  plugins = listOf(TorphPlugin.blur()),
)`,
  },
];

export function Native() {
  return (
    <div className={styles.page}>
      <section className={styles.intro}>
        <h2>Native</h2>
        <p>
          torph’s engine, ported to C++: segmenting, diffing, timing and every plugin’s motion, shared by iOS and
          Android. Each platform draws the frames with its own text stack, Core Text on iOS and{" "}
          <code>android.graphics</code> on Android.
        </p>
      </section>

      <div className={styles.apis}>
        {APIS.map((a) => (
          <section key={a.name} className={styles.api}>
            <h3>{a.name}</h3>
            <p>{a.note}</p>
            <CodeBlock code={a.code} />
          </section>
        ))}
      </div>

      <section className={styles.section}>
        <h2>Install</h2>
        <p>React Native 0.88 or later, on the New Architecture:</p>
        <CodeBlock lang="bash" code="npm install react-native-torph-native react-native-nitro-modules nitro-core" />
        <p>
          Without React Native, add <code>packages/torph-native</code> as a Swift package and depend on{" "}
          <code>TorphCore</code>, or include the <code>android-core</code> (Views) and <code>android-compose</code>{" "}
          (Compose) Gradle projects.
        </p>
        <p>
          24 of torph’s plugins are supported, with the same options. <code>glitch</code>, <code>redline</code>,{" "}
          <code>shatter</code> and <code>dissolve</code> are not yet.
        </p>
      </section>

      <section className={styles.section}>
        <h2>How it’s verified</h2>
        <ul className={styles.bullets}>
          <li>
            Goldens recorded from torph’s own source on a virtual clock. The engine replays each one and matches every
            box’s pose and every effect’s timing.
          </li>
          <li>torph’s 83 testbench checks, run against the engine’s segmentation.</li>
          <li>Each plugin compared frame by frame against torph in Chrome, on iOS and Android devices.</li>
        </ul>
      </section>
    </div>
  );
}
