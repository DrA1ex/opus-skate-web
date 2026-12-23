#!/usr/bin/env python3
"""Comparison sheet and visual diagnostics for browser-game-smoke.mjs."""
from PIL import Image,ImageDraw,ImageOps
from pathlib import Path
import numpy as np,sys,json
root=Path(sys.argv[1])
rep=json.loads((root/'report.json').read_text())
for test in rep['tests']:
 frames=test['frames']
 if not frames:continue
 device=test['device']; paths=[root/(device+'-'+row['name']+'.png') for row in frames]
 images=[Image.open(p).convert('RGB') for p in paths]
 # Contact sheet keeps original aspect and labels frame counter (not times/FPS).
 cell=(480,280);canvas=Image.new('RGB',(cell[0]*2,(len(images)+1)//2*cell[1]),(24,25,26));draw=ImageDraw.Draw(canvas)
 for i,(im,fr) in enumerate(zip(images,frames)):
  x=i%2*cell[0];y=i//2*cell[1];thumb=ImageOps.contain(im,(cell[0]-12,cell[1]-30));canvas.paste(thumb,(x+(cell[0]-thumb.width)//2,y+24))
  draw.text((x+7,y+6),fr['name']+' / frame '+str(fr['frame']),fill='white')
 canvas.save(root/(device+'-contact-sheet.jpg'),quality=92)
 changes=[]
 for i in range(1,len(images)):
  if images[i].size!=images[i-1].size:continue
  # Restrict to central scene; the HUD and mobile controls near edges are excluded.
  w,h=images[i].size;box=(int(w*.24),int(h*.24),int(w*.76),int(h*.68))
  a=np.asarray(images[i-1].crop(box)).astype(float);b=np.asarray(images[i].crop(box)).astype(float)
  diff=abs(a-b).mean(2);changes.append(dict(before=frames[i-1]['name'],after=frames[i]['name'],scene_changed_gt8_pct=round(float((diff>8).mean()*100),2)))
 test['central_scene_changes']=changes
print(json.dumps(rep,indent=2));(root/'visual-summary.json').write_text(json.dumps(rep,indent=2))
