#!/usr/bin/env python3
"""Measure a built native game on four deterministic routes with no resolution/LOD change.
A route keeps full game/render work and synchronizes rendering before each timer sample.
Ordinary play never enables --bench-warmup. An offscreen software run is NOT device GPU FPS.
"""
import argparse,json,os,platform,re,statistics,subprocess,tempfile
from pathlib import Path
p=argparse.ArgumentParser(description=__doc__);p.add_argument('executable',type=Path);p.add_argument('--compare',type=Path,help='optional second build; perform ABBA per route');p.add_argument('--out',type=Path,default=Path('skate-timings.json'));p.add_argument('--resolution',default='800x450');p.add_argument('--frames',type=int,default=42);p.add_argument('--warmup',type=int,default=10);p.add_argument('--repeats',type=int,default=3);p.add_argument('--software',action='store_true',help='request Mesa software, SDL offscreen and LP_NUM_THREADS=4');p.add_argument('--cpus',help="optional Linux CPU affinity, e.g. 0-3");args=p.parse_args()
assert args.frames>args.warmup>=0 and args.repeats>0
routes={'street':'3,22,0','plaza':'31,-32,1.1','court':'-31,28,2.7','river':'5,-80,3.14159'}
pattern=re.compile(r'BENCH samples=(\d+) mean_ms=([\d.]+) median_ms=([\d.]+) p95_ms=([\d.]+) fps=([\d.]+)')
def one(binary,route,path):
 cmd=([os.getenv('TASKSET','taskset'),'-c',args.cpus] if args.cpus else [])+[str(binary.resolve()),'--play','--nohelp','--res',args.resolution,'--pos',route,'--keys','0-35:W','--bench-warmup',str(args.warmup),'--frames',str(args.frames),'--shot',str(path)]
 env=dict(os.environ)
 if args.software:env.update(SDL_VIDEODRIVER='offscreen',SDL_AUDIODRIVER='dummy',LIBGL_ALWAYS_SOFTWARE='1',LP_NUM_THREADS='4')
 z=subprocess.run(cmd,capture_output=True,text=True,env=env,check=True)
 if any(t in (z.stdout+z.stderr).lower() for t in ('shader compile error','program link error','fbo incomplete')):raise RuntimeError('Free Skate render failed: '+z.stderr[-1300:])
 m=pattern.search(z.stdout);renderer=next((x.removeprefix('BENCH_RENDERER ') for x in z.stdout.splitlines() if x.startswith('BENCH_RENDERER ')),None)
 if not m or not renderer: raise RuntimeError('Missing actual renderer or timing; use the benchmark-enabled native build.')
 sample,mean,median,p95,fps=m.groups()
 import hashlib
 return dict(samples=int(sample),mean_ms=float(mean),median_ms=float(median),p95_ms=float(p95),fps=float(fps),renderer=renderer,ppm_sha256=hashlib.sha256(path.read_bytes()).hexdigest())
out={'resolution':args.resolution,'frames':args.frames,'discarded_warmup':args.warmup,'cpu_affinity':args.cpus,'platform':platform.platform(),'force_software':args.software,'routes':{}}
with tempfile.TemporaryDirectory() as td:
 frame=Path(td)/'frame.ppm'
 for name,position in routes.items():
  series=[];order=[('A',args.executable)] if not args.compare else [('A',args.executable),('B',args.compare),('B',args.compare),('A',args.executable)]
  for rep in range(args.repeats):
   for label,exe in order:series.append({'group':label,'rep':rep,**one(exe,position,frame)})
  groups={}
  for label in sorted({s['group'] for s in series}):
   g=[x for x in series if x['group']==label];groups[label]={k:statistics.median(v[k] for v in g) for k in ('mean_ms','p95_ms','fps')}
  out['routes'][name]={'position':position,'summary_medians':groups,'individual_trials':series}
  print(name,groups,flush=True)
args.out.write_text(json.dumps(out,indent=2)+'\n')
