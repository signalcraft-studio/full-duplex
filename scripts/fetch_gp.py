#!/usr/bin/env python3
"""Fetch recent orbits of telco-relevant satellites from CelesTrak for the /launches/flight/ globe.

Writes data/gp-recent.json: newly launched satellites (CelesTrak's "last 30 days" group), filtered to
mobile and broadband networks (Starlink, Amazon Leo/Kuiper, AST BlueBird, Globalstar, OneWeb, Lynk,
Qianfan, China SatNet), grouped by launch, as OMM mean elements that satellite.js propagates in the browser.

CelesTrak usage guidance (https://celestrak.org/NORAD/documentation/gp-data-formats.php): GP data updates
about every 2 hours, so never fetch more often than that. This script refuses to fetch again within
MIN_HOURS of the last successful fetch (unless --force) and is run from the scheduled launches workflow
(4 times a day). Pages never call CelesTrak: browsers only read the cached JSON from our own site.
If CelesTrak fails or blocks us (HTTP 403), the cached file is kept unchanged.

--fleets writes data/gp-fleets.json instead: the whole phone-capable fleets for the Satellites page globe's
"Phone-capable fleets" layer (run once a day from the daily data workflow). Each fleet is identified by name in
CelesTrak's GP data, then kept only if CelesTrak's SATCAT marks it as a working payload (OPS_STATUS_CODE + P B S X):
  Starlink Direct to Cell: GP NAME=[DTC], names "STARLINK-NNNNN [DTC]" (CelesTrak's own DTC tag; test objects excluded)
  AST SpaceMobile BlueBird: NAME=SPACEMOBILE (CelesTrak's name for BlueBirds), debris excluded. BLUEWALKER-3 is left out (test satellite)
  Globalstar: NAME=GLOBALSTAR, second generation only (launched 2010 on), the satellites recent iPhones use, without M077 (retired)
  Lynk: NAME=LYNK, plus NAME=GEN1A for Lynk Towers 7 and 8 (CelesTrak names them GEN1A-1 and GEN1A-2)
Counts are whatever CelesTrak publishes; they can differ from the sourced counts in data/constellations.json.

--orbit writes data/gp-orbit.json: every broadband constellation satellite CelesTrak has GP data for (so, in orbit
now) for the Satellites page globe's "Everything in orbit" layer, also run once a day from the daily data workflow.
GP data only lists objects still in orbit, so this counts satellites in orbit (working, spare, raising or lowering
their orbit), not only the ones in service. Identified by CelesTrak's own names, payload names only (no debris or
rocket bodies):
  Starlink: GROUP=starlink, "STARLINK-NNNN" (and "STARLINK-NNNNN [DTC]")
  Eutelsat OneWeb: GROUP=oneweb, "ONEWEB-NNNN"
  Amazon Leo: NAME=KUIPER, "KUIPER-NNNNN" (CelesTrak still uses the Kuiper name), prototypes "KUIPER-P1/P2"
  Qianfan (Spacesail): NAME=QIANFAN, "QIANFAN-NN"
  China SatNet (Guowang): NAME=HULIANWANG DIGUI, "HULIANWANG DIGUI-NN" (CelesTrak's name for the Guowang batches)
Stored compactly (one array per satellite, epoch as days after a reference) because Starlink alone is about 10,000.
A failure on any query keeps the old file.
"""
import json, re, sys, time, pathlib, urllib.request, urllib.error
from datetime import datetime, timezone, timedelta

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'data' / 'gp-recent.json'
GP = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=last-30-days&FORMAT=json'
SATCAT = 'https://celestrak.org/satcat/records.php?INTDES={}&FORMAT=json'
UA = 'FullDuplexSite/1.0 (+https://fullduplexhq.com/; cached 4x daily)'
MIN_HOURS = 3
FLEETS_OUT = ROOT / 'data' / 'gp-fleets.json'
FLEETS_MIN_HOURS = 20
GP_NAME = 'https://celestrak.org/NORAD/elements/gp.php?NAME={}&FORMAT=json'
SATCAT_NAME = 'https://celestrak.org/satcat/records.php?NAME={}&FORMAT=json'
WORKING = set('+PBSX')
# Not phone satellites in service: BlueWalker 3 (AST test satellite) and Globalstar M077 (retired to a graveyard orbit).
# Leaving them out makes the live globe's phone-capable count match the sourced count (686 on 30 Dec 2026).
EXCLUDE = {53807: 'BlueWalker 3, AST test satellite', 37191: 'Globalstar M077, retired to a graveyard orbit'}
# fleet id, network id (matches NETS), display name, [(CelesTrak name query, keep regex, min launch year)]
FLEETS = [
    ('starlink-dtc', 'starlink', 'Starlink Direct to Cell', [('[DTC]', r'^STARLINK-\d+ \[DTC\]$', 0)]),
    ('ast', 'ast', 'AST SpaceMobile BlueBird', [('SPACEMOBILE', r'^SPACEMOBILE-\d+$', 0), ('BLUEWALKER', r'^BLUEWALKER-3$', 0)]),
    ('globalstar', 'globalstar', 'Globalstar', [('GLOBALSTAR', r'^GLOBALSTAR M\d+$', 2010)]),
    # Lynk Towers 7 and 8 are named GEN1A-1 and GEN1A-2 in CelesTrak, so they need their own query
    ('lynk', 'lynk', 'Lynk', [('LYNK', r'^LYNK', 0), ('GEN1A', r'^GEN1A-[12]$', 0)]),
]
# name pattern -> (network id, display name, phone-capable?)
NETS = [
    (r'^STARLINK', 'starlink', 'Starlink', False),
    (r'^(KUIPER|AMAZON)', 'amazon-leo', 'Amazon Leo', False),
    (r'^BLUEBIRD|^BLUEWALKER', 'ast', 'AST SpaceMobile BlueBird', True),
    (r'^GLOBALSTAR', 'globalstar', 'Globalstar', True),
    (r'^LYNK', 'lynk', 'Lynk', True),
    (r'^ONEWEB', 'oneweb', 'Eutelsat OneWeb', False),
    (r'^QIANFAN', 'qianfan', 'Qianfan (China)', False),
    (r'^HULIANWANG|^GUOWANG', 'guowang', 'China SatNet (Guowang)', False),
]
KEEP = ('OBJECT_NAME', 'OBJECT_ID', 'NORAD_CAT_ID', 'EPOCH', 'MEAN_MOTION', 'ECCENTRICITY', 'INCLINATION', 'RA_OF_ASC_NODE',
        'ARG_OF_PERICENTER', 'MEAN_ANOMALY', 'BSTAR', 'MEAN_MOTION_DOT', 'MEAN_MOTION_DDOT')

