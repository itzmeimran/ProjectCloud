const { withAppBuildGradle } = require("expo/config-plugins");

module.exports = (config) =>
  withAppBuildGradle(config, (result) => {
    const argument = "-DCMAKE_OBJECT_PATH_MAX=250";
    if (!result.modResults.contents.includes(argument)) {
      result.modResults.contents += `
// Keep generated React Native object paths within the Windows Ninja limit.
if (System.getProperty('os.name').startsWith('Windows')) {
    def stagingRoot = findProperty('projectCloudCmakeStagingRoot')
    android {
        if (stagingRoot) {
            def checkoutKey = Integer.toUnsignedString(rootProject.projectDir.canonicalPath.hashCode(), 16)
            externalNativeBuild {
                cmake {
                    buildStagingDirectory new File(stagingRoot.toString(), checkoutKey)
                }
            }
        }
        defaultConfig {
            externalNativeBuild {
                cmake {
                    arguments '${argument}'
                }
            }
        }
    }
}
`;
    }
    return result;
  });
