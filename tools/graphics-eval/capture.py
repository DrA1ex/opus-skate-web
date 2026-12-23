#!/usr/bin/env python3
"""Replay the three immutable shots per review. Use a native build of skate.cpp with SDL offscreen."""
import os,subprocess,sys
from pathlib import Path
from PIL import Image
# Seven tuple entries: eye xyz, target xyz, vertical FOV. Whole scenes use normal game camera.
views = {
1:[(-2.2,1.3,-13.6,-1.7,0,-10.7,49),(11.2,1.22,8.0,12.15,.16,10.45,46),(37.9,1.5,-30.6,39.3,.29,-33.5,50)],
2:[(16.2,1.45,-32.35,19.5,.65,-34.5,46),(39.4,1.30,-19.1,37.3,.49,-21,46),(40.1,1.75,-22.3,44.1,.69,-24.25,43)],
3:[(2.4,.51,20.9,3,.43,22,44),(4.1,1.5,23.1,3,1.19,22,46),(1.2,.9,22.9,3,.85,22,40)],
4:[(-6.3,8.0,-17.5,-14,8,-17.8,43),(-7,1.75,-34,-14,2,-34,44),(-25,7,-4,-27,8,-12,48)],
5:[(2.0,.38,23.75,3,.12,22,42),(14.6,.6,-19.25,18.05,.34,-20.8,47),(8.0,.75,11.7,10.2,.19,11.7,48)],
6:[(3,22,0),(-2,-30,3.05),(22,-16,-.87)],
7:[(16,-38,.98),(43,19,.82),(-35,14,-1.0)]}
def capture(exe,r,d,res='896x504',tag='live'):
 d=Path(d);d.mkdir(exist_ok=True,parents=True)
 for i,v in enumerate(views[r],1):
  p=d/f'{tag}-{i}.ppm'; png=p.with_suffix('.png')
  cmd=[exe,'--play','--nohud','--nohelp','--res',res,'--frames','4' if r<6 else '48','--shot',str(p)]
  cmd+=['--view' if r<6 else '--pos',','.join(str(x) for x in v)]
  if r==3 and i in (2,3):
   cmd[cmd.index('--frames')+1]='13' if i==2 else '28'
   cmd+=['--follow-view','--keys','0-15:W' if i==2 else '0-15:SPACE']
  env=dict(os.environ,SDL_VIDEODRIVER='offscreen',SDL_AUDIODRIVER='dummy',LIBGL_ALWAYS_SOFTWARE='1',LP_NUM_THREADS='4')
  subprocess.run(cmd,check=True,env=env,stdout=subprocess.DEVNULL)
  im=Image.open(p);im.save(png);p.unlink()
if __name__=='__main__':capture(sys.argv[1],int(sys.argv[2]),*sys.argv[3:])
