declare module "react-native-pdf" {
  import { Component } from "react";
  import { StyleProp, ViewStyle } from "react-native";

  interface Source {
    uri?: string;
    base64?: string;
    cache?: boolean;
  }

  interface PdfProps {
    source: Source;
    onLoadComplete?: (numberOfPages: number, filePath: string) => void;
    onPageChanged?: (page: number, numberOfPages: number) => void;
    onError?: (error: any) => void;
    onPressLink?: (uri: string) => void;
    style?: StyleProp<ViewStyle>;
    fitPolicy?: number;
    trustAllCerts?: boolean;
    [key: string]: any;
  }

  export default class Pdf extends Component<PdfProps> {}
}

declare module "expo-file-system/legacy" {
  export * from "expo-file-system";
}

declare module "react-native-blob-util" {
  const RNBlobUtil: any;
  export default RNBlobUtil;
}
