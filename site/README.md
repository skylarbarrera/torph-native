# site

torph's web testbench beside torph-native, run locally: `bun install && bun run dev` (or `yarn site:dev` from the root).

- **Testbench:** torph's testbench (`src/testbench`, adapted from torph's site) on the repo's `packages/test-cases`, with the live web morph from torph's source. Each case also shows its iOS and Android results and recordings.
- **Side by side:** web, iOS and Android frames of the same morph on one clock.
- **Styled parts:** `figure()` and `markStyles`, with recordings from each platform.
- **Native:** the React Native, SwiftUI and Compose APIs.

torph is read from `~/src/torph`; set `TORPH_DIR` to use another checkout. Device results (`data/native-results.json`), frames (`public/frames`) and clips (`public/styled-parts`) were captured on iOS and Android devices.
