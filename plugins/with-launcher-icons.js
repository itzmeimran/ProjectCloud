const { withAndroidManifest } = require("expo/config-plugins");

function addLauncherIcons(manifest) {
  const app = manifest.application[0];
  const main = app.activity.find((a) =>
    a.$["android:name"].endsWith(".MainActivity"),
  );
  if (!main) throw Error("Missing MainActivity");
  const isLauncher = (filter) =>
    filter.category?.some(
      (c) => c.$["android:name"] === "android.intent.category.LAUNCHER",
    );
  const aliases = (app["activity-alias"] ??= []);
  if (aliases.some((a) => a.$["android:name"] === ".ClassicLauncher")) return;
  const launcher = main["intent-filter"].find(isLauncher);
  if (!launcher) throw Error("Missing Android launcher intent");
  main["intent-filter"] = main["intent-filter"].filter((f) => !isLauncher(f));
  for (const [name, icon, enabled] of [
    ["ClassicLauncher", "@mipmap/ic_launcher", "true"],
    ["CloudLauncher", "@drawable/cloud_entry", "false"],
  ]) {
    aliases.push({
      $: {
        "android:name": "." + name,
        "android:exported": "true",
        "android:enabled": enabled,
        "android:targetActivity": main.$["android:name"],
        "android:icon": icon,
        "android:roundIcon": icon,
      },
      "intent-filter": [launcher],
    });
  }
}

module.exports = (config) =>
  withAndroidManifest(config, (result) => {
    addLauncherIcons(result.modResults.manifest);
    return result;
  });
module.exports.addLauncherIcons = addLauncherIcons;
