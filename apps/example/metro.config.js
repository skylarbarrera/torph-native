const fs = require('fs');
const path = require('path');
const { getDefaultConfig } = require('@react-native/metro-config');
const { withMetroConfig } = require('react-native-monorepo-config');

const root = path.resolve(__dirname, '../..'); // the workspace root (packages/ + apps/)

/**
 * Metro configuration
 * https://facebook.github.io/metro/docs/configuration
 *
 * @type {import('metro-config').MetroConfig}
 */
const config = withMetroConfig(getDefaultConfig(__dirname), {
  root,
  dirname: __dirname,
  conditions: ['react-native-torph-native-source'],
});

// The motion tools write screenshots and builds under tools/: Metro watching them would reload
// the app mid-measurement (its "Refreshing…" banner lands on top of what is being compared).
const ignored = [/[/\\]tools[/\\]motion-compare[/\\]out[/\\].*/, /[/\\]android[/\\]\.cxx[/\\].*/];
const blockList = config.resolver.blockList;
config.resolver.blockList = [...(Array.isArray(blockList) ? blockList : blockList ? [blockList] : []), ...ignored];

// LOCAL ONLY: `torph-example-local` is apps/example/local/index.tsx when that gitignored folder
// exists, else an empty module (src/local.ts reads it).
const localExtras = path.join(__dirname, 'local/index.tsx');
const resolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'torph-example-local') {
    return fs.existsSync(localExtras) ? { type: 'sourceFile', filePath: localExtras } : { type: 'empty' };
  }
  return (resolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
