"""Build Pulse, Rook, Jinx, their equipment and the arena rivals. Run via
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
outer=[(-146,655),(-123,684),(-85,696),(120,711),(160,661),(105,529),(19,511),(-5,510),(-110,526)]
inner=[(-118,647),(-107,663),(-68,675),(109,682),(128,661),(84,546),(19,531),(-3,529),(-91,543)]
back=[(-130,650),(-97,681),(-78,687),(100,693),(139,666),(99,561),(20,540),(-6,540),(-107,549)]
def helmetpaint(i,k):
    if i==4: return 'Ink'
    if i==5: return 'Rubber'
    if i==3: return ('Core',1.27 if k<4 else 1.17,lambda v:max(0.,.96-(v.y-542)*.014) if k==4 else 0)
    if i==2: return ('Core',1.23 if k in (0,1,2) else .94,.2 if k==4 else 0)
    if k in (5,6,7):return ('Core',.48,.17) if i==0 else 'Ink'
    return ('Core',lambda v:.9+max(0,v.y-548)*.003,lambda v:.98-(v.y-548)*.014+v.z*.002)
def shell(avatar, rear, edge):
    loft('head__'+avatar,[
        contour(scale(rear,.86),-120),contour(rear,-93),contour(edge,lambda x,y:facez(x,y)-26),
        contour(scale(edge,.98),facez),contour(inner,facez),contour(scale(inner,.95),lambda x,y:facez(x,y)-11),
        contour(scale(inner,.92),lambda x,y:facez(x,y)-13)
        ],helmetpaint,cap='Visor',line=4.6,base=('Core',lambda v:.81+(v.y-539)*.003,lambda v:.93-(v.y-551)/84-(119-abs(v.x))*.011))
shell('Pulse',back,outer)
def lensz(x,y): return facez(x,y)-12
# The display sits behind the front rim, with screen glare near the brow.
plaque('head__Grin',[(-93,605),(-55,577),(-32,598),(-1,572),(30,606),(53,587),(101,644),(58,558),(31,578),(0,545),(-32,574),(-55,550)],lensz,('Neon',lambda v:.91+(v.y-550)*.004,0))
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
plaque('head__player',[(-96,645),(-71,657),(7,667),(-66,624)],lensz,'Glass')
plaque('head__player',[(-96,635),(-99,645),(-102,613)],lensz,'Glass')
plaque('head__Pulse',[(-105,667),(-77,678),(42,687),(-57,684)],facez,'Flash')
plaque('head__Pulse',[(-146,655),(-122,683),(-78,695),(-105,667),(-119,646)],lambda x,y:facez(x,y)-1,('Core',1.53,0))
# Faceted asymmetric fins. The angled ridge catches highlights from above.
def fin(j,base,mid,tip,paint='Core'):
    secs=[]
    for x,y,z,a,b,tilt in [base,mid,tip]:
        secs.append([(x-a,y-tilt,z),(x-a*.4,y-tilt*.4,z+b),(x+a,y+tilt,z+b*.12),(x+a*.77,y+tilt*.77,z-b*.78),(x-a*.3,y-tilt*.3,z-b)])
    loft(j,secs,lambda r,i:'Ink' if (i==2 or (i==1 and r==0)) and j=='head__Pulse' else
        (paint,[1.21,.95,.67,.83,1.03][i],lambda v:.87-(v.y-base[1])/((tip[1]-base[1])*.32) if i in (1,2,3) else 0),line=3.8)
fin('head__Pulse',[78,655,-18,58,63,-25],[144,744,-19,43,37,-55],[244,865,-63,1,1,-1])
fin('head__Pulse',[-89,668,-25,37,41,-13],[-92,710,-45,40,35,3],[-137,772,-96,1,1,1])
plaque('head__Pulse',[(-112,555),(-122,613),(-116,606)],facez,'Flash')

def mirror(pts,s): return [(x*s,y) for x,y in pts]

# Rook's thick plated brow, central keystone and two curling ram horns.
ram=[(-159,668),(-134,721),(-79,743),(112,743),(159,684),(137,551),(43,515),(-40,515),(-135,551)]
shell('Rook',scale(ram,.96,618),ram)
def brow(x,y):return facez(x,y)+8
for s in [-1,1]:
    j='head__Rook'
    plaque(j,mirror([(0,675),(148,710),(104,746),(36,745),(0,714)],s),brow,('Rubber',1.63,.06),8,3.1)
    plaque(j,mirror([(4,684),(128,713),(104,735)],s),lambda x,y:brow(x,y)+9,'Steel')
    plaque(j,mirror([(3,690),(126,714),(97,729)],s),lambda x,y:brow(x,y)+12,'Core')
    plaque(j,mirror([(93,536),(135,553),(157,646),(128,620)],s),brow,'Rubber',10,2)
    for i in range(3):
        x,y=109+i*6,557+i*20
        plaque(j,mirror([(x,y),(x+18,y+7),(x+21,y+17),(x+3,y+10)],s),lambda x,y:brow(x,y)+12,'Cloth')
    # Sweep an octagonal profile along the outside and back inside the curl.
    arc=[]
    for x,y,z,r,a in [(119,670,-16,61,0),(182,706,-18,73,.55),(195,777,-12,59,1.66),
                     (143,819,-10,46,2.77),(92,812,-8,34,3.57),(80,758,19,19,5.19),
                     (124,744,66,2,6.)]:
        arc.append([((x-r*sin(a)*cos(t*pi/4))*s,y+r*cos(a)*cos(t*pi/4),z+r*sin(t*pi/4)) for t in range(8)])
    loft(j,arc,lambda r,i:'Rubber' if r==0 else
        ('Sole' if r<4 else 'Core',[1.04,1.,.79,.62,.48,.67,.85,1.02][i],.76 if i in (3,4) and r<=2 else 0),line=4.)
    for i in [2,3]:
        def enlarged(pts):
            center=sum(pts,V())/len(pts)
            return [center+(p-center)*1.065 for p in pts]
        loft(j,[enlarged([V(p).lerp(V(q),f) for p,q in zip(arc[i],arc[i+1])]) for f in [.04,.21]],'Rubber',line=1.5)
    shaft(j,(131*s,660,0),(175*s,660,0),52,49,'Rubber')
    shaft(j,(175*s,660,0),(189*s,660,0),34,32,'Core')
    shaft(j,(189*s,660,0),(194*s,660,0),19,13,'Neon',line=0)
    block(j,[(s*91,718,-27,31,91),(s*87,757,-26,28,72)],'Rubber',cap='Cloth')
plaque(j,[(0,660),(43,704),(0,772),(-43,704)],lambda x,y:brow(x,y)+18,'Ink',6,2.8)
loft(j,[contour([(0,670),(33,706),(0,759),(-33,706)],lambda x,y:brow(x,y)+25),
        contour([(0,688),(15,706),(0,735),(-15,706)],lambda x,y:brow(x,y)+38)],
        lambda r,i:['Rubber','Cloth','Core','Cloth'][i],cap='Neon',line=0)

# Jinx's fennec shell has a pointed chin, triangular cheek tufts and tall,
# inset ears. Both ears have a folded ridge, the shorter one tips outward.
fox=[(-151,662),(-118,704),(-76,720),(119,716),(153,673),(105,538),(23,508),(-24,508),(-111,536)]
shell('Jinx',scale(fox,.95,627),fox)
for s in (-1,1):
    j='head__Jinx'
    drop = 25 if s<0 else 0
    tip = 165 if s<0 else 133
    ear=mirror([(36,701),(49,771),(tip,887-drop),(171,743-drop),(122,690)],s)
    loft(j,[contour(scale(ear,.91,752),-92), contour(ear,-37),contour(scale(ear,.96,740),39)],
         lambda r,i:'Rubber' if i in (2,3) else 'Core',cap='Core',line=4.2)
    inside=mirror([(57,705),(65,765),(tip-13,844-drop),(151,745-drop),(116,699)],s)
    plaque(j,inside,40,'Rubber',4,1.7)
    plaque(j,scale(inside,.87,749),45,('Cloth',lambda v:.49+(v.y-700)/94,.24),3)
    plaque(j,mirror([(69,704),(tip-28,808-drop),(115,707)],s),49,'Neon')
    plaque(j,mirror([(tip-19,849-drop),(tip-4,864-drop),(tip-3,823-drop)],s),40,'Rubber')
    for i in range(2):
        dy=i*34
        section=mirror([(111,540+dy),(191+4*i,612+dy),(134,596+dy),(95,563+dy)],s)
        loft(j,[contour(section,-45),contour(section,12),contour(scale(section,.98),68)],
             lambda r,k:'Rubber' if k==0 else 'Core',cap=('Sole',1.1,.08),line=3.1)
    plaque(j,mirror([(100,581),(104,550),(163,624)],s),brow,'Sole',3,2)
    plaque(j,mirror([(22,531),(87,547),(61,531),(3,509)],s),brow,'Sole',4,1.5)
    plaque(j,mirror([(5,679),(62,696),(31,708)],s),brow,'Rubber',3)
    plaque(j,mirror([(27,706),(95,712),(57,702)],s),brow,'Sole',3)
    plaque(j,mirror([(30,676),(73,652),(106,668)],s),lambda x,y:-122,'Rubber',-2)
fin(j,[-6,704,17,26,33,-3],[-15,735,12,17,26,-11],[26,774,-3,1,1,1],'Cloth')

# The headphones leave the screen unobstructed even on the broadest shell.
for s in (-1,1):
    j='head__Phones'
    shaft(j,(124*s,633,33),(167*s,633,33),65,66,'Rubber',12)
    shaft(j,(167*s,633,33),(199*s,633,33),64,57,'Cloth',12)
    shaft(j,(199*s,633,33),(207*s,633,33),47,45,'Core',12)
    shaft(j,(207*s,633,33),(211*s,633,33),31,31,'Rubber')
    for l in [-1,0,1]:
        w=19-abs(l)*8
        shaft(j,(213*s,633-w,33+l*12),(213*s,633+w,33+l*12),3,3,'Neon',6,0)
    stem=[(156*s,680,43),(129*s,725,65),(57*s,751,75),(0,756,75)]
    for p,q in zip(stem,stem[1:]):
        shaft(j,p,q,13,14,'Rubber',6,1.8)
        shaft(j,(p[0],p[1]+4,p[2]+8),(q[0],q[1]+4,q[2]+8),7,7,'Cloth',6,0)

# Jewel-set crown with a continuous under-band and five rising points.
j='head__Crown'
shaft(j,(0,691,58),(0,747,58),84,98,'Rubber',10)
shaft(j,(0,709,58),(0,731,58),96,103,'Core',10)
shaft(j,(0,746,58),(0,755,58),79,65,('Cloth',.64,.11),10,1.8)
for i in range(5):
    angle=i*2*pi/5
    def crownpoint(t,y,r):
        a=angle+t*pi/5
        return (sin(a)*r,y,58+cos(a)*r)
    h=839 if i==0 else 819
    profile=[(-1,741,103),(-1,751,105),(0,h,122),(1,751,105),(1,741,103),(0,741,102)]
    loft(j,[[crownpoint(t,y,r+d) for t,y,r in profile] for d in [-12,0]],'Core',line=2.2)
    shaft(j,crownpoint(0,h-1,122),crownpoint(0,h+13,122),10,7,'Sole',6,1.8)
    # Front-facing inset gems as opposed to cylindrical studs.
    gem=[(-.23,772,109),(0,793,114),(.23,772,109),(0,754,105)]
    loft(j,[[crownpoint(t,y,r+d) for t,y,r in gem] for d in [1,7]],'Rubber',cap='Neon',line=1.9)

# Sculpted, hovering segmented halo. A separate pivot can bob and rotate.
for i in range(12):
    j='orbit__Halo'
    pts=[]
    for t in (i+.04,i+.96):
        a=t*pi/6
        pts.append([(sin(a)*r,y,-98+cos(a)*r) for r,y in
                    [(176,807),(152,807),(150,794),(178,794)]])
    loft(j,pts,lambda r,k:'Neon' if k==3 else 'Sole',line=2.5)
    if i%3==0:
        x,_,z=pts[0][0]
        shaft(j,(x,783,z),(x,813,z),4,17,'Core',4,1.6)
        shaft(j,(x,813,z),(x,840,z),17,1,'Sole',4,1.6)

# Neck, black base layer, flared jacket, split lapels and zip.
block('chest',[(0,412,0,55,53),(0,527,0,56,52)],'Rubber',line=2.8)
block('chest',[(0,287,0,55,42),(0,322,0,92,57),(0,354,0,97,65),(0,424,0,72,53)],'Rubber')
def coatpaint(i,k):
    if i==0:return 'Ink'
    if k in (0,4):return ('Cloth',1.04 if i==1 else .53,.0)
    return ('Cloth',[1,.64,.75,.8,1,.76,.77,.95][k],lambda v:max(0,1.17-abs(abs(v.x)-104)*.012-max(v.y-352,0)*.021))
block('coat',[(0,332,0,99,68,.20),(0,346,0,104,78,.19),(0,426,0,84,70,.20),(0,457,0,92,69,.24)],coatpaint,line=4.3)
plaque('coat',[(-4,344),(-2,453),(2,453),(4,344)],lambda x,y:79-(y-346)*.076,'Ink')
for s in (-1,1):
    plaque('coat',mirror([(43,398),(82,384),(83,350)],s),lambda x,y:79-(y-346)*.096,('Cloth',.58,lambda v:max(0,1.-(v.y-350)*.02)))
    plaque('coat',mirror([(69,448),(80,449),(99,353)],s),lambda x,y:78-(y-346)*.095,'Ink')
    # A rolled collar curling up in front and folding down behind the neck.
    collar=[
      [(1,438,96),(28,480,103),(36,502,105),(34,507,84),(1,452,82)],
      [(40,448,84),(53,480,105),(73,508,109),(65,516,78),(27,454,67)],
      [(115,472,76),(143,510,94),(146,522,94),(126,527,67),(92,467,57)],
      [(123,479,-23),(143,504,-29),(147,514,-23),(118,529,-17),(88,461,-25)],
      [(91,446,-76),(116,490,-93),(121,504,-81),(95,516,-72),(79,448,-55)],
      [(0,465,-105),(0,518,-115),(0,531,-107),(0,535,-85),(0,483,-64)]]
    loft('chest__Jacket',[[(x*s,y,z) for x,y,z in row] for row in collar],
        lambda r,i:('Cloth', [.49,1.26,.78,.39,.5][i],.19 if r==2 and i==0 else 0) if i!=4 else 'Ink',
        cap=('Cloth',.71,0),base='Ink',line=3.7)
    plaque('chest__Jacket',mirror([(7,446),(37,497),(52,477)],s),lambda x,y:106-(y-462)*.12,('Cloth',.88,0))
# Rear crest follows the taper of the jacket.
plaque('coat',[(13,465),(-52,465),(-7,423),(-38,425),(38,345),(18,403),(46,398)],lambda x,y:-79+(y-346)*.080,'Core',d=-1)

# Wrapped infinity scarf. The knot stays seated on the left shoulder.
j='chest__Scarf'
for floor,tilt in [(458,.105),(482,-.12),(502,.06)]:
    loft(j,[[(x,y+tilt*x,z) for x,y,z in ring((0,floor+u,0),w,12)]
        for u,w in [(-15,100),(-7,118),(13,113),(21,86)]],
        lambda r,i:('Cloth',[.4,1.13,.65][r],.2 if r==0 else 0),line=2.8)
plaque(j,[(-86,480),(-28,471),(-14,457),(-55,415),(-96,449)],114,'Core',8,3)
plaque(j,[(-83,460),(-57,471),(-34,458),(-56,430)],123,'Rubber',3)
plaque(j,[(-62,461),(-49,461),(-47,449),(-58,442)],127,'Neon')
block(j,[(-83,442,-91,30,39),(-84,473,-96,47,47),(-75,498,-102,37,41)],'Core')

# Flight suit. A segmented yoke, double webbing and metallic chest buckle
# leave the same gap at the spine as the ranger's power cells.
j='chest__Flightsuit'
block(j,[(0,447,0,79,88),(0,469,0,98,92),(0,495,0,79,86)],'Rubber',cap='Core')
block(j,[(0,341,0,103,88),(0,362,0,102,88)],'Rubber')
for s in [-1,1]:
    plaque(j,mirror([(12,357),(38,355),(83,475),(51,479)],s),94,'Rubber',10,3.1)
    plaque(j,mirror([(16,389),(36,379),(65,463),(50,459)],s),105,'Steel')
    for dy in [0,12]:
        plaque(j,mirror([(26+dy*.32,394+dy),(47+dy*.32,403+dy),(50+dy*.32,410+dy),(28+dy*.32,401+dy)],s),108,'Core')
    shaft(j,(91*s,350,-87),(113*s,482,-91),25,26,'Rubber')
    shaft(j,(92*s,360,-88),(110*s,462,-91),28,27,'Core')
    shaft(j,(89*s,325,-87),(93*s,352,-87),26,20,'Steel')
    shaft(j,(88*s,321,-87),(89*s,325,-87),17,17,'Neon',line=0)
shaft(j,(0,404,83),(0,404,111),38,35,'Steel')
shaft(j,(0,404,111),(0,404,122),25,22,'Rubber')
shaft(j,(0,404,122),(0,404,127),19,16,'Neon',6,0)
plaque(j,[(-22,368),(22,368),(30,339),(-30,339)],90,'Core',10,2)

def tilted(x,y,z,w,d,s,tilt,b=.34):
    return [(s*(x+u*cos(tilt)),y+u*sin(tilt),z+v) for u,_,v in rect(0,0,0,w,d,b)]

for s,tag in [(-1,'R'),(1,'L')]:
    upper,hand,thigh,shin=['%s%s'%(part,tag) for part in ('arm','hand','thigh','shin')]
    def section(rows):return [(x*s,y,*rest) for x,y,*rest in rows]
    shaft(upper,(127*s,411,0),(181*s,341,7),27,29,'Rubber')
    sleeve=[(77,433,0,38,41),(111,419,0,56,59),(137,398,0,57,55),(140,384,0,52,52),(144,377,0,43,45)]
    loft('sleeve'+tag,[tilted(*row,s,.66) for row in sleeve],
        lambda r,i:('Cloth',[.46,1.1,.53,.22][r]*([1,1.1,1,.68,1,.64,.6,.68][i]),.19 if r==2 else 0),
        line=3.8,base='Rubber',cap='Ink')
    loft(upper+'__Flightsuit',[tilted(*row,s,.66) for row in [(96,444,0,50,66),(113,431,0,66,73),(139,405,0,67,67),(148,397,0,61,62)]],
        lambda r,i:'Core' if r==1 else 'Rubber',line=3.8)
    plaque(upper+'__Flightsuit',mirror([(105,427),(123,442),(158,416),(135,410)],s),73,'Rubber')
    # Continuous gauntlet, dark cuff notch, solid mitten end.
    mitt=[(155,351,10,40,37),(164,347,10,47,43),(177,333,11,53,48),
          (181,328,12,50,48),(184,323,14,55,51),(211,288,25,65,61),
          (219,254,24,49,47),(225,238,24,22,32)]
    def glove(r,i):
        if r==2 and i in (5,6,7):return 'Ink'
        return ('Core',[1.26,1.08,.99,1.04,1.08,.84,.69][r]*[1.,1.15,1.07,.98,.99,.7,.66,.82][i],
                lambda v:.95-(v.y-228)*.019)
    loft(hand,[tilted(*row,s,.58,.4) for row in mitt],glove,base='Rubber',cap=('Core',.6,.77),line=4.)
    plaque(hand,mirror([(136,315),(144,304),(179,346)],s),lambda x,y:60-(y-331)*.24,'Ink')
    shaft(hand+'__Rook',(178*s,319,30),(190*s,310,89),62,56,'Rubber')
    shaft(hand+'__Rook',(190*s,310,89),(192*s,308,101),45,40,'Core')
    shaft(hand+'__Rook',(192*s,308,101),(193*s,307,110),29,26,'Rubber',4)
    shaft(hand+'__Rook',(193*s,307,110),(194*s,306,115),21,17,'Neon',4,0)
    for n in [-1,0,1]:
        shaft(hand+'__Jinx',((219+n*23)*s,256+n*12,56),((244+n*23)*s,209+n*12+abs(n)*10,65),14,1,'Sole',5,2.2)
    # Wide shorts with a slanted hem, leggings.
    shaft(shin,(65*s,226,0),(87*s,104,-2),33,35,'Rubber')
    loft(thigh,[tilted(*row,s,.17,.18) for row in [(72,198,0,51,53),(70,206,0,54,55),(49,319,0,44,55),(46,342,0,42,53)]],
        lambda r,i:'Ink' if r==0 else ('Rubber',[1.06,1.32,1.,.83,1.,.84,.58,.76][i],0),line=3.4)
    foot='foot'+tag
    # Leather hi-tops with reinforced toe, white tongue and lightning detail.
    block(foot,section([(117,5,23,101,97,.27),(117,12,23,100,98,.24),(115,38,24,96,96,.24),(114,43,24,94,93,.27)]),
        lambda r,i:('Sole',[.29,1.,.78][r],.66 if i==1 else 0),line=4.1,cap='Ink')
    block(foot,section([(113,42,24,90,92,.22),(108,78,23,84,83,.28),(96,108,4,65,60,.25),(90,146,-2,63,55,.18),(89,152,-2,56,47,.20)]),
        lambda r,i:('Cloth',.7 if r==3 else .65 if i in (2,6) else 1,lambda v:max(0,.94-(v.y-52)*.023) if i in (1,2,4,6,7) else 0),line=3.1)
    # White toe and outer side patch share a sloping seam.
    block(foot,section([(147,40,84,58,42,.23),(146,63,79,54,43,.24),(139,80,78,47,38,.24)]),
        lambda r,i:('Sole',.87 if r==0 else 1,.52 if i==1 else 0),line=2.9)
    tongue=[(116,110,49,33,20),(120,156,42,33,22),(119,166,39,26,21)]
    loft(foot,[tilted(*row,s,.14) for row in tongue],'Ink',line=0)
    loft(foot,[tilted(*row,s,.14) for row in [(115,115,53,31,20),(121,154,44,31,22),(119,165,42,24,20)]],
        lambda r,i:('Sole',lambda v:.74+.006*(v.y-110),0) if i==0 else 'Sole',line=2.7)
    plaque(foot,mirror([(40,78),(62,78),(85,64),(71,63),(93,40),(67,40),(38,61),(50,61)],s),lambda x,y:119-(y-42)*.28,'Rubber',d=.95)
    plaque(foot,mirror([(35,99),(62,78),(40,78)],s),lambda x,y:109-(y-78)*1.32,'Rubber',d=.95)
    # A broad reflective bolt continues across the side of the high-top.
    def outside(y):
        return 203-(y-42)*.306 if y<=78 else 192-(y-78)*1.033
    for patch in [[(0,47),(32,78),(59,78),(26,47)],[(32,78),(13,78),(54,107),(43,86),(65,86),(59,78)]]:
        loft(foot,[[(s*(outside(y)+u),y,z) for z,y in patch] for u in [-1,3]],'Rubber',line=0)
    # Rook's armored knee plates and Jinx's striped anklets.
    block(foot+'__Rook',section([(91,96,10,73,73),(90,129,6,72,69),(88,169,3,70,67),(88,179,3,62,61)]),
        lambda r,i:'Rubber' if r==0 else 'Steel' if r==2 else 'Core',line=3.6)
    plaque(foot+'__Rook',mirror([(103,88),(43,126),(89,177),(138,138)],s),85,'Rubber',5,2)
    plaque(foot+'__Rook',mirror([(102,104),(65,128),(91,161),(124,135)],s),91,'Cloth')
    shaft(shin+'__Jinx',(74*s,200,0),(83*s,142,0),39,38,'Sole',8,2.4)
    for h in [157,178]:
        shaft(shin+'__Jinx',((83-(h-143)*.16)*s,h,0),((81-(h-143)*.16)*s,h+10,0),40,40,'Cloth',8,0)
    for i in range(2):
        plaque(foot+'__Jinx',mirror([(77,85+i*12),(146,85+i*12),(139,92+i*12),(86,92+i*12)],s),
               lambda x,y:108-(y-78)*1.38,'Sole',4,1.5)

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

# The three wild challengers have their own proportions and pivot maps.
# Pouncer. Saw fins and a rudder on a low, running four-legged silhouette.
j='chest__pouncer'
block(j,[(0,124,-38,78,182),(0,204,-32,113,221),(0,289,-15,92,191),(0,342,20,54,142)],
    lambda r,i: 'Sole' if r==0 else ('Core',1,.8 if i in (2,6) else 0))
for y,z in [(316,51),(300,-39),(281,-124)]:
    fin(j,[0,y,z,34,47,0],[0,y+64,z-28,23,35,0],[0,y+132,z-95,2,3,0],'Cloth')
shaft('tail__pouncer',(0,237,-193),(0,303,-324),37,26,'Rubber')
fin('tail__pouncer',[0,258,-299,21,24,0],[0,338,-352,38,79,0],[0,441,-441,2,3,0],'Cloth')
j='head__pouncer'
block(j,[(0,168,225,77,62),(0,224,208,131,106),(0,324,200,146,128),(0,374,180,118,105),(0,404,136,54,62)],
    lambda r,i: ('Sole',.92,.25) if r==0 else ('Core',.88+r*.1,lambda v:.7-(v.y-241)/80),line=4)
def snout(x,y):
    return 317+.14*(y-224)
plaque(j,[(-110,338),(0,315),(110,338),(95,248),(0,224),(-95,248)],snout,'Visor',6,3)
for s,side in [(-1,'R'),(1,'L')]:
    plaque(j,mirror([(15,275),(98,316),(81,262),(46,250)],s),lambda x,y:snout(x,y)+9,'Neon',5)
    plaque(j,mirror([(59,255),(70,263),(64,293)],s),lambda x,y:snout(x,y)+15,'Ink',2)
    fin(j,[116*s,299,202,48,68,-10*s],[166*s,371,143,34,44,-10*s],[235*s,458,49,1,1,0],'Cloth')
    fin(j,[118*s,268,171,44,74,0],[157*s,289,120,46,53,0],[222*s,319,36,2,3,0],'Core')
    shaft(j,(68*s,227,310),(60*s,146,343),21,2,'Sole',5)
    shaft(j,(33*s,209,307),(30*s,178,332),13,2,'Sole',5,line=1.6)
    # Hip, hock and ankle fold independently from the big overhanging paws.
    shaft('thigh'+side+'__pouncer',(s*88,231,-154),(s*118,136,-204),70,41,'Cloth')
    shaft('shin'+side+'__pouncer',(s*118,150,-204),(s*126,60,-154),33,27,'Rubber')
    shaft('arm'+side+'__pouncer',(s*95,219,96),(s*149,95,106),55,29,'Rubber')
    for joint,x,z in [('hand',157,137),('foot',126,-153)]:
        leg=joint+side+'__pouncer'
        block(leg,[(s*x,9,z+20,57,74),(s*x,48,z+28,66,76),(s*x,127,z-19,51,51)],
            lambda r,i:'Rubber' if r==0 else ('Core',1.1,lambda v:1-(v.y-40)/61))
        for i in (-1,0,1):
            shaft(leg,(s*x+32*i,39,z+76),(s*x+34*i,12,z+125-9*abs(i)),18,3,'Sole',5,line=1.6)
block(j,[(0,196,305,46,35),(0,244,315,54,41),(0,264,303,31,31)],'Sole')
block(j,[(0,223,350,14,14),(0,254,348,33,20)],'Rubber',line=1.8)
fin(j,[0,343,239,47,61,0],[0,405,157,38,68,0],[0,486,43,2,3,0],'Cloth')

# Arcwing. A pair of veined, folding forewings and swept swallowtails.
j='chest__arcwing'
block(j,[(0,255,-99,29,41),(0,326,-65,70,69),(0,444,8,83,80),(0,492,28,47,51)],
    lambda r,i:'Cloth' if r==1 else 'Rubber')
for y,z,r in [(313,-96,54),(367,-60,69),(399,-34,78)]:
    shaft(j,(0,y,z),(0,y+21,z+13),r,r+3,'Core')
shaft('tail__arcwing',(0,278,-101),(0,177,-210),36,1,'Neon',6)
j='head__arcwing'
block(j,[(0,377,89,36,62),(0,450,78,113,97),(0,531,64,107,87),(0,568,37,43,52)],'Rubber')
fin(j,[0,451,161,24,22,0],[0,529,127,45,43,0],[0,613,15,4,7,0])
for s,side in [(-1,'R'),(1,'L')]:
    egg=mirror([(16,450),(53,515),(114,531),(117,452),(85,402),(40,413)],s)
    plaque(j,egg,lambda x,y:165-.35*abs(x),'Neon',39,3)
    plaque(j,mirror([(65,449),(88,499),(105,476),(85,445)],s),lambda x,y:208-.35*abs(x),'Flash')
    shaft(j,(s*62,522,51),(s*115,621,59),13,9,'Ink',6)
    shaft(j,(s*111,604,57),(s*141,654,57),23,4,'Core',6)
    for x in (67,111):
        shaft('chest__arcwing',(s*49,403,56),(s*x,314,x),21,7,'Rubber',6)
    upper='arm'+side+'__arcwing'
    lower='hand'+side+'__arcwing'
    def plane(x,y): return -39-.31*(abs(x)-55)-.3*(y-406)
    wing=mirror([(46,428),(183,584),(428,667),(344,474),(199,400),(65,385)],s)
    plaque(upper,wing,plane,('Core',1.12,lambda v:.99-(v.y-392)/108),19,5)
    # Angular veins trace a lightning bolt. Wrap them onto both faces.
    marks=mirror([(75,418),(289,592),(245,507),(373,609),(305,500),(183,444),(208,488)],s)
    for depth in [-4,20]:
        plaque(upper,marks,lambda x,y:plane(x,y)+depth,'Ink',3)
        plaque(upper,mirror([(187,567),(388,640),(260,580)],s),lambda x,y:plane(x,y)+depth,'Flash',3)
    wing=mirror([(59,411),(237,449),(340,318),(210,331),(179,195),(112,251)],s)
    def rear(x,y): return -56-.31*(abs(x)-55)+.78*(y-406)
    plaque(lower,wing,rear,'Cloth',12,4)
    for r,paint,dh in [(65,'Ink',14),(49,'Neon',18),(26,'Visor',22)]:
        spots=[(s*(184+r*cos(i*pi/4)),362+r*sin(i*pi/4)) for i in range(8)]
        plaque(lower,spots,lambda x,y:rear(x,y)+dh,paint,3)
        plaque(lower,spots,lambda x,y:rear(x,y)+9-dh,paint,3)

# Sower. A broad, scalloped fungus with hanging gills and seed-pod fists.
j='chest__sower'
loft(j,[ring((0,y,z),r,10) for y,r,z in [(121,81,0),(192,144,0),(249,141,0),(326,89,17),(392,97,32)]],
     lambda r,i:('Cloth',.75+r*.16,lambda v:.95-(v.y-144)/66),line=4)
shaft(j,(0,284,23),(0,320,21),104,101,'Sole',10)
j='head__sower'
block(j,[(0,292,33,81,88),(0,401,32,120,110),(0,477,21,106,121)],'Visor')
for s,side in [(-1,'R'),(1,'L')]:
    plaque(j,mirror([(23,370),(37,397),(73,391),(67,343),(49,335),(29,346)],s),127,'Neon',20,2)
    shaft('thigh'+side+'__sower',(s*68,184,0),(s*92,113,12),53,35,'Rubber')
    shaft('shin'+side+'__sower',(s*92,129,13),(s*96,57,0),31,34,'Cloth')
    leg='foot'+side+'__sower'
    block(leg,[(s*96,9,17,63,86),(s*96,53,18,66,88),(s*96,95,-11,37,58)],'Rubber')
    for i in (-1,0,1):
        shaft(leg,(s*96+31*i,47,55),(s*96+50*i,14,113-abs(i)*13),23,12,'Cloth',6,line=1.8)
    shaft('arm'+side+'__sower',(s*94,290,1),(s*186,248,38),29,38,'Rubber')
    hand='hand'+side+'__sower'
    loft(hand,[ring((s*x,y,z),r) for x,y,z,r in [(211,122,86,38),(224,173,96,68),(212,245,72,55),(180,270,43,33)]],
        lambda r,i:'Neon' if r!=2 else 'Cloth')
    for k in (-1,0,1):
        fin(hand,[213*s+33*k,125,111,24,24,0],[219*s+55*k,171,138,25,28,0],
            [216*s+67*k,236-14*abs(k),165,2,3,0],'Core')
    fin('chest__sower',[s*86,234,-89,43,34,0],[s*149,297,-137,39,29,0],[s*187,356,-192,3,5,0])
def canopy(y,r):
    return [(x,y+.12*z+8*(i%2),z) for i,(x,_,z) in enumerate(ring((0,0,0),r,14))]
loft(j,[canopy(y,r) for y,r in [(411,104),(422,200),(445,242),(478,247),(591,166),(638,76)]],
     lambda r,i: ('Sole',.75+.19*(i%2),.15) if r<2 else 'Ink' if r==2 else
        ('Core',.82+.16*(i%2)+.2*(r-3),lambda v:.86-(v.y-.12*v.z-478)/99),cap='Core',line=5)
for k in range(7):
    theta=(k+.25)*pi*2/7
    r=198
    x,z=r*cos(theta),r*sin(theta)
    a=V((x,542+.12*z,z))
    normal=V((x,144,z))
    shaft(j,a-normal*.088,a+normal*.045,39 if k%2 else 48,26 if k%2 else 35,'Sole',7,line=1.9)
shaft(j,(0,621,0),(0,662,0),68,44,'Neon')

# The first row of each cloth panel is sewn to the chest. UVs encode the
# cut pattern, independent of vertex reordering by the glTF exporter.
def panel(name, cols, rows, point):
    mesh=bpy.data.meshes.new(name)
    coords=[]
    faces=[]
    for j in range(rows+1):
        for i in range(cols+1):
            x,y,z=point(i/cols,j/rows)
            k=len(coords)
            coords.append((x/375,-z/375,y/375))
            if i and j:
                faces.append((k-cols-2,k-cols-1,k,k-1))
    mesh.from_pydata(coords,[],faces)
    mesh.materials.append(mats[2])
    uv=mesh.uv_layers.new(name='Pattern')
    for poly in mesh.polygons:
        poly.use_smooth=True
        for loop in poly.loop_indices:
            j,i=divmod(mesh.loops[loop].vertex_index,cols+1)
            uv.data[loop].uv=(i/cols,1-j/rows)
    mesh.update()
    bpy.context.collection.objects.link(bpy.data.objects.new(name,mesh))

for side,label in [(-1,'Left'),(1,'Right')]:
    # Split riding jacket with a swept corner and a short centre vent.
    def coat(u,t):
        a=1.82*u
        flare=t**1.18
        return (side*((112+47*flare)*sin(a)+17*flare),
                350-t*(183+59*sin(pi*(u+.16))-42*u),
                -(82+42*flare)*cos(a)-65*flare+10*t*sin(3*pi*u))
    panel('panel'+label+'__Jacket',6,7,coat)
    # Two unequal lengths emerge from opposite halves of the same knot.
    def streamer(u,t):
        w=(2*u-1)*(24+23*t)
        return (-81+side*(16+112*t)+w, 477-(187-35*side)*t**1.5+12*t*sin(pi*u),
                -121-(244+26*side)*t+w*side*.22+24*t**5*(1-abs(2*u-1)))
    panel('panel'+label+'__Scarf',4,10,streamer)
    # Loose ends of the double webbing under the flight harness.
    def strap(u,t):
        return (side*(89+67*t)+(u-.5)*(34+16*t),
                332-t*(164+22*side+18*u),-90-86*t+9*t*sin(pi*u))
    panel('panel'+label+'__Flightsuit',3,7,strap)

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
        collection.hide_viewport = collection.hide_render = name not in ('Body', 'player','Pulse','Jacket','Grin')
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