def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'application/json'})
    with urllib.request.urlopen(req, timeout=60) as r:
        body = r.read().decode('utf-8', 'replace')
    try: return json.loads(body)
    except ValueError: raise RuntimeError('Not JSON (CelesTrak message?): ' + body[:200])

def net_of(name):
    for rx, k, label, phone in NETS:
        if re.search(rx, name): return k, label, phone
    return None

def fleets(force):
    old = json.loads(FLEETS_OUT.read_text()) if FLEETS_OUT.exists() else {}
    if old.get('fetched_at') and not force:
        age = datetime.now(timezone.utc) - datetime.fromisoformat(old['fetched_at'].replace('Z', '+00:00'))
        if age < timedelta(hours=FLEETS_MIN_HOURS):
            print(f'gp-fleets.json is {age} old; skipping.'); return
    out_f = []
    try:
        for fid, net, label, queries in FLEETS:
            objs, seen, notes = [], set(), []
            for q, rx, y0 in queries:
                qs = urllib.request.quote(q)
                gp = get(GP_NAME.format(qs)); time.sleep(1)
                cat = get(SATCAT_NAME.format(qs)); time.sleep(1)
                if not isinstance(gp, list) or not isinstance(cat, list): raise RuntimeError(f'no data for {q}')
                st = {c['NORAD_CAT_ID']: c for c in cat}
                n_name = n_drop = 0
                for o in gp:
                    if not re.search(rx, o.get('OBJECT_NAME', '')) or o['NORAD_CAT_ID'] in seen: continue
                    if y0 and int(o['OBJECT_ID'][:4]) < y0: continue
                    if o['NORAD_CAT_ID'] in EXCLUDE: continue
                    n_name += 1
                    c = st.get(o['NORAD_CAT_ID']) or {}
                    if c.get('OBJECT_TYPE') not in (None, 'PAY') or (c.get('OPS_STATUS_CODE') or '?') not in WORKING:
                        n_drop += 1; continue
                    seen.add(o['NORAD_CAT_ID'])
                    r = {k: o[k] for k in KEEP if k in o}; r['LAUNCH_DATE'] = c.get('LAUNCH_DATE'); objs.append(r)
                notes.append(f'{q}: {n_name} named in GP data, {n_drop} not marked working in SATCAT')
            if not objs: raise RuntimeError(f'{label}: nothing found, keeping cache')
            objs.sort(key=lambda x: x['NORAD_CAT_ID'])
            out_f.append({'id': fid, 'net': net, 'label': label, 'phone': True, 'n': len(objs), 'notes': notes, 'objects': objs})
            print(label, len(objs), '|', '; '.join(notes))
    except (urllib.error.URLError, RuntimeError, ValueError, KeyError) as e:
        print('CelesTrak fleets fetch failed, keeping cache:', e); return
    out = {'fetched_at': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
           'source': 'CelesTrak GP data (OMM JSON) by satellite name, filtered to payloads CelesTrak SATCAT marks as working',
           'source_url': 'https://celestrak.org/NORAD/elements/', 'fleets': out_f}
    FLEETS_OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f"Wrote {FLEETS_OUT.name}: {sum(f['n'] for f in out_f)} satellites")

