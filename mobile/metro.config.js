const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const config = getDefaultConfig(__dirname);

const webShims = {
  "react-native-pdf": path.resolve(__dirname, "shims/react-native-pdf.web.js"),
  "react-native-blob-util": path.resolve(__dirname, "shims/react-native-blob-util.web.js"),
  "react/compiler-runtime": path.resolve(__dirname, "shims/react-compiler-runtime.js"),
  "@react-native-community/slider": path.resolve(__dirname, "shims/react-native-community-slider.web.js"),
  "react-native-keyboard-controller": path.resolve(__dirname, "shims/react-native-keyboard-controller.web.js"),
};

const originalResolver = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === "web" && webShims[moduleName]) {
    return {
      filePath: webShims[moduleName],
      type: "sourceFile",
    };
  }
  if (originalResolver) {
    return originalResolver(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
