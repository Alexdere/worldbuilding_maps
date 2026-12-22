import json
w=json.load(open('/tmp/build/out.json'));g=w['ages'][0]['meta']['notes'].replace('\n\nEnd of the guide.','')
D='/mnt/project-files/map-studio/ages-110-155/'
pl=open(D+'what-was-placed.md').read();pl=pl[pl.index('## Year 110'):]
head='# The Compact: reader copy\n\nThe guide that sits inside the map file, plus everything newly placed on the maps for 110, 134, 138, 142 and 155, in plain text. The two detailed Year 124 maps are only in the map file; the guide sums them up. Lines that mention the app, ages or flags describe the map file.\n\n'
tl='\n'.join(f"- {e['year']} {e.get('season') or ''}: **{e['title']}**. {e['text']}" for e in w['timeline'])
out=head+g.replace('# READ FIRST','## READ FIRST',1)+'\n\n# What stands on the maps\n\n'+pl+'\n\n# The timeline in the app\n\n'+tl+'\n'
open(D+'the-compact-reader.md','w').write(out)
import re;print(len(out),'voice:',[l[:90] for l in out.split('\n') if re.search(r'voice (talk|chat|call)',l)])
