// Only for the disposable emulator. The production entry point is unchanged.
const { getDefaultConfig } = require("expo/metro-config");
const Metro = require("metro");
const config = getDefaultConfig(process.cwd());
config.maxWorkers = 1;
config.watchFolders = [config.projectRoot, ...config.watchFolders];
const rewrite = config.server.rewriteRequestUrl;
config.server.rewriteRequestUrl = (url) => {
  if (url.includes(".virtual-metro-entry.bundle"))
    return url.replace(
      ".expo/.virtual-metro-entry.bundle",
      "tests/MediaScreen.bundle",
    );
  return rewrite ? rewrite(url) : url;
};
config.server.enhanceMiddleware = (metro) => (req,res,next) => {
  if(req.url === "/status") return res.end("packager-status:running");
  return metro(req,res,next);
};
config.server.port = 8081;
Metro.runServer(config, { host: "127.0.0.1", port: 8081 });
