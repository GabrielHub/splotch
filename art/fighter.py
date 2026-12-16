"""Build the Pulse fighter and arena rivals. Run from the repo via
blender --background --factory-startup --python art/fighter.py

Coordinates below are in turnaround pixels, Y up, facing +Z. One Blender object
per rigid joint / swappable part. Each face carries a palette slot. UVs are
hand-painted shade and dot coverage which the runtime shader reads directly.
"""
from pathlib import Path
from math import pi, sin, cos
from mathutils import Vector as V
import bpy, bmesh

bpy.ops.wm.read_factory_settings(use_empty=True)
root = Path(__file__).resolve().parents[1]
palette = {
    'Ink': 0x110d14, 'Core': 0xffdf00, 'Cloth': 0xf31872, 'Sole': 0xfff6ef,
    'Rubber': 0x282127, 'Visor': 0x19151b, 'Glass': 0x544c55,
    'Flash': 0xfffcf5, 'Neon': 0xff2684, 'Steel': 0x8f8693,
}
mats = []
for name, hexvalue in palette.items():
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = tuple(((hexvalue>>i & 255)/255)**2.2 for i in (16,8,0))+(1,)
    mat.use_backface_culling=True
    mats.append(mat)

parts={}
def put(joint,verts,faces,paints,line=0):
    # Resolve winding from adjacency (handles both mirrored halves, hollows,
    # bevels). The thin inside-out duplicate gives a silhouette in every pose.
    bm=bmesh.new()
    points=[bm.verts.new(v) for v in verts]
    for ix,face in enumerate(faces):
        f=bm.faces.new([points[i] for i in face])
        f.material_index=ix
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.normal_update()
    store=parts.setdefault(joint,[])
    for f in bm.faces:
        shade=paints[f.material_index]
        mat,tone,dots=shade if isinstance(shade,tuple) else (shade,1.,0.)
        vs=[v.co.copy() for v in f.verts]
        def local(attr):
            return [attr(v) if callable(attr) else attr for v in vs]
        store.append((vs,mat,local(tone),local(dots)))
        if line:
            shell=[v.co+v.normal*(1.42*line/max(.65, max(v.normal.dot(g.normal) for g in v.link_faces))) for v in reversed(f.verts[:])]
            store.append((shell,'Ink',[1]*len(vs),[0]*len(vs)))
    bm.free()

def loft(j,sections,paint,cap=None,line=3.4,base=None):
    k=len(sections[0])
    faces=[list(range(k))]
    paints=[base or paint if not callable(paint) else base or paint(0,0)]
    for r in range(len(sections)-1):
        for i in range(k):
            a,b=r*k+i,r*k+(i+1)%k
            faces.append((a,b,b+k,a+k))
            paints.append(paint(r,i) if callable(paint) else paint)
    faces.append(list(range((len(sections)-1)*k,len(sections)*k)))
    paints.append(cap or paints[-1])
    put(j,[p for sec in sections for p in sec],faces,paints,line)

def rect(x,y,z,w,d,b=0.3):
    # W and D are half extents.
    return [(x+u*w,y,z+v*d) for u,v in
        [(-1+b,1),(1-b,1),(1,1-b),(1,-1+b),(1-b,-1),(-1+b,-1),(-1,-1+b),(-1,1-b)]]

def block(j,sections,paint,**kw):
    loft(j,[rect(*s) for s in sections],paint,**kw)

def ring(c,r,n=8):
    x,y,z=c
    return [(x+r*cos(a*2*pi/n),y,z+r*sin(a*2*pi/n)) for a in range(n)]

def shaft(j,a,b,r,s,paint,n=8,line=2.8):
    a,b=V(a),V(b)
    normal=(b-a).normalized()
    x=normal.orthogonal().normalized()
    y=x.cross(normal)
    loft(j,[[p+(x*cos(i*2*pi/n)+y*sin(i*2*pi/n))*rad for i in range(n)]
        for p,rad in [(a,r),(b,s)]],paint,line=line)