ORBIT_OUT = ROOT / 'data' / 'gp-orbit.json'
GP_GROUP = 'https://celestrak.org/NORAD/elements/gp.php?GROUP={}&FORMAT=json'
# network id (matches NETS), display name, (kind, CelesTrak query), keep regex
ORBIT = [
    ('starlink', 'Starlink', ('GROUP', 'starlink'), r'^STARLINK-\d+( \[DTC\])?$'),
    ('oneweb', 'Eutelsat OneWeb', ('GROUP', 'oneweb'), r'^ONEWEB-\d+$'),
    ('amazon-leo', 'Amazon Leo', ('NAME', 'KUIPER'), r'^KUIPER-(P)?\d+$'),
    ('qianfan', 'Qianfan (Spacesail)', ('NAME', 'QIANFAN'), r'^QIANFAN-\d+$'),
    ('guowang', 'China SatNet (Guowang)', ('NAME', 'HULIANWANG DIGUI'), r'^HULIANWANG DIGUI-\d+$'),
]
ORBIT_FIELDS = ['net', 'norad', 'name', 'intl', 'epoch_days', 'mean_motion', 'ecc', 'incl', 'raan', 'argp', 'mean_anomaly',
                'bstar', 'ndot', 'nddot']

def orbit(force):
    old = json.loads(ORBIT_OUT.read_text()) if ORBIT_OUT.exists() else {}
    if old.get('fetched_at') and not force:
        age = datetime.now(timezone.utc) - datetime.fromisoformat(old['fetched_at'].replace('Z', '+00:00'))
        if age < timedelta(hours=FLEETS_MIN_HOURS):
            print(f'gp-orbit.json is {age} old; skipping.'); return
    nets, rows = [], []
    ref = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=30)
    try:
        for i, (net, label, (kind, q), rx) in enumerate(ORBIT):
            gp = get((GP_GROUP if kind == 'GROUP' else GP_NAME).format(urllib.request.quote(q))); time.sleep(2)
            if not isinstance(gp, list) or not gp: raise RuntimeError(f'no data for {kind}={q}')
            seen, other = set(), 0
            for o in gp:
                nm = o.get('OBJECT_NAME', '')
                if not re.search(rx, nm): other += 1; continue
                if o['NORAD_CAT_ID'] in seen: continue
                seen.add(o['NORAD_CAT_ID'])
                ep = datetime.fromisoformat(o['EPOCH'].replace('Z', '')).replace(tzinfo=timezone.utc)
                rows.append([i, o['NORAD_CAT_ID'], nm, o['OBJECT_ID'], round((ep - ref).total_seconds() / 86400, 6),
                             round(o['MEAN_MOTION'], 8), round(o['ECCENTRICITY'], 7), round(o['INCLINATION'], 4),
                             round(o['RA_OF_ASC_NODE'], 4), round(o['ARG_OF_PERICENTER'], 4), round(o['MEAN_ANOMALY'], 4),
                             float(f"{o['BSTAR']:.5g}"), float(f"{o['MEAN_MOTION_DOT']:.5g}"), float(f"{o['MEAN_MOTION_DDOT']:.5g}")])
            if not seen: raise RuntimeError(f'{label}: nothing found, keeping cache')
            note = f'{kind}={q}: {len(gp)} objects in GP data, {len(seen)} with a {label} satellite name, {other} others left out'
            nets.append({'net': net, 'label': label, 'phone': False, 'n': len(seen), 'query': f'{kind}={q}', 'note': note})
            print(note)
    except (urllib.error.URLError, RuntimeError, ValueError, KeyError) as e:
        print('CelesTrak orbit fetch failed, keeping cache:', e); return
    out = {'fetched_at': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
           'source': 'CelesTrak GP data (OMM JSON): every broadband constellation satellite in orbit, by CelesTrak satellite name',
           'source_url': 'https://celestrak.org/NORAD/elements/', 'epoch_ref': ref.strftime('%Y-%m-%dT%H:%M:%SZ'),
           'fields': ORBIT_FIELDS, 'nets': nets, 'sats': rows}
    ORBIT_OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f"Wrote {ORBIT_OUT.name}: {len(rows)} satellites, {ORBIT_OUT.stat().st_size // 1024} KB")

