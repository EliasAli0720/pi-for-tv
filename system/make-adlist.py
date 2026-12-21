#!/usr/bin/env python3
"""Turns EasyList and EasyPrivacy into one list of ad and tracker domains.

Source: the Debian package webext-ublock-origin-chromium, see downloads/filter-lists/README.md.
Writes system/ads/domains.txt (DNS filter), apps/tv-ui/extension/ads.json (TV browser) and system/ads/mac.txt (ClashX on the Mac).
Only rules that block a whole domain are used. Rules for single pages or page parts need a full ad blocker.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).parent.parent
LISTS = ROOT / 'downloads/filter-lists'
HARMLESS = {'third-party', '3p', 'all', 'popup', 'important', 'document', 'doc'}        # options that still mean the whole domain
# The sites that PiTV opens. They can refuse to play when their own addresses are filtered, so those are never on the list.
APPS = ['netflix.com', 'nflxvideo.net', 'nflximg.net', 'nflxext.com', 'nflxso.net', 'youtube.com', 'ytimg.com', 'googlevideo.com',
        'google.com', 'gstatic.com', 'disneyplus.com', 'disney-plus.net', 'dssott.com', 'bamgrid.com', 'primevideo.com', 'amazon.com',
        'media-amazon.com', 'ssl-images-amazon.com', 'pv-cdn.net', 'aiv-cdn.net', 'apple.com', 'mzstatic.com', 'spotify.com', 'scdn.co', 'spotifycdn.com']

# EasyList handles these with rules per page type, which a domain list cannot express.
EXTRA = ['doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'google-analytics.com']


def under(domain, names):
    parts = domain.split('.')
    return any('.'.join(parts[i:]) in names for i in range(len(parts)))


blocked, allowed, ads = set(EXTRA), set(), set(EXTRA[:3]) | {'criteo.com', 'taboola.com'}
for name in ('easylist.txt', 'easyprivacy.txt', 'unbreak.min.txt'):
    for line in (LISTS / name).read_text().splitlines():
        m = re.fullmatch(r'(@@)?\|\|([a-z0-9-]+(?:\.[a-z0-9-]+)+)\^(?:\$(.*))?', line.strip())
        if not m or re.fullmatch(r'[0-9.]+', m[2]):              # an address is not a name
            continue
        exception, domain, options = m.groups()
        if exception:
            if 'domain=' not in (options or '') and options != 'popup':     # exceptions for single websites would free big ad networks
                allowed.add(domain)
        elif set((options or 'all').split(',')) <= HARMLESS and name != 'unbreak.min.txt':
            blocked.add(domain)
            if name == 'easylist.txt' and options != 'popup':
                ads.add(domain)

allowed = (allowed | set(APPS)) - set(EXTRA)
keep = {d for d in blocked if not under(d, allowed) and not any(a.endswith('.' + d) for a in allowed)}
keep = sorted(d for d in keep if not under(d.split('.', 1)[1], keep))      # a parent domain already covers its subdomains

(ROOT / 'system/ads').mkdir(exist_ok=True)
(ROOT / 'system/ads/domains.txt').write_text('\n'.join(keep) + '\n')
# Ads only. The tracker list also blocks services that developers work with, such as Sentry, Mixpanel and Segment.
(ROOT / 'system/ads/mac.txt').write_text('\n'.join(d for d in keep if d in ads) + '\n')
(ROOT / 'apps/tv-ui/extension/ads.json').write_text(json.dumps([
    # YouTube stops playing when it notices that ads are blocked, so it is left alone.
    {'id': 1, 'action': {'type': 'block'}, 'condition': {
        'requestDomains': keep, 'domainType': 'thirdParty',
        'excludedInitiatorDomains': ['youtube.com']}}]))
print(len(blocked), 'domains found,', len(allowed), 'left alone,', len(keep), 'written')
