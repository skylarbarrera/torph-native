export default {
  overrides: [
    {
      exclude: /\/node_modules\//,
      parserOpts: { plugins: ['decorators'] }, // Nitro v1 specs are decorated `declare class`es
  presets: ['module:react-native-builder-bob/babel-preset'],
    },
    {
      include: /\/node_modules\//,
      presets: ['module:@react-native/babel-preset'],
    },
  ],
};
