const expo = require("eslint-config-expo/flat");
module.exports = [
  ...expo,
  {
    files: ["supabase/functions/**/*.ts", "storage/worker/**/*.ts"],
    rules: { "import/no-unresolved": ["error", { ignore: ["^npm:"] }] },
  },
  { ignores: ["design-reference/**", "dist/**", "android/**"] },
];
