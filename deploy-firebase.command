#!/bin/bash
# Mac: for the project owner, same as deploy-firebase.cmd. Publishes the Cloud
# Functions and the Firestore rules and indexes to the qareeb-b9a54 project. The first
# time it asks to sign in to Firebase.

# The update may rewrite this file while it runs: bash reads the whole
# function before running any of it.
main() {
  cd "$(dirname "$0")" || return 1
  bash scripts/update.sh || return 1
  bash scripts/install-libraries.sh firebase/functions || return 1
  cd firebase || return 1
  # The Firebase tool's version is fixed: 15.39.0 (10 Dec 2026) failed to
  # publish with "An unexpected error"; 15.37.0 is the one that worked.
  # Signs in to Firebase the first time (opens the browser: use the Google
  # account that owns the qareeb-b9a54 project); after that it only says who
  # is signed in.
  npx -y firebase-tools@15.37.0 login || return 1
  echo; echo "Publishing. If it asks a question, press Enter."
  npx -y firebase-tools@15.37.0 deploy --only functions,firestore:rules,firestore:indexes --project qareeb-b9a54 || return 1
  echo
  echo "Done. The Cloud Functions, the Firestore rules and indexes are published."
}
if ! main "$@"; then
  # Firebase writes why it failed to firebase-debug.log: show its end.
  for f in firebase/firebase-debug.log; do [ -f "$(dirname "$0")/$f" ] && { echo; echo "---- $f ----"; tail -n 30 "$(dirname "$0")/$f"; }; done
  echo; echo "Something went wrong. Take a screenshot of this window and send it."; read -r -p "Press Enter to close."; exit 1; fi
read -r -p "Press Enter to close."; exit 0
