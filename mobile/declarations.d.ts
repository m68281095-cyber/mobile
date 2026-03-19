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
  export const documentDirectory: string | null;
  export const cacheDirectory: string | null;
  export const bundleDirectory: string | null;

  export enum EncodingType {
    UTF8 = "utf8",
    Base64 = "base64",
  }

  export type DownloadProgressData = {
    totalBytesWritten: number;
    totalBytesExpectedToWrite: number;
  };

  export type FileSystemNetworkTaskProgressCallback<T> = (data: T) => void;

  export type FileInfo =
    | { exists: true; uri: string; size: number; isDirectory: boolean; modificationTime: number; md5?: string }
    | { exists: false; uri: string; size: undefined; isDirectory: false; modificationTime: undefined; md5: undefined };

  export type ReadingOptions = {
    encoding?: EncodingType | "utf8" | "base64";
    position?: number;
    length?: number;
  };

  export type WritingOptions = {
    encoding?: EncodingType | "utf8" | "base64";
  };

  export type DeletingOptions = { idempotent?: boolean };
  export type InfoOptions = { md5?: boolean; size?: boolean };
  export type RelocatingOptions = { from: string; to: string };
  export type MakeDirectoryOptions = { intermediates?: boolean };

  export type DownloadOptions = {
    md5?: boolean;
    cache?: boolean;
    headers?: Record<string, string>;
  };

  export type FileSystemDownloadResult = {
    uri: string;
    status: number;
    headers: Record<string, string>;
    md5?: string;
  };

  export function getInfoAsync(fileUri: string, options?: InfoOptions): Promise<FileInfo>;
  export function readAsStringAsync(fileUri: string, options?: ReadingOptions): Promise<string>;
  export function writeAsStringAsync(fileUri: string, contents: string, options?: WritingOptions): Promise<void>;
  export function deleteAsync(fileUri: string, options?: DeletingOptions): Promise<void>;
  export function moveAsync(options: RelocatingOptions): Promise<void>;
  export function copyAsync(options: RelocatingOptions): Promise<void>;
  export function makeDirectoryAsync(fileUri: string, options?: MakeDirectoryOptions): Promise<void>;
  export function readDirectoryAsync(fileUri: string): Promise<string[]>;
  export function downloadAsync(uri: string, fileUri: string, options?: DownloadOptions): Promise<FileSystemDownloadResult>;
  export function createDownloadResumable(
    uri: string,
    fileUri: string,
    options?: DownloadOptions,
    callback?: FileSystemNetworkTaskProgressCallback<DownloadProgressData>,
    resumeData?: string
  ): DownloadResumable;

  export class DownloadResumable {
    constructor(
      url: string,
      fileUri: string,
      options?: DownloadOptions,
      callback?: FileSystemNetworkTaskProgressCallback<DownloadProgressData>,
      resumeData?: string
    );
    downloadAsync(): Promise<FileSystemDownloadResult | undefined>;
    pauseAsync(): Promise<DownloadPauseState>;
    resumeAsync(): Promise<FileSystemDownloadResult | undefined>;
    savable(): DownloadPauseState;
  }

  export type DownloadPauseState = {
    url: string;
    fileUri: string;
    options?: DownloadOptions;
    resumeData?: string;
  };
}

declare module "react-native-blob-util" {
  const RNBlobUtil: any;
  export default RNBlobUtil;
}
