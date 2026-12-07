const fs = require('fs');
const path = require('path');
const { getDefaultConfig } = require('@react-native/metro-config');
const { withMetroConfig } = require('react-native-monorepo-config');

const root = path.resolve(__dirname, '../..');

/** @type {import('metro-config').MetroConfig} */
const config = withMetroConfig(getDefaultConfig(__dirname), {
  root,
  dirname: __dirname,
  // Resolve the library to its TypeScript source, so edits show up without a build.
  conditions: ['react-native-torph-native-source'],
});

// The motion tools write screenshots and builds under tools/: Metro watching them would reload
// the app mid-measurement (its "Refreshing…" banner lands on top of what is being compared).
const under = (dir) => new RegExp(`^${path.join(root, dir).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[/\\\\].*`);
const ignored = [under('tools/motion-compare/out'), under('site'), under('apps/swiftui-example'), under('apps/compose-example'), /[/\\]android[/\\]\.cxx[/\\].*/];
const blockList = config.resolver.blockList;
config.resolver.blockList = [...(Array.isArray(blockList) ? blockList : blockList ? [blockList] : []), ...ignored];

// LOCAL ONLY: `torph-example-local` is apps/react-native-example/local/index.tsx when that gitignored folder exists,
// else an empty module (src/local.ts reads it).
const localExtras = path.join(__dirname, 'local/index.tsx');
const resolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'torph-example-local') {
    return fs.existsSync(localExtras) ? { type: 'sourceFile', filePath: localExtras } : { type: 'empty' };
  }
  return (resolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
