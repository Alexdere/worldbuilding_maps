import json
w=json.load(open('/tmp/build/out.json'));out=["# What was placed on the map","","World file: `the-compact.world.json`. The app itself is unchanged, and both Year 124 ages are exactly as they came.","",
"**Opening it:** Worlds → JSON Files & Snapshots → keep \"Import as new World Project\" ticked → Import World JSON. Your current world stays beside it.","",
"**Reading it:** no flag means it follows Elara's words. An amber question mark means Claude's placement, or a point where the sources disagree. The note on each item says which. Everything without a note from either is background carried from Year 124.","",
"**Seeing it all:** the opening Wargame view hides areas, roads, borders, shipyards and stories. They are on under Layers. The Control Shading layer is fixed at Year 124 in the app, so it is best switched off for the other years. Town sizes, unit numbers for the wargame, and the Powers and Regions figures are Claude's rough estimates.",""]
for a in w['ages']:
    if a['id'].startswith(('age-y124','age-guide')):continue
    out+=["## "+a['name'],"",a['summary'],""]
    items=[(x.get('label') or x.get('name'),x['notes']) for k in('coupledFronts','units','nodes','lines','zones') for x in a[k] if x['id'].startswith('y1')]
    for h,p in(("From Elara","From Elara: "),("Sources disagree","Two versions: "),("Claude's placements","Claude's placement: ")):
        s=[(n,t[len(p):]) for n,t in items if t.startswith(p)]
        if s: out+=["### "+h,""]+[f"- **{n}**: {t[0].upper()+t[1:]}" for n,t in s]+[""]
    if a['turns']: out+=["### Turns",""]+[f"- **{t['label']}** ({t['seasonLabel']}): {t['notes']}" for t in a['turns']]+[""]
open('/mnt/project-files/map-studio/ages-110-155/what-was-placed.md','w').write('\n'.join(out))
