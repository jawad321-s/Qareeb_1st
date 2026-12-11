#!/bin/bash
# Mac: same as firebase-account.cmd. Signs this computer's Firebase tool out
# and in again with the project's Google account (after its address changed,
# the old one stays shown until then). The browser opens: choose the account
# that owns qareeb-b9a54.
main() {
  cd "$(dirname "$0")" || return 1
  echo "Signing out of Firebase on this computer..."
  npx -y firebase-tools@15.37.0 logout
  echo; echo "Signing in. The browser opens: choose the project's Google account."
  npx -y firebase-tools@15.37.0 login || return 1
  echo; echo "Checking the account can reach the project:"
  npx -y firebase-tools@15.37.0 projects:list || return 1
  echo; echo "Done. If qareeb-b9a54 is in the list above, publishing works with this account."
}
if ! main "$@"; then echo; echo "Something went wrong. Take a screenshot of this window and send it."; read -r -p "Press Enter to close."; exit 1; fi
read -r -p "Press Enter to close."; exit 0
