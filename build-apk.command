#!/bin/bash
# Mac: double-click to build an Android APK of the Qareeb app on Expo's
# servers (same as build-apk.cmd): EAS Build, the "preview" profile in
# mobile/eas.json. Gets the latest version from GitHub first. Uses the Expo
# account signed in on this computer: the team account, project-2026-2027.

# The update may rewrite this file while it runs: bash reads the whole
# function before running any of it.
main() {
  cd "$(dirname "$0")" || return 1
  bash scripts/update.sh || return 1
  bash scripts/install-libraries.sh mobile || return 1
  cd mobile || return 1
  if ! npx expo whoami >/dev/null 2>&1; then
    echo
    echo "Sign in to Expo with the team account project-2026-2027."
    npx expo login
  fi
  echo
  echo "Expo account on this computer:"
  npx expo whoami
  echo
  echo "Building the APK on Expo's servers. It can wait in a queue first, and"
  echo "usually takes 10 to 30 minutes."
  echo "When it is done, open the link it shows on the Android phone to install"
  echo "the app. The build also appears at expo.dev, project qareeb, Builds."
  echo
  # No questions asked: it doesn't offer to run the app on an emulator,
  # which needs Android Studio on this computer.
  npx -y eas-cli@latest build --platform android --profile preview --non-interactive || return 1
  read -r -p "Press Enter to close."
}
if ! main "$@"; then echo; echo "Something went wrong. Take a screenshot of this window and send it."; read -r -p "Press Enter to close."; exit 1; fi; exit 0
