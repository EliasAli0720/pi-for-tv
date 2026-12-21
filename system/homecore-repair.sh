#!/bin/sh
# HomeCore's backend may restart nothing. It writes one word into /run/homecore/repair, homecore-repair.path sees the file and this runs as root.
# The word only chooses one of the two lines at the end. Nothing from the file is ever run or passed on.
f=/run/homecore/repair
what=$(timeout 5 head -c 7 "$f" 2>/dev/null)        # 7 bytes and 5 seconds, whatever was put there
rm -rf "$f"                                         # before anything else, so that a wish is done once
case "${what%%[[:space:]]*}" in                     # the first word
  # try-restart does nothing if the screen is not running: the desktop that somebody wanted to see stays.
  screen) u=$(stat -c %U /srv/homecore)             # whose screen it is: deploy.sh gives the media folder to that user
    exec setpriv --reuid "$u" --regid "$u" --init-groups env XDG_RUNTIME_DIR="/run/user/$(id -u "$u")" systemctl --user --no-block try-restart homecore-ui.service ;;
  pi) exec systemctl reboot ;;
esac