def plaque(j,pts,z,paint,d=2,line=0):
    def pos(x,y):
        return z(x,y) if callable(z) else z
    loft(j,[[(x,y,pos(x,y)+dz) for x,y in pts] for dz in (0,d)],paint,line=line)

def scale(xy,factor,y0=609):
    return [(x*factor,(y-y0)*factor+y0) for x,y in xy]

# The helmet has a sloping brow, recessed dark lens and chamfered rear.
def facez(x,y):
    return 111 + .134*(y-606)
def contour(coords,depth):
    return [(x,y,depth(x,y) if callable(depth) else depth) for x,y in coords]
outer=[(-145,660),(-123,692),(-85,701),(117,712),(145,680),(104,530),(17,511),(-6,510),(-110,526)]
inner=[(-118,650),(-103,669),(-71,678),(99,686),(119,669),(86,548),(15,533),(-5,532),(-89,545)]
back=[(-136,652),(-106,678),(-78,683),(108,690),(136,668),(99,563),(20,539),(-6,539),(-107,550)]
def helmetpaint(i,k):
    if i==4: return 'Ink'
    if i==5: return 'Ink'
    if i==3: return ('Core',1.27 if k<4 else 1.08,lambda v:max(0.,.86-(v.y-542)*.011) if k==4 else 0)
    if i==2: return ('Core',1.15 if k in (0,1,2) else .84,0.4 if k==4 else 0)
    if k in (5,6,7):return ('Core',.48,.17) if i==0 else 'Ink'
    return ('Core',lambda v:.78+max(0,v.y-548)*.004,lambda v:max(0.,1.-(v.y-527)*.016+v.z*.001))
loft('head',[
    contour(scale(back,.84),-120),contour(back,-93),contour(outer,lambda x,y:facez(x,y)-27),
    contour(scale(outer,.982),facez),contour(inner,facez),contour(scale(inner,.96),lambda x,y:facez(x,y)-11),
    contour(scale(inner,.93),lambda x,y:facez(x,y)-13)
    ],helmetpaint,cap='Visor',line=4.4,base=('Core',lambda v:.68+(v.y-539)*.004,lambda v:max(0,1.-(v.y-543)/94-(117-abs(v.x))*.011)))
def lensz(x,y): return facez(x,y)-12
# The display sits behind the front rim, with screen glare near the brow.
plaque('head__Grin',[(-94,607),(-54,578),(-34,598),(-7,573),(22,603),(42,585),(95,638),(50,555),(23,575),(-6,546),(-37,573),(-54,554)],lensz,'Neon')
# Alternate visor graphics. The two eyes share a slight rake with the brow.
for side in (-1,1):
    def eye(face,points):
        plaque('head__'+face, [(x*side,y+x*side*.045) for x,y in points],lensz,'Neon')
    eye('Rush',[(9,594),(93,625),(75,603),(83,604),(52,578),(20,575)])
    eye('Rush',[(38,565),(64,575),(57,565),(40,560)])
    eye('Lovestruck',[(12,603),(25,621),(39,621),(49,608),(60,621),(74,621),
                       (85,608),(84,594),(46,557),(12,589)])
    eye('Knockout',[(16,612),(28,624),(48,605),(67,626),(80,615),(61,593),
                    (78,575),(64,562),(47,581),(28,563),(15,574),(35,593)])
plaque('head',[(-95,646),(-73,660),(-4,669),(-68,628)],lensz,'Glass')
plaque('head',[(-102,632),(-96,639),(-100,615)],lensz,'Glass')
plaque('head',[(-68,683),(82,690),(-48,687)],facez,'Flash')
# Faceted asymmetric fins. The angled ridge catches highlights from above.
def fin(j,base,mid,tip,paint='Core'):
    secs=[]
    for x,y,z,a,b,tilt in [base,mid,tip]:
        secs.append([(x-a,y-tilt,z),(x-a*.4,y-tilt*.4,z+b),(x+a,y+tilt,z+b*.12),(x+a*.77,y+tilt*.77,z-b*.78),(x-a*.3,y-tilt*.3,z-b)])
    loft(j,secs,lambda r,i:'Ink' if i==2 and j=='head' else (paint,[1.26,1.,.72,.88,1.03][i],lambda v:max(0,.99-(v.y-base[1])/((tip[1]-base[1])*.43)) if i in (1,2,3) else 0),line=3.8)
