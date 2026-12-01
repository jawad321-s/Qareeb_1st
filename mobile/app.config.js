// Expo reads app.json first and passes it here as `config`.
//
// google-services.json (the Firebase Android app, needed for push
// notifications on Android) is not in the repository. Without it an Android
// build (EAS) still works: the app runs normally and the in-app notifications
// list works, only pushes don't reach Android phones. Put the file in mobile/
// to build with push.
const fs = require('fs');
const path = require('path');

module.exports = ({ config }) => {
  if (fs.existsSync(path.join(__dirname, 'google-services.json'))) return config;
  const { googleServicesFile, ...android } = config.android ?? {};
  return { ...config, android };
};
