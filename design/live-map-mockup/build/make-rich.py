# Builds fixture-rich/: the recorded answers, with All sessions holding three orchestrators and a mix of working and
# just-finished helpers (the real data had one helper). Same shapes as the server's answers.
import json, shutil, copy, os, sys
src, dst = 'fixture', 'fixture-rich'
if os.path.exists(dst): shutil.rmtree(dst)
shutil.copytree(src, dst)
NOW = int(open(f'{src}/now.txt').read())
allf = f'{dst}/_api_session_id_all_win_24h.json'
d = json.load(open(allf))
runs = d['runs']
helper = next(r for r in runs if r['now'] != 'done' and not r['id'].endswith(':main'))
main = next(r for r in runs if r['id'].endswith(':main'))
A = main['sessionOf']; B = '2b7e0c1a-5d3f-4e8a-9c21-7f6a1b2c3d4e'; C = '3c8f1d2b-6e4a-4f9b-8d32-8a7b2c3d4e5f'
def mk_main(sid, label, model, usd, tok, asks):
    r = copy.deepcopy(main); r.update(id=f'{sid}:main', sessionOf=sid, session=sid, label=label, model=model, usd=usd, tokens=tok)
    r['asks'] = r['asks'][:asks]; return r
def seg_shift(segs, end):
    if not segs: return []
    off = end - max(s['end'] for s in segs)
    return [dict(s, start=s['start'] + off, end=s['end'] + off) for s in segs]
n = 0
def mk(sid, short, model, usd, tok, done_steps, steps, working, ago=20_000):
    global n; n += 1
    r = copy.deepcopy(helper)
    for k in ('asks', 'result'): r.pop(k, None)
    end = NOW - (2_000 if working else ago)
    r.update(id=f'{sid}:fx{n:02d}', parentId=f'{sid}:main', sessionOf=sid, label=short, short=short, model=model, usd=usd, tokens=tok,
             plan=[f'Step {i+1}' for i in range(steps)], planDone=list(range(done_steps)), planSource='agent',
             now='running' if working else 'done', status='running' if working else 'completed', segments=seg_shift(helper['segments'], end),
             startedAt=end - 600_000 - n * 60_000)
    if not working: r['endedAt'] = end; r['nowText'] = 'Reporting back'
    return r
out = [
  mk_main(A, 'Rework Agent Observability UI', 'claude-opus-5-5', 9.60, 412_000, 4),
  mk(A, 'Design: live map layout', 'claude-opus-5-5', 2.58, 188_000, 4, 6, True),
  mk_main(B, 'Find Alara Enactus website', 'claude-fable-5-2', 8.60, 380_000, 3),
  mk(B, 'Refresh Product and Impact pages', 'claude-opus-5-5', 2.87, 201_000, 2, 8, True),
  mk(B, 'Refresh Partner, Business, Contact pages', 'claude-opus-5-5', 2.84, 199_000, 2, 8, True),
  mk(B, 'Build: shared site foundation', 'claude-opus-5-5', 9.46, 512_000, 6, 6, False),
  mk(B, 'Research: Alara build chats', 'claude-opus-5-5', 0.56, 41_000, 5, 5, False),
  mk_main(C, 'main v2', 'claude-fable-5-2', 8.62, 418_000, 2),
  mk(C, 'Check: Claude docs claims', 'claude-haiku-5-5', 0.01, 9_000, 2, 6, True),
  mk(C, 'Research: agent harness tools', 'claude-opus-5-5', 2.43, 170_000, 6, 8, True),
  mk(C, 'Research: Claude Code tools', 'claude-opus-5-5', 1.25, 90_000, 6, 6, False),
]
d['runs'] = out
json.dump(d, open(allf, 'w'))
# Session list: the two extra chats are open too.
s = json.load(open(f'{dst}/_api_sessions.json'))
base = s['sessions'][0]
for sid, t in ((B, 'Find Alara Enactus website'), (C, 'main v2')):
    x = copy.deepcopy(base); x.update(id=sid, title=t, rawTitle=t); s['sessions'].append(x)
json.dump(s, open(f'{dst}/_api_sessions.json', 'w'))
# The motion fixture: frame 0 lacks one working helper (it arrives) and has one helper still working that finishes.
f0 = copy.deepcopy(d); f0['runs'] = [r for r in out if r['label'] != 'Research: agent harness tools']
for r in f0['runs']:
    if r['label'] == 'Research: Claude Code tools': r.update(now='running', status='running', planDone=[0,1,2,3,4]); r.pop('endedAt', None)
json.dump(f0, open(f'{dst}/motion-0.json', 'w'))
f1 = copy.deepcopy(f0)
f1['runs'].insert(len(f1['runs']) - 1, next(r for r in out if r['label'] == 'Research: agent harness tools'))
json.dump(f1, open(f'{dst}/motion-1.json', 'w'))
f2 = copy.deepcopy(f1)
for r in f2['runs']:
    if r['label'] == 'Research: Claude Code tools': r.update(now='done', status='completed', planDone=[0,1,2,3,4,5], endedAt=NOW - 1000)
    if r['id'].endswith(':main') and r['sessionOf'] == C: r['usd'] = 9.14
json.dump(f2, open(f'{dst}/motion-2.json', 'w'))
print('ok', len(out))