fin('head',[85,691,-14,41,54,-31],[142,743,-26,54,42,-46],[237,866,-62,2,2,-1])
fin('head',[-87,675,-22,37,43,-15],[-92,722,-47,41,32,0],[-137,776,-104,2,2,1])
plaque('head',[(-111,566),(-121,614),(-115,605)],facez,'Flash')

# Neck, black base layer, flared jacket, split lapels and zip.
block('chest',[(0,412,0,55,53),(0,527,0,56,52)],'Rubber',line=2.8)
block('chest',[(0,287,0,55,42),(0,322,0,92,57),(0,354,0,97,65),(0,424,0,72,53)],'Rubber')
def coatpaint(i,k):
    if i==0:return 'Ink'
    if k in (0,4):return ('Cloth',1.04 if i==1 else .53,.0)
    return ('Cloth',[1,.64,.75,.8,1,.76,.77,.95][k],lambda v:max(0,1.17-abs(abs(v.x)-104)*.012-max(v.y-352,0)*.021))
block('chest',[(0,332,0,99,68,.20),(0,346,0,104,78,.19),(0,426,0,84,70,.20),(0,457,0,92,69,.24)],coatpaint,line=4.3)
plaque('chest',[(-4,344),(-2,453),(2,453),(4,344)],lambda x,y:79-(y-346)*.076,'Ink')
def mirror(pts,s): return [(x*s,y) for x,y in pts]
for s in (-1,1):
    plaque('chest',mirror([(43,398),(82,384),(83,350)],s),lambda x,y:79-(y-346)*.096,('Cloth',.58,lambda v:max(0,1.-(v.y-350)*.02)))
    plaque('chest',mirror([(69,448),(80,449),(99,353)],s),lambda x,y:78-(y-346)*.095,'Ink')
    # A rolled collar curling up in front and folding down behind the neck.
    collar=[
      [(2,441,98),(18,482,109),(33,504,106),(31,508,90),(2,445,84)],
      [(38,444,97),(56,469,112),(74,510,108),(68,517,83),(31,451,75)],
      [(106,469,68),(139,507,92),(144,524,90),(121,523,67),(91,465,61)],
      [(115,475,-31),(140,499,-27),(145,516,-24),(119,523,-21),(89,465,-26)],
      [(88,443,-73),(111,466,-91),(121,483,-82),(95,501,-63),(79,448,-56)],
      [(0,470,-97),(0,515,-114),(0,529,-105),(0,530,-80),(0,480,-65)]]
    loft('chest',[[(x*s,y,z) for x,y,z in row] for row in collar],
        lambda r,i:('Cloth', [.53,1.11,.7,.48,.5][i],.42 if r==2 and i==0 else 0) if i!=4 else 'Ink',
        cap=('Cloth',.71,0),base='Ink',line=3.2)
# Rear crest follows the taper of the jacket.
plaque('chest',[(13,465),(-52,465),(-7,423),(-38,425),(38,345),(18,403),(46,398)],lambda x,y:-79+(y-346)*.080,'Core',d=-1)

def tilted(x,y,z,w,d,s,tilt,b=.34):
    return [(s*(x+u*cos(tilt)),y+u*sin(tilt),z+v) for u,_,v in rect(0,0,0,w,d,b)]

