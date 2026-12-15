const expo = require("eslint-config-expo/flat");
module.exports = [
  ...expo,
  { ignores: ["design-reference/**", "dist/**", "android/**"] },
];
