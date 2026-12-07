const path = require('path');
const pkg = require('../../packages/torph-native/package.json');

module.exports = {
  dependencies: {
    [pkg.name]: {
      root: path.join(__dirname, '../../packages/torph-native'),
      platforms: {
        ios: {},
        android: {},
      },
    },
  },
};