for s,tag in [(-1,'R'),(1,'L')]:
    upper,hand,thigh,shin=['%s%s'%(part,tag) for part in ('arm','hand','thigh','shin')]
    def section(rows):return [(x*s,y,*rest) for x,y,*rest in rows]
    shaft(upper,(127*s,411,0),(181*s,341,7),27,29,'Rubber')
    sleeve=[(86,432,0,39,43),(110,423,0,54,56),(135,398,0,54,51),(142,389,0,52,49),(145,385,0,43,41)]
    loft(upper,[tilted(*row,s,.66) for row in sleeve],
        lambda r,i:('Cloth',[.36,1.12,.4,.27][r]*([1,1.15,1,.68,1,.64,.6,.68][i]),0),
        line=3.9,base='Rubber',cap='Ink')
    # Continuous gauntlet, dark cuff notch, solid mitten end.
    mitt=[(163,352,9,42,39),(169,346,9,49,46),(178,334,11,52,48),
          (181,329,11,44,46),(188,324,13,50,47),(216,284,23,63,57),
          (226,261,24,44,48),(231,251,24,19,27)]
    def glove(r,i):
        if r==2 and i in (0,4,5,6,7):return 'Ink'
        return ('Core',[1.26,1.04,.61,.98,1.04,.79,.63][r]*[1.,1.21,1.08,.98,.99,.7,.66,.82][i],
                lambda v:max(0.,.94-(v.y-241)*.026))
    loft(hand,[tilted(*row,s,.66,.42) for row in mitt],glove,base='Rubber',cap=('Core',.6,.77),line=4.)
    # Wide shorts with a slanted hem, leggings.
    shaft(shin,(65*s,226,0),(84*s,117,-2),33,35,'Rubber')
    loft(thigh,[tilted(*row,s,.17,.18) for row in [(72,198,0,51,53),(70,206,0,54,55),(49,319,0,44,55),(46,342,0,42,53)]],
        lambda r,i:'Ink' if r==0 else ('Rubber',[1.06,1.32,1.,.83,1.,.84,.58,.76][i],0),line=3.4)
    # Leather hi-tops with reinforced toe, white tongue and lightning detail.
    block(shin,section([(117,5,23,100,97,.27),(117,12,23,100,98,.24),(115,38,24,96,96,.24),(114,43,24,94,93,.27)]),
        lambda r,i:('Sole',[.54,.97,.87][r],.64 if i==1 else 0),line=3.8,cap='Ink')
    block(shin,section([(113,42,24,90,92,.22),(108,78,23,84,83,.28),(96,108,4,65,60,.25),(90,146,-2,63,55,.18),(89,152,-2,56,47,.20)]),
        lambda r,i:('Cloth',.7 if r==3 else .65 if i in (2,6) else 1,lambda v:max(0,.94-(v.y-52)*.023) if i in (1,2,4,6,7) else 0),line=3.1)
    block(shin,section([(148,41,91,57,31,.23),(146,64,88,53,29,.25),(138,83,83,45,28,.22)]),'Ink',line=0)
    block(shin,section([(148,41,92,55,31,.23),(146,61,91,52,29,.25),(138,79,86,44,27,.22)]),
        lambda r,i:('Sole',.93 if r==0 else 1,.57 if i==1 else 0),line=2.5)
    block(shin,section([(116,108,48,33,20),(120,156,42,33,22),(119,166,39,26,21)]),'Ink',line=0)
    block(shin,section([(115,113,52,29,20),(121,155,44,31,22),(119,165,42,24,20)]),'Sole',line=2.9)
    plaque(shin,mirror([(49,78),(65,78),(87,64),(73,63),(97,43),(70,43),(48,61),(60,61)],s),lambda x,y:117-(y-42)*.28,'Rubber',d=.95)
    plaque(shin,mirror([(48,92),(65,78),(49,78)],s),lambda x,y:107-(y-78)*1.39,'Rubber',d=.95)

# The brushblade hilt and broad chipped nib ride the warrior's wrist.
def blade(pts,z,paint,depth=30,outline=2.8):
    plaque('handR__warrior',pts,z,paint,depth,outline)
