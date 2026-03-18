'use strict';
import React from 'react';
import { View } from 'react-native';

export default function Slider({ style, ...props }) {
  return React.createElement(View, { style: [{ height: 40 }, style] });
}
