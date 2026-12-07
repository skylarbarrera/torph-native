const path = require('path');
const { getConfig } = require('react-native-builder-bob/babel-config');
const pkg = require('../../packages/torph-native/package.json');

const root = path.resolve(__dirname, '../../packages/torph-native');

module.exports = getConfig(
  {
    parserOpts: { plugins: ['decorators'] }, // Nitro v1 specs are decorated `declare class`es
  presets: ['module:@react-native/babel-preset'],
    // Worklets (Reanimated's UI-thread functions); must be the last plugin.
    plugins: ['react-native-worklets/plugin'],
  },
  { root, pkg }
);