shaft('handR__warrior',(-164,185,65),(-287,408,65),17,17,'Rubber')
shaft('handR__warrior',(-162,184,65),(-170,201,65),28,25,'Core')
blade([(-280,341),(-408,486),(-390,486),(-501,655),(-510,821),(-204,407)],31,'Rubber',61,4)
for z,sgn in ((94,1),(29,-1)):
    blade([(-319,394),(-414,540),(-509,808),(-205,406),(-270,368)],z,'Steel',3*sgn,0)
    blade([(-271,352),(-393,479),(-372,472),(-480,645),(-504,782),(-398,592),(-416,597),(-245,373)],z+3*sgn,'Core',3*sgn,0)
    blade([(-419,669),(-502,796),(-213,401),(-227,384)],z+5*sgn,'Flash',3*sgn,0)
blade([(-378,332),(-320,325),(-203,386),(-172,428),(-184,443),(-347,377)],15,'Cloth',95)
blade([(-286,326),(-228,349),(-239,404),(-295,383)],111,'Core',8)
blade([(-265,343),(-238,368),(-264,389),(-279,375)],120,'Rubber',4,0)

# Paint rail and slung tank for the ranger.
j='handR__ranger'
block(j,[(-209,285,90,52,155),(-209,312,100,65,170),(-209,368,90,46,151)],'Rubber')
block(j,[(-209,321,112,64,122),(-209,355,118,61,117),(-209,374,123,43,104)],'Cloth')
shaft(j,(-209,348,203),(-209,348,301),45,47,'Core')
shaft(j,(-209,348,302),(-209,348,310),33,37,'Rubber')
shaft(j,(-209,348,312),(-209,348,317),22,24,'Neon',line=0)
block(j,[(-209,369,45,24,61),(-209,392,48,25,53),(-209,414,47,17,41)],'Core')
for s in (-1,1):
    p=(-209+s*44,343,190)
    q=(-209+s*123,319,135)
    z=(-209+s*161,302,38)
    shaft(j,p,q,26,21,'Core',6)
    shaft(j,q,z,22,7,'Core',6)
    shaft(j,z,(-209,360,-55),3,3,'Ink',4,line=0)
    shaft('chest__ranger',(s*44,267,-92),(s*44,532,-98),34,35,'Rubber')
    shaft('chest__ranger',(s*44,492,-97),(s*44,514,-97),39,39,'Core')
    shaft('chest__ranger',(s*44,312,-96),(s*44,474,-96),36,36,'Cloth')

# Rivals use the same limb rig with a different head, silhouettes and teeth.
def maskz(x,y):return 108+(y-620)*.09
mask=[(-139,658),(-112,711),(97,711),(139,671),(117,561),(55,512),(-53,512),(-120,563)]
loft('head__enemy',[contour(scale(mask,.81),-107),contour(mask,-68),contour(mask,maskz),
        contour(scale(mask,.85),lambda x,y:maskz(x,y)+10)],('Core',1.,lambda v:max(0,1.-(v.y-510)*.011)),cap='Rubber',line=5.6)
for s in (-1,1):
    plaque('head__enemy',[(x*s,y) for x,y in [(104,675),(63,604),(9,593),(16,631)]],
        lambda x,y:maskz(x,y)+14,'Neon',line=3)
    shaft('hand%s__enemy'%('R' if s<0 else 'L'),(s*199,244,36),(s*230,164,66),29,1,'Core',5)
    fin('head__grunt',[s*105,658,0,44,53,0],[s*159,701,-40,24,39,-16*s],[s*176,764,-84,1,2,0],'Rubber')
    for x in (139,211):
        shaft('chest__brute',(x*s,449,0),((x+66)*s,562,-50),38,2,'Steel',5)
    block('chest__brute',[(s*163,398,0,81,99),(s*161,445,0,89,105),(s*145,477,0,89,101)],
        lambda r,i:'Rubber' if r==0 else 'Core',line=5)
    fin('head__boss',[s*75,645,-39,66,81,0],[s*175,731,-82,60,60,-30*s],[s*246,889,-104,1,1,0])
