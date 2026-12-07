const path = require('path');
const { getConfig } = require('react-native-builder-bob/babel-config');
const pkg = require('../../packages/torph-native/package.json');

const root = path.resolve(__dirname, '../../packages/torph-native');

module.exports = getConfig(
  {
    // Nitro specs are decorated `declare class`es.
    parserOpts: { plugins: ['decorators'] },
    presets: ['module:@react-native/babel-preset'],
    // Reanimated's worklets; must be the last plugin.
    plugins: ['react-native-worklets/plugin'],
  },
  { root, pkg }
);
