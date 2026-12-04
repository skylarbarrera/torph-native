import type { ViewProps } from 'react-native';

type Props = ViewProps & {
  color: string;
};

export function TorphNativeView(_props: Props): never {
  throw new Error(
    "'react-native-torph-native' is only supported on native platforms."
  );
}
