import type {
  HybridView,
  HybridViewMethods,
  HybridViewProps,
} from 'react-native-nitro-modules';

export interface TorphNativeProps extends HybridViewProps {
  color: string;
}
export interface TorphNativeMethods extends HybridViewMethods {}

export type TorphNative = HybridView<
  TorphNativeProps,
  TorphNativeMethods
>;
