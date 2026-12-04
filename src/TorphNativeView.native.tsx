import { getHostComponent } from 'react-native-nitro-modules';
import type {
  TorphNativeMethods,
  TorphNativeProps,
} from './TorphNative.nitro';

const TorphNativeConfig = require('react-native-torph-native/nitrogen/generated/shared/json/TorphNativeConfig.json');

export const TorphNativeView = getHostComponent<
  TorphNativeProps,
  TorphNativeMethods
>('TorphNative', () => TorphNativeConfig);
