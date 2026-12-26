module.exports = ({config}) => {
  const file = process.env.PROJECT_CLOUD_FIREBASE;
  if (file) config.android.googleServicesFile = file;
  return config;
};
