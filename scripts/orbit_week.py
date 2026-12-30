"""This week in orbit: weekly facts for the /launches/ section, read from the site data.

Reads data/gp-recent.json (recent launches seen by CelesTrak), data/race.json (phone-satellite launch events),
data/launches.json (upcoming launches) and data/orbit-week.json (clip counts and notes, written by the clip script).
Every figure comes from those files; nothing is estimated.
"""
import json, datetime as dt
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

def _load(name):
    p = ROOT / 'data' / name
    return json.loads(p.read_text()) if p.exists() else None

def _d(s):
    return dt.date.fromisoformat(s[:10])

def human(d):
    return f'{d.day} {d.strftime("%B %Y")}'

PHONE_WORDS = ('bluebird', 'ast spacemobile', 'globalstar', 'lynk', 'elveo', 'direct to cell', 'direct-to-cell')

def facts(today=None):
    recent = _load('gp-recent.json') or {}
    race = _load('race.json') or {}
    launches = _load('launches.json') or {}
    clip = _load('orbit-week.json') or {}
    end = today or _d(recent.get('fetched_at') or dt.date.today().isoformat())
    start = end - dt.timedelta(days=7)
    groups = []
    for g in recent.get('groups', []):
        ld = g.get('launch_date')
        groups.append({'id': g['id'], 'label': g['label'], 'n': g.get('n', len(g.get('objects', []))), 'phone': bool(g.get('phone')),
                       'dtc': sum('[DTC]' in o.get('OBJECT_NAME', '') for o in g.get('objects', [])), 'date': ld})
    in_week = [g for g in groups if g['date'] and start <= _d(g['date']) <= end]
    undated = [g for g in groups if not g['date']]
    phone_week = [g for g in in_week if g['phone'] or g['dtc']]
    events = sorted([e for e in race.get('events', []) if e.get('s') in ('starlink-dtc', 'ast', 'globalstar', 'lynk')], key=lambda e: e['d'])
    last_phone = events[-1] if events else None
    upcoming = sorted(launches.get('launches', []), key=lambda l: l['net'])
    nxt = None
    for l in upcoming:
        t = (l.get('name', '') + ' ' + (l.get('mission') or '')).lower()
        if any(w in t for w in PHONE_WORDS) and 'starlink group' not in t:
            nxt = l; break
    same = [l for l in upcoming if nxt and l is not nxt and l['net'][:10] == nxt['net'][:10]
            and any(w in (l.get('name', '')).lower() for w in PHONE_WORDS)]
    return {'start': start, 'end': end, 'recent_fetched': recent.get('fetched_at'), 'in_week': in_week, 'undated': undated,
            'phone_week': phone_week, 'last_phone': last_phone, 'next': nxt, 'next_same_day': same,
            'launches_fetched': launches.get('fetched_at'), 'clip': clip}
