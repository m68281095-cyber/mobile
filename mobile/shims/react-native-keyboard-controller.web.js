'use strict';

var React = require('react');
var RN = require('react-native');

var ScrollView = RN.ScrollView;

function KeyboardAwareScrollView(props) {
  return React.createElement(ScrollView, props);
}

function KeyboardProvider(props) {
  return props.children || null;
}

function KeyboardAvoidingView(props) {
  return props.children || null;
}

module.exports = {
  KeyboardAwareScrollView: KeyboardAwareScrollView,
  KeyboardProvider: KeyboardProvider,
  KeyboardAvoidingView: KeyboardAvoidingView,
  __esModule: false,
};