def main():
    if '--fleets' in sys.argv: return fleets('--force' in sys.argv)
    if '--orbit' in sys.argv: return orbit('--force' in sys.argv)
    force = '--force' in sys.argv
    src = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--from-file=')), None)
    old = json.loads(OUT.read_text()) if OUT.exists() else {}
    if old.get('fetched_at') and not force and not src:
        age = datetime.now(timezone.utc) - datetime.fromisoformat(old['fetched_at'].replace('Z', '+00:00'))
        if age < timedelta(hours=MIN_HOURS):
            print(f'gp-recent.json is {age} old; CelesTrak asks for no more than one fetch per update. Skipping.'); return
    try:
        rows = json.loads(pathlib.Path(src).read_text()) if src else get(GP)
        if not isinstance(rows, list) or not rows: raise RuntimeError('empty GP response')
    except (urllib.error.URLError, RuntimeError, ValueError) as e:
        print('CelesTrak fetch failed, keeping cache:', e); return
    known = {g['id']: g for g in old.get('groups', [])}
    groups = {}
    for o in rows:
        n = net_of(o.get('OBJECT_NAME', ''))
        if not n: continue
        intl = o['OBJECT_ID'][:8]
        g = groups.setdefault(intl, {'id': intl, 'net': n[0], 'label': n[1], 'phone': n[2], 'objects': []})
        g['objects'].append({k: o[k] for k in KEEP if k in o})
    for intl, g in groups.items():
        g['objects'].sort(key=lambda x: x['OBJECT_ID'])
        g['n'] = len(g['objects'])
        g['launch_date'] = (known.get(intl) or {}).get('launch_date')
        if not g['launch_date']:  # one small SATCAT lookup per new launch only
            try:
                cat = get(SATCAT.format(intl)); g['launch_date'] = cat[0]['LAUNCH_DATE'] if cat else None
                g['launch_site'] = cat[0].get('LAUNCH_SITE') if cat else None
                time.sleep(1)
            except Exception as e: print('SATCAT lookup failed for', intl, e)
        elif known.get(intl, {}).get('launch_site'): g['launch_site'] = known[intl]['launch_site']
    when = datetime.fromtimestamp(pathlib.Path(src).stat().st_mtime, timezone.utc) if src else datetime.now(timezone.utc)
    out = {'fetched_at': when.strftime('%Y-%m-%dT%H:%M:%SZ'),
           'source': 'CelesTrak GP data (group: last 30 days), OMM JSON; launch dates from CelesTrak SATCAT',
           'source_url': 'https://celestrak.org/NORAD/elements/gp.php?GROUP=last-30-days&FORMAT=json',
           'groups': sorted(groups.values(), key=lambda g: (g.get('launch_date') or '', g['id']), reverse=True)}
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f"Wrote {OUT.name}: {len(out['groups'])} launches, {sum(g['n'] for g in out['groups'])} satellites")

if __name__ == '__main__': main()