for ix in range(-2,3):
    x=ix*26
    plaque('head__enemy',[(x-8,574),(x+8,574),(x+10,547),(x-9,547)],lambda x,y:maskz(x,y)+14,'Sole')
block('head__gunner',[(0,671,79,160,64),(0,686,82,169,72),(0,719,39,155,103)],
      lambda r,i:'Rubber' if r==0 else 'Core',cap='Core')
# Distinct top silhouettes and paint marks at the high arena camera.
for s in (-1,1):
    shaft('head__brute',(s*74,695,27),(s*86,790,-37),37,3,'Steel',5)
    shaft('head__boss',(s*116,702,54),(s*166,820,51),42,2,'Rubber',5)
    block('head__grunt',[(s*33,709,15,14,80),(s*33,714,15,14,80)],'Rubber',cap='Rubber',line=0)
shaft('head__gunner',(0,716,20),(0,728,20),55,55,'Rubber',8)
shaft('head__gunner',(0,728,20),(0,732,20),40,40,'Neon',8,line=0)
shaft('head__gunner',(0,732,20),(0,736,20),23,23,'Rubber',8,line=0)
shaft('head__gunner',(86,664,-45),(151,814,-95),17,4,'Rubber')
shaft('head__gunner',(149,808,-94),(151,821,-95),19,19,'Neon')
block('head__boss',[(0,664,0,144,124),(0,691,0,151,130),(0,726,0,169,144)],'Core',cap='Rubber')
fin('head__boss',[0,695,115,65,35,0],[0,744,117,44,34,0],[0,858,120,1,1,0])

for joint,rows in parts.items():
    mesh=bpy.data.meshes.new(joint)
    coords,polys=[],[]
    for verts,_,_,_ in rows:
        polys.append(list(range(len(coords),len(coords)+len(verts))))
        coords.extend([(x/375,-z/375,y/375) for x,y,z in verts])
    mesh.from_pydata(coords,[],polys)
    for mat in mats: mesh.materials.append(mat)
    uv=mesh.uv_layers.new(name='ShadeDots')
    for poly,(_,mat,shade,grain) in zip(mesh.polygons,rows):
        poly.material_index=list(palette).index(mat)
        for loop,l,dot in zip(poly.loop_indices,shade,grain):
            uv.data[loop].uv=(l,1.-dot)
    mesh.update()
    obj=bpy.data.objects.new(joint,mesh)
    bpy.context.collection.objects.link(obj)
bpy.ops.export_scene.gltf(filepath=str(root/'public'/'fighter.glb'),export_format='GLB',export_animations=False)

# Present the editable source as a clean default outfit. Swap collections in
# the Outliner. The browser loads all options from the export above.
scene = bpy.context.scene
variants = {}
for obj in list(scene.objects):
    part = obj.name.partition('__')[2]
    name = part or 'Body'
    if name not in variants:
        collection = bpy.data.collections.new(name)
        scene.collection.children.link(collection)
        collection.hide_viewport = collection.hide_render = name not in ('Body', 'Grin')
        variants[name] = collection
    variants[name].objects.link(obj)
    scene.collection.objects.unlink(obj)
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type != 'VIEW_3D':
            continue
        space = area.spaces.active
        space.shading.type = 'SOLID'
        space.shading.color_type = 'MATERIAL'
        space.shading.show_backface_culling = True
        space.shading.show_cavity = True
        space.overlay.show_overlays = False
        view = space.region_3d
        view.view_perspective = 'ORTHO'
        view.view_location = (0, 0, 1.14)
        view.view_rotation = V((.17, -1., .09)).to_track_quat('Z', 'Y')
        view.view_distance = 3.95
bpy.ops.wm.save_as_mainfile(filepath=str(root/'art'/'Splotch.blend'), compress=True)
