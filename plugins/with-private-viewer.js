const { withMainActivity } = require("expo/config-plugins");
module.exports = config => withMainActivity(config, mod => {
  const anchor = "super.onCreate(null)";
  const flag = "window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)";
  const original = mod.modResults.contents;
  if (!original.includes(flag)) {
    if (!original.includes(anchor)) throw Error("Review MainActivity secure-window integration for this template");
    mod.modResults.contents = original.replace(anchor,flag + "\n    " + anchor);
  }
  return mod;
});
