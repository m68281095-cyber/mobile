'use strict';

var React = require('react');
var RN = require('react-native');

var Pdf = React.forwardRef(function Pdf(_ref, _ref2) {
  var style = _ref.style;
  return React.createElement(
    RN.View,
    { style: [{ alignItems: 'center', justifyContent: 'center', padding: 16 }, style] },
    React.createElement(
      RN.Text,
      { style: { color: '#64748B', fontSize: 13 } },
      'PDF viewer is only supported on mobile devices'
    )
  );
});

module.exports = Pdf;
module.exports.default = Pdf;
module.exports.__esModule = true;
