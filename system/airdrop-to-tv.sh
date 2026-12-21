#!/bin/zsh
# AirDrop to the TV. Runs on the Mac: what AirDrop puts in Downloads from now on goes to the Pi,
# pictures to Photos, music to Music, videos to Family videos. Other files and other downloads stay where they are.
# Files in Downloads are only read. iPhone pictures (HEIC) become JPEG and videos 1080p H.264, the TV plays no HEVC.
# macOS lets a background job read Downloads only with the user's yes. The small app HomeCore AirDrop starts this script,
# so that yes is for this app alone, not for every zsh script.
#   system/airdrop-to-tv.sh install     sets it up as a LaunchAgent, AirDrops from before stay on the Mac
#   system/airdrop-to-tv.sh uninstall   takes it away
set -u
HERE="$HOME/Library/Application Support/HomeCore"
AGENT="$HOME/Library/LaunchAgents/com.homecore.airdrop.plist"
SENT="$HERE/airdrop-sent"                       # one line per file sent: arrival time and name

case ${1-} in
install)
  mkdir -p "$HERE" "${AGENT:h}"
  source "${0:A:h}/local.env" && [[ -n ${PI-} ]] || { print -u2 "Write the SSH name of your Pi into system/local.env, see system/local.env.example"; exit 1; }
  print -r -- "$PI" > "$HERE/pi"                   # the script runs from its copy here, far from system/local.env
  install -m 755 "$0" "$HERE/airdrop-to-tv.sh"
  APP="$HERE/HomeCore AirDrop.app"
  mkdir -p "$APP/Contents/MacOS"
  cat > "$APP/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>com.homecore.airdrop</string>
  <key>CFBundleName</key><string>HomeCore AirDrop</string>
  <key>CFBundleExecutable</key><string>airdrop</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSUIElement</key><true/>
  <key>NSDownloadsFolderUsageDescription</key><string>Sends what you AirDrop to the TV.</string>
</dict></plist>
EOF
  cc -O2 -x c -o "$APP/Contents/MacOS/airdrop" - <<'EOF'
#include <spawn.h>
#include <sys/wait.h>
extern char **environ;
int main(int argc, char **argv) {          /* runs argv[1...] as its own child, so macOS asks about this app */
  pid_t pid; int status;
  if (argc < 2 || posix_spawn(&pid, argv[1], 0, 0, argv + 1, environ) || waitpid(pid, &status, 0) < 0) return 1;
  return WIFEXITED(status) ? WEXITSTATUS(status) : 1;
}
EOF
  codesign -f -s - "$APP"
  [[ -e "$HERE/airdrop-since" ]] || date +%s > "$HERE/airdrop-since"
  cat > "$AGENT" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.homecore.airdrop</string>
  <key>ProgramArguments</key><array><string>$APP/Contents/MacOS/airdrop</string><string>/bin/zsh</string><string>$HERE/airdrop-to-tv.sh</string></array>
  <key>WatchPaths</key><array><string>$HOME/Downloads</string></array>
  <key>StartInterval</key><integer>300</integer>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/homecore-airdrop.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/homecore-airdrop.log</string>
</dict></plist>
EOF
  launchctl bootout gui/$UID "$AGENT" 2>/dev/null
  launchctl bootstrap gui/$UID "$AGENT"
  exit;;
uninstall)
  launchctl bootout gui/$UID "$AGENT" 2>/dev/null
  rm -rf "$AGENT" "$HERE/HomeCore AirDrop.app"
  exit;;
esac

# The file arrives at the TV under a free name, or not at all: a cut connection leaves no half file.
send() {                                        # file, folder on the TV, name there
  local size=$(stat -f %z "$1")
  ssh -o BatchMode=yes -o ConnectTimeout=15 "$(<"$HERE/pi")" "cd /srv/homecore/${(qq)2} || exit 1
    t=\$(mktemp .airdrop-XXXXXX) || exit 1
    cat > \"\$t\"; [ \$(wc -c < \"\$t\") -eq $size ] || { rm -f \"\$t\"; exit 1; }
    name=${(qq)3}; n=\$name; i=2
    while [ -e \"\$n\" ]; do n=\"\${name%.*} \$i.\${name##*.}\"; i=\$((i + 1)); done
    chmod 644 \"\$t\" && mv \"\$t\" \"\$n\"" < "$1"
}

ls "$HOME/Downloads" >/dev/null 2>&1 || { print -r -- "$(date '+%F %T') may not read Downloads: allow HomeCore AirDrop in System Settings, Privacy & Security, Files & Folders"; exit 1; }
since=$(<"$HERE/airdrop-since")
touch "$SENT"
for f in "$HOME/Downloads"/*(N.); do
  q=$(xattr -p com.apple.quarantine "$f" 2>/dev/null) || continue
  [[ ${q[(ws:;:)3]} == sharingd ]] || continue        # sharingd is AirDrop
  t=$(( 16#${q[(ws:;:)2]} ))
  key="$t ${f:t}"
  (( t >= since )) && ! grep -Fxq -- "$key" "$SENT" || continue
  case ${(L)f:e} in
    jpg|jpeg|png|webp|gif|avif|bmp|heic|heif|tif|tiff) folder=Photos ;;
    mp3|m4a|aac|flac|ogg|opus|wav|aif|aiff|wma|ape) folder=Music ;;
    mov|mp4|m4v|3gp|mkv|webm|avi|wmv|mpg|mpeg|ts|m2ts|flv) folder='Family videos' ;;
    *) continue ;;
  esac
  size=-1                                        # AirDrop may still be writing it
  while [[ $(stat -f %z "$f") != $size ]]; do size=$(stat -f %z "$f"); sleep 2; done
  tmp=$(mktemp -d) out=$f
  case ${(L)f:e} in
    heic|heif|tif|tiff) sips -s format jpeg "$f" --out "$tmp/${f:t:r}.jpg" >/dev/null && out="$tmp/${f:t:r}.jpg" ;;
    mov|mp4|m4v|3gp) avconvert -s "$f" -p Preset1920x1080 -o "$tmp/${f:t:r}.mp4" >/dev/null && out="$tmp/${f:t:r}.mp4" ;;
  esac
  if send "$out" "$folder" "${out:t}"; then
    print -r -- "$key" >> "$SENT"
    print -r -- "$(date '+%F %T') $folder: ${out:t}"
  else
    print -r -- "$(date '+%F %T') not sent, will try again: ${f:t}"
  fi
  rm -rf "$tmp"
done
