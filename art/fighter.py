"""Build the playable fighters, their equipment and the arena rivals. Run via
blender --background --factory-startup --python art/fighter.py

Coordinates below are in turnaround pixels, Y up, facing +Z. One Blender object
per rigid joint / swappable part. Each face carries a palette slot. UVs are
hand-painted shade and dot coverage which the runtime shader reads directly.
"""
from pathlib import Path
from math import pi, sin, cos
from mathutils import Quaternion, Vector as V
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

def soft(j,sections,paint,**kw):
    # Bodies and limbs are round: every corner of a rect gets one more point,
    # and both halves keep the paint of the corner they came from.
    def curve(sec):
        out=[]
        for i,p in enumerate(sec):
            out.append(p)
            if i%2:
                before,after,q=V(sec[i-1]),V(sec[(i+2)%8]),V(sec[(i+1)%8])
                a,b=V(p),q
                out.append((a+b)*.5+((a-before).normalized()+(b-after).normalized())*(b-a).length*.15)
        return out
    face=[0,1,1,2,3,3,4,5,5,6,7,7]
    loft(j,[curve(sec) for sec in sections],
         (lambda r,i:paint(r,face[i])) if callable(paint) else paint,**kw)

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
# A vented plate and two lights across the back, the side a player sees most.
def backplate(avatar,y,w):
    j='head__'+avatar
    def edge(k,dz): return contour([(-w*k,y+34*k),(-w*.72*k,y-34*k),(w*.72*k,y-34*k),(w*k,y+34*k)],dz)
    loft(j,[edge(1,-114),edge(1,-127),edge(.9,-131)],lambda r,i:('Rubber',1.5,0),cap=('Rubber',1.9,0),line=2.2)
    for i in range(3):
        h=y+17-i*17
        r=w*(.52-.05*i)
        loft(j,[contour([(-r,h+4),(-r+3,h-4),(r-3,h-4),(r,h+4)],z) for z in (-130,-133)],'Ink',line=0)
    loft(j,[contour([(-w*.5,y-23),(w*.5,y-23),(w*.46,y-29),(-w*.46,y-29)],z) for z in (-130,-133)],'Neon',line=0)
# A round port on each cheek, square to the slope of the shell.
def port(avatar,s,x,y,z=-46):
    c,nrm=V((s*x,y,z)),V((s*.93,-.37,0))
    for a,b,r,paint in [(-12,9,30,('Rubber',1.6,0)),(9,13,22,('Core',1.05,0)),(13,15,12,'Ink')]:
        shaft('head__'+avatar,c+nrm*a,c+nrm*b,r,r-3,paint,10,2.4 if a<0 else 0)
shell('Pulse',back,outer)
backplate('Pulse',618,62)
port('Pulse',1,121,604)
port('Pulse',-1,122,604)
def lensz(x,y): return facez(x,y)-12
# Keep the menu swatches registered to the same cut paths as the visor.
glyphs={}
def display(face,pts,paint='Neon'):
    joint='head__'+face
    plaque(joint,pts,lensz,paint)
    glyphs[joint]=glyphs.get(joint,'')+'M'+' '.join(f'{x},{round(595-y)}' for x,y in pts)+'Z'
display('Grin',[(-93,605),(-55,577),(-32,598),(-1,572),(30,606),(53,587),(101,644),(58,558),(31,578),(0,545),(-32,574),(-55,550)],('Neon',lambda v:.91+(v.y-550)*.004,0))
# Alternate visor graphics. The two eyes share a slight rake with the brow.
for side in (-1,1):
    def eye(face,points):
        display(face,[(x*side,y+x*side*.045) for x,y in points])
    eye('Rush',[(9,594),(93,625),(75,603),(83,604),(52,578),(20,575)])
    eye('Rush',[(38,565),(64,575),(57,565),(40,560)])
    eye('Lovestruck',[(12,603),(25,621),(39,621),(49,608),(60,621),(74,621),
                       (85,608),(84,594),(46,557),(12,589)])
    eye('Knockout',[(16,612),(28,624),(48,605),(67,626),(80,615),(61,593),
                    (78,575),(64,562),(47,581),(28,563),(15,574),(35,593)])
    eye('Bolt',[(82,624),(24,591),(48,586),(17,551),(77,594),(54,599)])
    eye('Joy',[(10,576),(43,614),(51,614),(87,578),(75,566),(47,592),(22,564)])
    eye('Glimmer',[(48,630),(59,605),(87,593),(59,582),(48,554),(37,582),(9,593),(37,605)])
    eye('Ovals',[(31,575),(31,612),(36,622),(46,627),(56,627),(66,622),(71,612),
                 (71,575),(66,565),(56,560),(46,560),(36,565)])
    for i in range(3):
        x=20+i*23
        h=593+14*(i if side>0 else 2-i)
        eye('Levels',[(x,565),(x+17,565),(x+17,h),(x,h)])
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
backplate('Rook',612,64)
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

# Reef. A swept dorsal blade with a sharp leading ridge, flanking fins
# and three gill slots in each of the wide cheek plates.
shark=[(-166,648),(-130,692),(-59,712),(111,704),(171,652),(142,548),(77,512),(-68,512),(-144,546)]
shell('Reef',scale(shark,.91),shark)
backplate('Reef',612,64)
j='head__Reef'
def dorsal(y,front,rear,r):
    mid=.4*front+.6*rear
    return [(0,y,front),(r,y,mid),(.56*r,y,rear),(-.56*r,y,rear),(-r,y,mid)]
loft(j,[dorsal(678,95,-103,50),dorsal(751,21,-96,31),
        dorsal(817,-50,-109,17),dorsal(864,-134,-140,2)],
     lambda r,k:('Core',[.86,.69,.53,1.04,1.31][k],.41 if k==1 and r==0 else 0),line=3.6)
for s in (-1,1):
    def flipper(x,y,z,h,r):
        return [(x*s,y+h,z),(x*s,y,z+r),(x*s,y-h,z),(x*s,y-h*.32,z-r)]
    loft(j,[flipper(136,603,-19,47,87),flipper(197,595,-90,22,49),
            flipper(252,582,-176,2,2)],lambda r,k:('Core',[1.2,.58,.67,1.03][k],0),line=3.4)
    for i in range(3):
        x,y=101+7*i,554+23*i
        plaque(j,mirror([(x,y),(x+29,y+15),(x+31,y+24),(x,y+10)],s),facez,'Ink',4)
plaque(j,[(-119,673),(-102,684),(-4,695),(-76,683)],facez,'Flash',3)

# Skip. The shorter ear folds down and forward over the top of its socket.
hare=[(-154,647),(-123,698),(-58,720),(113,709),(155,656),(126,541),(69,510),(-55,510),(-124,541)]
shell('Skip',scale(hare,.95),hare)
backplate('Skip',612,64)
for s in (-1,1): port('Skip',s,131,606)
j='head__Skip'
for s,outline,inlay in [
    (-1,[(36,686),(43,834),(86,890),(124,887),(148,841),(99,683)],
        [(54,698),(59,827),(91,867),(114,864),(128,839),(85,694)]),
    (1,[(30,690),(76,799),(121,812),(151,763),(97,688)],
       [(48,701),(83,782),(117,791),(130,768),(82,701)])]:
    pts=mirror(outline,s)
    loft(j,[contour(pts,-62),contour(pts,12),contour(pts,33)],
         lambda r,k:'Rubber' if r==0 and k==0 else ('Core',.74 if r==0 else 1.18,0),
         cap='Core',line=4.2)
    plaque(j,mirror(inlay,s),34,'Rubber',6,1.6)
    inset=[(s*(85+.78*(x-85)),710+.91*(y-710)) for x,y in inlay]
    plaque(j,inset,41,('Cloth',lambda v:.72+(v.y-710)*.004,.12),2)
fold=[(75,797),(112,818),(177,801),(201,757),(187,735),(138,746)]
loft(j,[contour(fold,-32),contour(fold,50),contour(fold,72)],
     lambda r,k:'Rubber' if k>=3 else 'Core',cap=('Core',1.13,lambda v:.72-(v.y-739)*.021),line=4)
plaque(j,[(92,797),(116,810),(166,797),(110,804)],73,'Flash')
plaque(j,[(-120,675),(-101,695),(-30,705),(-90,691)],facez,'Flash',3)

# Stag. Inward hooks are solid forks, with a lacquered tip and a dark
# inside plane that keeps the negative space clear at arena scale.
beetle=[(-171,643),(-126,698),(-90,713),(117,711),(173,651),(127,545),(76,512),(-73,512),(-131,542)]
shell('Stag',scale(beetle,.98),beetle)
backplate('Stag',612,64)
for s in (-1,1): port('Stag',s,142,606)
j='head__Stag'
for s in (-1,1):
    horn=mirror([(74,683),(135,745),(98,797),(149,789),(145,817),
                 (188,831),(222,746),(149,662)],s)
    def hornz(x,y):return 38-(y-685)*.49
    loft(j,[contour(horn,lambda x,y:hornz(x,y)-75),contour(horn,hornz)],
         lambda r,k:'Ink' if k in (0,1,2) else ('Rubber',1.7,0),
         cap=('Rubber',2.2,lambda v:.85-(v.y-675)*.011),line=4.4)
    tip=mirror([(143,797),(125,832),(92,870),(147,853),(190,831),(183,810)],s)
    loft(j,[contour(tip,lambda x,y:hornz(x,y)-73),contour(tip,lambda x,y:hornz(x,y)+6)],
         ('Core',.71,.24),cap=('Core',1.19,0),line=3.6)
    plaque(j,mirror([(131,727),(150,749),(107,791),(145,744)],s),
           lambda x,y:hornz(x,y)+3,'Steel')
crest=[(-82,692),(-53,747),(0,738),(53,747),(82,692),(3,684)]
loft(j,[contour(crest,-72),contour(crest,36),contour(crest,brow)],
     ('Core',.84,0),cap=('Core',1.16,0),line=3.2)
plaque(j,[(-46,739),(0,732),(24,736),(-39,728)],lambda x,y:brow(x,y)+2,'Flash')

# Pip. A squat amphibian shell with two recessed circular beacons.
frog=[(-182,628),(-153,675),(-80,705),(130,695),(185,630),(140,543),(82,511),(-80,511),(-139,542)]
shell('Pip',scale(frog,.94),frog)
backplate('Pip',612,64)
for s in (-1,1): port('Pip',s,152,602)
j='head__Pip'
for s in (-1,1):
    def pod(z,r):
        return [(s*(108+r*cos(a*pi/5)),726+r*sin(a*pi/5),z) for a in range(10)]
    loft(j,[pod(-84,48),pod(-47,70),pod(54,68),pod(93,54),pod(98,41),pod(92,37)],
         lambda r,k:'Rubber' if r==4 else ('Core',[.72,.91,1.17,1.03][r],.48 if k>6 else 0),
         cap='Visor',line=3.6)
    loft(j,[pod(93,24),pod(99,21)],'Cloth',cap='Neon',line=0)
    plaque(j,mirror([(131,769),(112,778),(83,771),(112,782)],s),92,'Flash')
plaque(j,[(-77,691),(-52,696),(25,692),(-33,691)],facez,'Flash',3)

# Beat. A fitted arch with a continuous colour insert, large padded cups,
# and a five-bar meter recessed inside each stepped speaker rim.
phones=[(-141,649),(-111,686),(-85,718),(87,718),(146,656),(110,543),(62,510),(-57,510),(-113,540)]
shell('Beat',scale(phones,.94),phones)
backplate('Beat',612,64)
j='head__Beat'
def band(a,r,z):
    return (r*sin(a),646+r*.88*cos(a),z)
angles=[i*.16 for i in range(-8,9)]
loft(j,[[band(a,r,z) for r,z in [(157,32),(197,32),(197,-46),(157,-46)]] for a in angles],
     'Rubber',line=4.5)
loft(j,[[band(a,r,z) for r,z in [(169,36),(187,36),(187,-51),(169,-51)]] for a in angles],
     lambda r,k:'Cloth' if k%2==0 else 'Rubber',line=0)
for s in (-1,1):
    block(j,[(169*s,699,-7,34,55),(163*s,726,-7,34,56),(153*s,742,-7,35,53)],'Core',line=3.2)
    def cup(x,r):
        return [(x*s,622+r*cos(k*pi/7),-7+r*sin(k*pi/7)) for k in range(14)]
    loft(j,[cup(116,74),cup(138,94),cup(159,94),cup(184,86),cup(208,67)],
         lambda r,k:'Rubber' if r<2 else ('Cloth',1.22 if k<3 or k>11 else .81,.36 if 5<k<10 else 0),
         cap='Cloth',line=3.9)
    loft(j,[cup(208,61),cup(215,59),cup(215,50),cup(211,48)],
         lambda r,k:'Core' if r==1 else 'Ink',cap='Visor',line=1.7)
    for i in range(5):
        z=-7+s*(i-2)*14
        loft(j,[[(x*s,y,z+w) for y,w in [(601,-5),(601,5),(618+9*i,5),(618+9*i,-5)]]
                for x in (212,215)],'Neon',line=0)
plaque(j,[(-94,685),(-65,695),(39,693),(-53,689)],facez,'Flash',3)

# Neck, black base layer, flared jacket, split lapels and zip.
block('chest',[(0,412,0,55,53),(0,527,0,56,52),(0,560,0,50,46)],'Rubber',line=2.8)
block('chest__Classic',[(0,287,0,55,42),(0,322,0,92,57),(0,354,0,97,65),(0,424,0,72,53)],'Rubber')
def coatpaint(i,k):
    if i==0:return 'Ink'
    if k in (0,4):return ('Cloth',1.04 if i<4 else .9,.0)
    return ('Cloth',[1,.64,.75,.8,1,.76,.77,.95][k],lambda v:max(0,1.17-abs(abs(v.x)-104)*.012-max(v.y-352,0)*.021))
# A pelvis closes the gap between the shorts under every outfit.
soft('chest',[rect(0,256,0,26,34),rect(0,284,0,60,47),rect(0,330,0,84,58)],('Rubber',1.1,0),line=2.8)
soft('coat__Classic',[rect(0,332,0,96,68,.24),rect(0,346,0,105,79,.24),rect(0,388,0,101,80,.26),
                      rect(0,428,0,99,75,.3),rect(0,452,0,90,68,.34),rect(0,466,0,66,54,.36)],coatpaint,line=4.3)
def coatz(y):
    # How far out the front of the jacket is at each height.
    for (a,p),(b,q) in zip(COAT,COAT[1:]):
        if y<=b: return p+(q-p)*max(0,y-a)/(b-a)
    return COAT[-1][1]
COAT=[(346,79),(388,80),(428,75),(452,68)]
def seam(j,x0,x1,w,side=1):
    # A line down the jacket that bends where the jacket does.
    ys=[346,388,428,450]
    for a,b in zip(ys,ys[1:]):
        def at(y): return x0+(x1-x0)*(y-346)/104
        plaque(j,[(at(a)-w,a),(at(b)-w,b),(at(b)+w,b),(at(a)+w,a)],lambda x,y:side*coatz(y)-(.4 if side>0 else -.4),'Ink',2.4*side)
seam('coat__Classic',0,0,3)
# Ribbed waistband, one rib to a stripe, and a pull that hangs off the zip.
soft('coat__Classic',[rect(0,327,0,97,71,.24),rect(0,331,0,104,79,.24),rect(0,346,0,107,82,.24),rect(0,350,0,101,76,.24)],
      lambda r,i:('Cloth',[.5,.62,.5][r]*(1 if i%4 else 1.12),.0),line=3)
for i in range(-3,4):
    if i: plaque('coat__Classic',[(i*22-1.6,333),(i*22+1.6,333),(i*22+1.6,345),(i*22-1.6,345)],80.5,'Ink',1.4)
loft('coat__Classic',[contour([(-6,440),(6,440),(8,418),(0,410),(-8,418)],z) for z in (74,82)],'Core',line=1.8)
for s in (-1,1):
    # Slanted welt pockets with a bright lip.
    loft('coat__Classic',[contour(mirror([(44,382),(54,388),(80,362),(72,354)],s),z) for z in (76,82)],('Core',.96,0),line=1.9)
    loft('coat__Classic',[contour(mirror([(50,381),(54,384),(75,363),(72,360)],s),z) for z in (82,83.5)],'Ink',line=0)
for s in (-1,1):
    seam('coat__Classic',62*s,54*s,2.2)
    # A rolled collar curling up in front and folding down behind the neck.
    collar=[
      [(1,438,96),(28,480,103),(36,502,105),(34,507,84),(1,452,82)],
      [(40,448,84),(53,480,105),(73,508,109),(65,516,78),(27,454,67)],
      [(115,472,76),(143,510,94),(146,522,94),(126,527,67),(92,467,57)],
      [(123,479,-23),(143,504,-29),(147,514,-23),(118,529,-17),(88,461,-25)],
      [(91,446,-76),(116,490,-93),(121,504,-81),(95,516,-72),(79,448,-55)],
      [(0,465,-105),(0,518,-115),(0,531,-107),(0,535,-85),(0,483,-64)]]
    # It opens outward under the chin and stays below the helmet's rim.
    def opened(x,y,z):
        up=max(0,y-478)
        return (x*s*(1+up*.0016),y-5-up*(.22+.36*max(0,min(1,-z/60))),z*(1+up*.0016))
    loft('chest__Jacket',[[opened(*p) for p in row] for row in collar],
        lambda r,i:('Cloth', [.49,1.26,.78,.39,.5][i],.19 if r==2 and i==0 else 0) if i!=4 else 'Ink',
        cap=('Cloth',.71,0),base='Ink',line=3.7)
    plaque('chest__Jacket',mirror([(7,440),(37,482),(52,468)],s),lambda x,y:107-(y-462)*.12,('Cloth',.88,0))
# Rear crest follows the taper of the jacket.
plaque('coat__Classic',[(13,465),(-52,465),(-7,423),(-38,425),(38,345),(18,403),(46,398)],lambda x,y:-80+max(0,y-388)*.13,'Core',d=-2)

# Wrapped collar. The knot and streamers can be worn with any outfit.
j='chest__Wrap'
for floor,tilt in [(455,.08),(473,-.08),(488,.03)]:
    loft(j,[[(x,y+tilt*x,z) for x,y,z in ring((0,floor+u,0),w,12)]
        for u,w in [(-15,100),(-7,118),(13,113),(21,86)]],
        lambda r,i:('Cloth',[.4,1.13,.65][r],.2 if r==0 else 0),line=2.8)
plaque(j,[(-86,480),(-28,471),(-14,457),(-55,415),(-96,449)],114,'Core',8,3)
plaque(j,[(-83,460),(-57,471),(-34,458),(-56,430)],123,'Rubber',3)
plaque(j,[(-62,461),(-49,461),(-47,449),(-58,442)],127,'Neon')
block('chest__Scarf',[(-83,442,-106,30,42),(-84,473,-122,47,47),(-75,498,-110,37,41)],'Cloth')
shaft('chest__Scarf',(-95,473,-161),(-95,473,-172),18,16,'Core',6,2)
# A raised shoulder seam bridges the ranger's two cells.
for name,paint in [('BoltCape','Cloth'),('SplitCape','Core')]:
    block('chest__'+name,[(0,435,-111,82,39),(0,459,-109,91,46),(0,473,-102,79,43)],
          'Rubber',cap=paint,line=2.5)
    for s in (-1,1):
        shaft('chest__'+name,(s*62,455,-146),(s*62,455,-162),16,13,paint,6,1.9)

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

# Sneakers. One outline of a foot, seen from above, from the toe round the outer
# side to the heel and back. U runs outward and T from heel to toe.
last=[(.06,1.),(.5,.93),(.84,.74),(1.,.42),(.95,.05),(.8,-.35),(.8,-.72),(.5,-.96),
      (0,-1.03),(-.5,-.96),(-.76,-.72),(-.68,-.35),(-.74,.05),(-.88,.42),(-.8,.76),(-.42,.95)]
# Height, heel, toe, half width and how round the outline has become.
shape_=[(38,-78,136,63,0),(60,-80,138,65,0),(78,-79,128,62,0),(93,-76,100,56,.2),
       (110,-72,74,51,.5),(130,-67,60,50,.8),(150,-66,57,54,.95)]
def toed(s,u,y,z):
    # Toes point a little outward.
    return (s*(92+u*cos(.2)+z*sin(.2)),y,z*cos(.2)-u*sin(.2))
def last_at(y,out=0,rows=shape_,lift=0,tilt=0):
    n=0
    while n<len(rows)-2 and y>rows[n+1][0]: n+=1
    a,b=rows[n],rows[n+1]
    f=max(0,min(1,(y-a[0])/(b[0]-a[0])))
    heel,toe,w,oval_=[p+(q-p)*f for p,q in zip(a[1:],b[1:])]
    points=[]
    for i,(u,t) in enumerate(last):
        angle=i*pi/8
        u,t=u+(sin(angle)-u)*oval_,t+(cos(angle)-t)*oval_
        z=(heel+toe)/2+t*((toe-heel)/2+out)
        points.append((u*(w+out),y+lift*max(0,(z-60)/80)**2-tilt*z,z))
    return points
def sneaker(j,s):
    light=[1.16,1.12,1.04,.98,.94,.86,.76,.68,.62,.66,.72,.78,.86,.94,1.06,1.14]
    def wear(rows,paint,**kw):
        loft(j,[[toed(s,*p) for p in row] for row in rows],paint,**kw)
    def cut(rows,keep,paint,deep=16,**kw):
        # A panel over part of the upper, closed behind so that it has an edge.
        secs=[]
        for row in rows:
            arc=[row[i%16] for i in keep]
            back=[(u*.72,y,z+(deep if arc[0][2]<0 else -deep)) for u,y,z in (arc[-1],arc[0])]
            secs.append(arc+back)
        n=len(keep)
        wear(secs,lambda r,i:(paint,light[keep[i]%16]*1.02 if i<n-1 else .8,0) if isinstance(paint,str) else paint(r,i),**kw)
    # Grippy outsole, a fat midsole that lifts at the toe, and a stripe.
    sole=[(0,-80,136,64,0),(12,-84,142,68,0),(26,-90,149,73,0),(44,-85,141,67,0)]
    wear([last_at(y,0,sole,8) for y in (3,13)],('Rubber',1.2,0),line=3.6)
    wear([last_at(y,0,sole,8) for y in (13,26,44)],
         lambda r,i:('Sole',light[i]*(.92 if r==0 else 1.06),.5 if r==0 and 4<i<13 else 0),line=3.6,cap='Ink')
    wear([last_at(y,1.6,sole,8) for y in (21,28)],'Cloth',line=0)
    wear([last_at(y) for y in (38,60,78,93,110,130,150)],
         lambda r,i:('Cloth',light[i]*1.04,lambda v:max(0,.95-(v.y-44)*.02) if 4<i<13 else 0),line=3.4)
    # Rubber toe cap and a heel counter, one curved piece each.
    cut([last_at(y,o,shape_,3) for y,o in [(40,5),(60,6),(74,5),(81,1)]],[13,14,15,16,17,18,19],
        lambda r,i:('Sole',[1.12,1.08,1.,.94,.98,1.08,.8,.8,.8][i]*[.94,1.05,1.16][r],.45 if r==0 and i==3 else 0),line=2.9)
    cut([last_at(y,o) for y,o in [(42,4),(64,6),(100,5),(108,1)]],[5,6,7,8,9,10,11],'Core',line=2.8)
    # Padded collar, higher behind the ankle.
    wear([last_at(y,o,shape_,0,.13) for y,o in [(134,1),(139,7),(150,7),(155,0)]],
         lambda r,i:('Rubber',[1.2,1.8,1.5][r]*light[i],0),line=2.8,cap='Ink')
    # A dark tongue with a pale padded tip, and three fat laces across it.
    def pad(y,z,w,d):
        return [toed(s,u*w,y,z+q*d) for u,q in [(-1,-.4),(-.7,.7),(-.3,1),(.3,1),(.7,.7),(1,-.4)]]
    loft(j,[pad(y,z,w,d) for y,z,w,d in [(88,96,28,13),(108,70,28,13),(132,56,29,14),(148,57,30,14)]],('Rubber',1.7,0),line=2.4)
    loft(j,[pad(y,z,w,d) for y,z,w,d in [(144,57,31,16),(151,59,33,18),(166,63,30,16),(171,64,22,10)]],
         lambda r,i:('Sole',[.95,1.1,1.2][r],0),line=2.8)
    for y,z in [(97,99),(114,82),(132,75)]:
        rows=[]
        for u,dy,dz in [(-39,-7,-17),(-22,0,-1),(0,2,3),(22,0,-1),(39,-7,-17)]:
            rows.append([toed(s,u,y+dy+a,z+dz+b) for a,b in [(-5.5,1),(0,6),(5.5,-1),(0,-7)]])
        loft(j,rows,lambda r,i:('Sole',[.8,1.15,1.2,.8][i],0),line=2.2)
    # The bolt runs down the outer side, on the curve of the upper.
    def side(z,y,out):
        row=last_at(y,out)[2:8]
        for (u,_,a),(v,_,b) in zip(row,row[1:]):
            if b<=z<=a: return toed(s,u+(v-u)*(a-z)/(a-b),y,z)
        return toed(s,row[-1][0],y,z)
    for patch in [[(-22,112),(-4,112),(18,82),(-6,82)],[(-6,90),(34,90),(22,72),(4,72)],[(4,78),(30,78),(52,48),(36,48)]]:
        loft(j,[[side(z,y,o) for z,y in patch] for o in (0,3.4)],'Rubber',line=0)

def tilted(x,y,z,w,d,s,tilt,b=.34):
    return [(s*(x+u*cos(tilt)),y+u*sin(tilt),z+v) for u,_,v in rect(0,0,0,w,d,b)]

for s,tag in [(-1,'R'),(1,'L')]:
    upper,hand,thigh,shin=['%s%s'%(part,tag) for part in ('arm','hand','thigh','shin')]
    def section(rows):return [(x*s,y,*rest) for x,y,*rest in rows]
    shaft(upper,(127*s,411,0),(181*s,341,7),27,29,'Rubber')
    sleeve=[(70,440,0,36,46),(100,430,0,57,63),(130,404,0,60,60),(140,386,0,54,54),(144,377,0,43,45)]
    soft('sleeve'+tag+'__Classic',[tilted(*row,s,.66) for row in sleeve],
        lambda r,i:('Cloth',[.46,1.1,.53,.22][r]*([1,1.1,1,.68,1,.64,.6,.68][i]),.19 if r==2 else 0),
        line=3.8,base='Rubber',cap='Ink')
    soft('sleeve'+tag+'__Classic',[tilted(*row,s,.66) for row in [(139,386,0,52,52),(141,383,0,57,57),(148,374,0,55,55),(150,371,0,48,48)]],
        lambda r,i:('Cloth',[.62,.78,.5][r]*(1. if i%2 else .82),0),line=2.6,cap='Ink')
    soft(upper+'__Flightsuit',[tilted(*row,s,.66) for row in [(96,444,0,50,66),(113,431,0,66,73),(139,405,0,67,67),(148,397,0,61,62)]],
        lambda r,i:'Core' if r==1 else 'Rubber',line=3.8)
    plaque(upper+'__Flightsuit',mirror([(105,427),(123,442),(158,416),(135,410)],s),73,'Rubber')
    # Glove space: +Z runs from the elbow to the knuckle pad, +Y exits
    # at the thumb. Mirror the thumb onto the palm side of each mitt.
    def pad(rows,paint,**kw):
        loft(hand,[[(s*u,v,z) for u,_,v in rect(x,0,y,w,h,.42)]
                   for z,x,y,w,h in rows],paint,**kw)
    pad([(-9,0,0,37,39),(4,0,0,46,48),(30,0,0,48,50),(38,0,0,41,44)],
        lambda r,i:'Rubber' if r==2 else ('Core',1.08,.18),base='Rubber')
    pad([(34,0,0,41,44),(59,2,1,55,59),(103,1,0,56,63),(128,3,0,45,53),(137,6,0,28,37)],
        lambda r,i:('Core',[1.06,1.03,.93,.84][r]*[1.2,1.1,1.,.81,.63,.73,.85,1.][i],
                    lambda v:max(0,.42-v.y*.012)),cap=('Core',.95,.25),line=4)
    pad([(49,-33,22,15,20),(71,-45,27,23,27),(103,-49,18,22,29),(123,-42,7,17,21)],
        ('Core',1.07,.08),cap=('Core',.85,.31),line=3.1)
    # Two tapered creases on the curled side of the knuckle pad.
    for y in (-17,14):
        plaque(hand,[(-42*s,y-4),(-42*s,y+4),(-22*s,y+2),(8*s,y-2),(-22*s,y-3)],
               lambda x,y:137-max(0,abs(x)-22)*.45,'Ink',1.5)
    # A strap with a raised tab closes the cuff on the back of the hand.
    pad([(8,0,0,48,50),(11,0,0,51,53),(24,0,0,52,54),(27,0,0,49,51)],
        lambda r,i:('Cloth',[.7,1.,.7][r]*[1.1,1.12,1.,.8,.66,.74,.86,1.][i],0),base='Rubber',line=2.4)
    loft(hand,[[(s*x,y+dy,z+dz) for dy,dz in [(-17,-11),(17,-11),(17,11),(-17,11)]] for x,y,z in [(48,0,17.5),(57,0,17.5)]],
         ('Rubber',1.8,0),line=2.)
    loft(hand,[[(s*x,y+dy,z+dz) for dy,dz in [(-9,-4),(9,-4),(9,4),(-9,4)]] for x,y,z in [(56,0,17.5),(59.5,0,17.5)]],'Core',line=0)
    # A stitched pad protects the back of the mitt.
    loft(hand,[[(s*x,y*k,79+(z-79)*k) for y,z in [(-20,58),(20,58),(27,79),(18,100),(-18,100),(-27,79)]] for x,k in [(50,1),(61,1),(64,.8)]],
         ('Cloth',.86,0),cap=('Cloth',1.08,0),line=2.4)
    shaft(hand+'__Rook',(s*32,0,52),(s*65,0,59),54,51,'Rubber')
    shaft(hand+'__Rook',(s*65,0,59),(s*74,0,60),42,38,'Core')
    shaft(hand+'__Rook',(s*74,0,60),(s*82,0,61),28,25,'Rubber',4)
    shaft(hand+'__Rook',(s*82,0,61),(s*87,0,62),20,17,'Neon',4,0)
    for n in [-1,0,1]:
        shaft(hand+'__Jinx',(s*31,n*27,119),(s*20,n*30,172-abs(n)*10),14,1,'Sole',5,2.2)
    # Wide shorts with a slanted hem, leggings.
    # Knee, calf and ankle.
    loft(shin,[ring((x*s,y,z),w) for x,y,z,w in [(65,230,0,32),(69,205,2,37),(76,170,-5,40),(83,132,-5,33),(87,104,-3,29)]],
         ('Rubber',1.1,0),line=2.8)
    soft(thigh+'__Classic',[tilted(*row,s,.17,.3) for row in [(72,198,0,51,53),(70,206,0,54,55),(49,319,0,44,55),(46,342,0,42,53)]],
        lambda r,i:'Ink' if r==0 else ('Rubber',[1.5,1.9,1.4,1.1,1.3,1.1,.8,1.1][i],0),line=3.4)
    soft(thigh+'__Classic',[tilted(*row,s,.17,.3) for row in [(71,203,0,55,57),(70.6,206,0,58,60),(68,222,0,57,59),(67.6,225,0,53,55)]],
        lambda r,i:('Rubber',[1.7,2.3,1.9,1.5,1.7,1.4,1.1,1.4][i]*(.8 if r==0 else 1.12),0),line=2.6)
    # A piped side seam and a slanted pocket on the front.
    loft(thigh+'__Classic',[[(s*(x+k),y,z) for k,z in [(-4,-8),(2.5,-7),(2.5,7),(-4,8)]] for x,y in [(119,228),(94,322)]],'Core',line=1.4)
    plaque(thigh+'__Classic',mirror([(42,306),(47,307),(68,276),(63,273)],s),lambda x,y:56.5-(y-290)*.02,'Ink',2)
    foot='foot'+tag
    sneaker(foot,s)
    # Rook's armored knee plates and Jinx's striped anklets.
    block(foot+'__Rook',section([(97,92,8,66,76),(96,118,8,68,78),(95,157,7,66,77),(95,170,7,58,72)]),
        lambda r,i:'Rubber' if r==0 else 'Steel' if r==2 else 'Core',line=3.6)
    plaque(foot+'__Rook',mirror([(103,78),(47,114),(89,162),(136,126)],s),88,'Rubber',5,2)
    plaque(foot+'__Rook',mirror([(102,92),(67,116),(91,147),(122,123)],s),94,'Cloth')
    shaft(shin+'__Jinx',(74*s,200,0),(83*s,142,0),39,38,'Sole',8,2.4)
    for h in [157,178]:
        shaft(shin+'__Jinx',((83-(h-143)*.16)*s,h,0),((81-(h-143)*.16)*s,h+10,0),40,40,'Cloth',8,0)
    # Claws over the toe, to match the mitts.
    for u,z in [(-30,122),(2,136),(34,120)]:
        a,b=toed(s,u,58,z-8),toed(s,u*1.12,36,z+34)
        shaft(foot+'__Jinx',a,b,17,2,('Core',1.05,0),5,2.6)

# Fitted outfits replace the classic coat, sleeves and shorts together.
# Use the same bind pivots and put front and back details on their parent
# panel so that the stitching moves with the fabric.
def clothbody(j,paint,width=103,depth=78,waist=95):
    def shade(r,k):
        return (paint,[.71,1,1.08,.83][r]*(.7 if k%4 else 1),
                lambda v:max(0,.93-(v.y-320)*.014) if k%4 else 0)
    soft(j,[rect(0,305,0,waist-8,depth-6),rect(0,324,0,waist,depth),
            rect(0,412,0,width,depth),rect(0,455,0,width+4,depth-2,.34),
            rect(0,478,0,width-16,depth-17,.36)],shade,line=3.9)

def banded(j,rows,paints,depth):
    soft(j,[rect(0,y,0,w,depth,.26) for y,w in rows],lambda r,k:paints[r],line=2.9)

def shorts(j,s,rows,paint):
    soft(j,[tilted(x,y,0,w,d,s,.17,.3) for x,y,w,d in rows],paint,line=3.6)

def sleeve(j,s,rows,paint,line=3.5):
    soft(j,[tilted(x,y,0,w,d,s,.66) for x,y,w,d in rows],paint,line=line)

def disk(j,x,y,z,r,paint,n=10):
    shaft(j,(x,y,z),(x,y,z+3),r,r,paint,n,line=0)

# Varsity bomber. Snap placket, welt pockets and chenille lightning patches.
j='coat__Varsity'
clothbody(j,'Cloth',107,83,111)
banded(j,[(456,74),(473,86),(482,84),(492,81),(501,78)],
       ['Rubber','Core','Rubber','Core'],74)
banded(j,[(294,96),(302,101),(311,102),(320,103),(330,108)],
       ['Rubber','Core','Rubber','Core'],87)
plaque(j,[(-13,296),(-13,463),(13,463),(13,296)],89,'Cloth',5,2)
for y in (311,354,400,445):
    disk(j,1,y,95,10,'Ink')
    disk(j,1,y,99,7,'Sole')
for s in (-1,1):
    plaque(j,mirror([(43,373),(54,381),(85,346),(73,337)],s),84,'Sole',4,2)
bolt=[(-25,41),(20,41),(0,10),(25,12),(-16,-42),(-5,-7),(-32,-7)]
for x,y,d,w in [(54,417,1,.71),(0,397,-1,1.22)]:
    pts=[(x+a*w*d,y+b*w) for a,b in bolt]
    plaque(j,pts,85*d,'Core',4*d,2.1)

# Painter's short overalls. Crossed back straps, pocket and double clips.
j='coat__Overalls'
clothbody(j,'Rubber',99,72,96)
block(j,[(0,289,0,103,76),(0,340,0,106,80)],
      ('Core',1.08,lambda v:.68-(v.y-295)*.018),line=3)
plaque(j,[(-91,330),(-78,410),(78,410),(91,330)],74,'Core',7,2)
for s in (-1,1):
    strap=[(32,393),(46,478),(82,472),(68,393)]
    plaque(j,mirror(strap,s),77,'Core',7,2)
    block(j,[(s*64,455,0,18,80),(s*63,479,0,17,76)],'Core',line=2)
    plaque(j,mirror([(-76,337),(-34,337),(80,470),(46,478)],s),-80-4*s,'Core',-5,2)
    block(j,[(s*54,391,88,24,7),(s*54,424,88,24,7)],'Rubber',line=2.2)
    plaque(j,mirror([(41,402),(42,416),(67,416),(66,402)],s),96,'Core')
plaque(j,[(-49,382),(49,382),(49,345),(34,334),(-34,334),(-49,345)],82,'Cloth',5,2.2)

# Parka. Three padded baffles with recessed seams and a jagged fleece ruff.
j='coat__Parka'
def puff(r,k):
    return ('Cloth',[.48,.85,1.14,.74][r],lambda v:.72 if k%4 else .08)
for y,h,w in [(282,48,122),(326,74,132),(397,70,122)]:
    soft(j,[rect(0,y,0,w-20,76,.34),rect(0,y+.18*h,0,w-5,92,.34),rect(0,y+.43*h,0,w,97,.34),
            rect(0,y+.81*h,0,w-4,95,.34),rect(0,y+h,0,w-20,75,.34)],puff,line=3.1)
plaque(j,[(-11,288),(-11,462),(11,462),(11,288)],98,'Rubber',4,2)
for y in range(301,432,13):
    plaque(j,[(-7,y),(7,y),(7,y+4),(-7,y+4)],103,'Glass')
plaque(j,[(-10,451),(10,451),(21,395),(-21,395)],106,'Core',7,2.6)
plaque(j,[(-8,411),(8,411),(7,402),(-7,402)],114,'Ink')
for s in (-1,1):
    ruff=[]
    for i,(x,y,z) in enumerate([(11,448,92),(45,453,99),(69,450,95),(95,465,83),
                                (120,464,60),(129,477,23),(134,476,-20),(116,472,-54),
                                (92,465,-74),(65,471,-85),(36,463,-94),(0,466,-97)]):
        a=i*pi/11
        size=16 if i==0 else 28+5*(i%2)
        y-=6
        ruff.append([(s*(x+u*sin(a)),y+v*size,z+u*cos(a)) for u,v in
                     [(-21,-.61),(10,-1),(26,-.19),(18,.64),(-4,1),(-22,.52)]])
    loft(j,ruff,lambda r,k:('Sole',[.48,.73,1.18,1.14,.79,.55][k],.46 if k==1 else 0),
         cap='Sole',line=3.2)

# Dojo gi. Layered lapels, black belt and a sunburst on the back.
j='coat__Dojo'
clothbody(j,'Sole',111,79,96)
plaque(j,[(-63,474),(63,474),(0,371)],81,'Rubber',4)
for s,z in [(-1,86),(1,96)]:
    plaque(j,mirror([(-32,343),(36,343),(103,469),(53,485)],s),z,'Rubber',7,2)
    plaque(j,mirror([(-32,343),(-14,343),(69,480),(53,485)],s),z+8,'Cloth')
for i in range(12):
    def ray(a,r):return (r*sin(a*pi/6),396+r*cos(a*pi/6))
    plaque(j,[ray(i-.16,24),ray(i-.28,73),ray(i+.28,73),ray(i+.16,24)],-81,'Cloth',-2)
shaft(j,(0,396,-81),(0,396,-86),32,32,'Cloth',14,0)
banded(j,[(310,103),(327,107),(349,104)],['Rubber',('Rubber',1.8,0)],94)
for s in (-1,1):
    plaque(j,mirror([(7,326),(30,339),(71,264),(30,250)],s),lambda x,y:107+(330-y)*.24,
           ('Rubber',1.6,0),8,3.2)
block(j,[(0,308,110,20,17),(0,325,112,27,19),(0,348,107,22,18)],('Rubber',1.8,0),line=3.1)

# Racing leathers. The same chevron spans both sides of the suit.
j='coat__Racer'
clothbody(j,'Rubber',103,75,94)
banded(j,[(458,61),(487,70),(502,69)],['Ink','Rubber'],62)
for s in (-1,1):
    for d in (-1,1):
        plaque(j,mirror([(0,349),(83,416),(83,456),(70,456),(0,398)],s),77*d,'Core',4*d)
        plaque(j,mirror([(0,451),(65,439),(92,451),(77,476),(0,481)],s),82*d,'Cloth',5*d,1.4)
banded(j,[(304,97),(338,98)],['Cloth'],82)
plaque(j,[(-32,301),(-32,341),(32,341),(32,301)],85,'Core',8,2.6)
plaque(j,[(-19,311),(-19,331),(19,331),(19,311)],94,'Rubber')

# Knight. Ridged breastplate, inset jewel and layered waist armour.
j='chest__Knight'
for y,h,w,d in [(291,63,119,89),(338,72,103,83),(373,112,124,98)]:
    def plate(t,r):
        return [(x*w*r,y+t*h-drop,z*d*r) for x,z,drop in
                [(0,1.12,24),(.72,.88,0),(1,.42,4),(1,-.5,4),(.71,-.88,0),
                 (0,-1.08,23),(-.71,-.88,0),(-1,-.5,4),(-1,.42,4),(-.72,.88,0)]]
    loft(j,[plate(0,.91),plate(.08,1),plate(.16,1),plate(1,.94)],
         lambda r,k:'Rubber' if r==0 else 'Steel' if r==1 or k in (2,7) else ('Sole',1.16 if k in (4,9) else .84,.15),
         line=3.2)
def gem(r,z):
    return [(0,422+r,z),(r,422,z),(0,422-r,z),(-r,422,z)]
loft(j,[gem(59,103),gem(59,117),gem(45,122)],'Core',cap='Ink',line=3.3)
loft(j,[gem(40,123),gem(4,145)],lambda r,k:('Cloth',[1,.56,.83,1.57][k],0),
     cap='Neon',line=1.6)

for s,tag in [(-1,'R'),(1,'L')]:
    arm='sleeve'+tag+'__'
    leg='thigh'+tag+'__'
    regular=[(72,198,51,53),(70,206,54,55),(49,319,44,55),(46,342,42,53)]
    dark=lambda r,k:'Ink' if not r else ('Rubber',1.36 if k==0 else .9,.22)
    # Varsity stripes continue from the cuffs to the outside of the shorts.
    j=arm+'Varsity'
    sleeve(j,s,[(78,433,37,48),(106,426,61,66),(136,397,60,63),(146,382,45,48),
                (149,376,48,51),(154,370,47,50),(159,363,46,49),(164,357,45,48)],
           lambda r,k:[('Sole',.93,.07),('Sole',1.09,lambda v:.7-(v.y-368)*.012),
                       ('Sole',.77,.3),'Rubber','Core','Ink','Core'][r])
    j=leg+'Varsity'
    shorts(j,s,regular,dark)
    for x in (82,101):
        stripe=mirror([(x,210),(x+11,213),(x-13,301),(x-24,301)],s)
        for d in (-1,1):plaque(j,stripe,56*d,'Sole',1.5*d)
    # Painter. Rolled tee sleeves and generous turned-up short legs.
    j=arm+'Overalls'
    sleeve(j,s,[(75,440,41,40),(107,420,57,53),(132,397,50,52),(134,394,58,59),
                (150,375,58,59),(153,371,43,48)],
           lambda r,k:['Rubber',('Rubber',1.7,.16),'Ink',('Sole',1,.25),'Rubber'][r])
    j=leg+'Overalls'
    shorts(j,s,[(75,184,61,65),(73,212,63,67),(70,216,57,59),(50,302,52,64),(46,336,48,62)],
           lambda r,k:'Ink' if r==1 else ('Core',1.15 if k==0 else .86,.25 if k==1 else 0))
    plaque(j,mirror([(24,275),(94,275),(91,241),(66,231),(29,238)],s),-65,'Core',-3,1.8)
    plaque(j,mirror([(82,284),(97,289),(118,247),(98,244)],s),65,'Core',3,1.8)
    if s==1:
        for x,y,r in [(70,232,24),(44,256,9),(96,226,11),(86,194,8),(49,200,5),(55,267,4)]:
            disk(j,x,y,71,r,'Rubber')
        plaque(j,[(44,258),(71,246),(83,236),(92,193),(81,193),(68,219)],72,'Rubber')
    # Parka. Keep each quilt seam perpendicular to the upper arm.
    j=arm+'Parka'
    sleeve(j,s,[(72,439,48,57),(98,431,70,75),(119,412,68,72),(126,406,60,66),
                (131,400,72,75),(150,384,70,74),(157,376,58,60)],
           lambda r,k:('Cloth',[.78,1.09,.53,.76,1.14,.57][r],.34 if k in (1,2,6,7) else 0))
    cuff=[tilted(*row,s,.66) for row in [(145,385,0,62,67),(154,375,0,73,75),(167,358,0,58,62)]]
    cuff[1]=[(x,y+(-7 if i%2 else 7),z) for i,(x,y,z) in enumerate(cuff[1])]
    loft(j,cuff,lambda r,k:('Sole',1.13 if r==0 else .74,.31 if r else 0),line=3)
    shorts(leg+'Parka',s,regular,dark)
    # Dojo. Bell sleeves and a split front skirt that follows each thigh.
    j=arm+'Dojo'
    sleeve(j,s,[(76,445,40,46),(101,425,51,54),(141,382,70,74),(155,365,71,75)],
           lambda r,k:'Rubber' if r==2 else ('Sole',1.1 if k==0 else .86,.16))
    j=leg+'Dojo'
    shorts(j,s,[(72,195,55,59),(69,210,57,60),(46,319,48,58),(45,335,45,55)],
           lambda r,k:('Sole',.79 if r==0 or k else 1,.16))
    shorts(j,s,[(66,245,61,84),(65,253,61,85),(47,321,50,73)],
           lambda r,k:'Rubber' if not r else ('Sole',1.09 if not k else .83,.09))
    # Racer. Twin rows of checks wrap all the way around each sleeve.
    j=arm+'Racer'
    sleeve(j,s,[(72,443,38,44),(93,434,55,57),(109,420,53,56),
                (133,394,53,56),(137,389,57,58),(157,363,47,50)],
           lambda r,k:'Cloth' if r<2 else 'Rubber')
    def checked(x,y):
        row=tilted(x,y,0,57,60,s,.66)
        return [V(a).lerp(V(b),i/count)
                for k,(a,b) in enumerate(zip(row,row[1:]+row[:1]))
                for count in [1 if k%2 else 4] for i in range(count)]
    loft(j,[checked(108,421),checked(120,408),checked(132,395)],
         lambda r,k:'Sole' if (r+k)%2 else 'Ink',cap='Ink',base='Ink',line=0)
    j=leg+'Racer'
    shorts(j,s,[(77,190,36,40),(71,210,50,49),(58,261,56,56),(45,319,47,58)],
           lambda r,k:'Cloth' if k==2 else ('Rubber',1.72 if not k else .95,.18))
    for d in (-1,1):
        plaque(j,mirror([(90,192),(108,206),(100,259),(84,302),(67,302),(78,253),(80,212)],s),
               lambda x,y:d*min(59,42+(y-190)*.5),'Cloth',3*d)
    # Knight. Three flared lames and a bevel on each hip guard. Rigid
    # plates rotate on the arm and thigh rather than the moving cuffs.
    j='arm'+tag+'__Knight'
    for x,y,w in [(154,379,58),(133,412,65),(110,442,70)]:
        sleeve(j,s,[(x-19,y+22,w*.56,w*.76),(x+7,y-8,w,w*1.14),(x+11,y-14,w,w*1.14)],
               lambda r,k:'Rubber' if r else ('Sole',1.17 if k in (0,7) else .81,.16),line=3.2)
    j=leg+'Knight'
    shorts(j,s,regular,dark)
    guard=mirror([(43,289),(101,313),(145,227),(68,214)],s)
    for d in (-1,1):
        platez=lambda x,y:d*(74+(310-y)*.17)
        plaque(j,guard,platez,'Core',9*d,3.3)
        plaque(j,mirror([(59,288),(99,305),(133,241),(79,232)],s),lambda x,y:platez(x,y)+10*d,'Sole',4*d,1.3)

# Turn the original brushblade drawing into the glove's sagittal plane.
# The grip passes through the curled fingers, ahead of the cuff.
def blade(pts,z,paint,depth=30,outline=2.8):
    plaque('handR__warrior',pts,z,paint,depth,outline)
shaft('handR__warrior',(-164,185,65),(-287,408,65),17,17,'Rubber')
shaft('handR__warrior',(-162,184,65),(-170,201,65),28,25,'Core')
blade([(-280,341),(-408,486),(-390,486),(-501,655),(-510,821),(-204,407)],51,'Rubber',24,4)
for z,sgn in ((76,1),(50,-1)):
    blade([(-319,394),(-414,540),(-509,808),(-205,406),(-270,368)],z,'Steel',3*sgn,0)
    blade([(-271,352),(-393,479),(-372,472),(-480,645),(-504,782),(-398,592),(-416,597),(-245,373)],z+3*sgn,'Core',3*sgn,0)
    blade([(-419,669),(-502,796),(-213,401),(-227,384)],z+5*sgn,'Flash',3*sgn,0)
blade([(-378,332),(-320,325),(-203,386),(-172,428),(-184,443),(-347,377)],15,'Cloth',95)
blade([(-286,326),(-228,349),(-239,404),(-295,383)],111,'Core',8)
blade([(-265,343),(-238,368),(-264,389),(-279,375)],120,'Rubber',4,0)

# Pitch the nib forward, then turn the painted face slightly about the hilt.
pitch=Quaternion((1,0,0),1.18)
grip=Quaternion(pitch @ V((0,223,-123)),-.38) @ pitch
def blade_point(x,y,z):
    return V((0,0,100))+grip @ V((63-z,y-287,x+220))

def remap(joint,transform):
    for vertices,*_ in parts[joint]:
        vertices[:]=[transform(*v) for v in vertices]

remap('handR__warrior',blade_point)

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
    shaft('chest__ranger',(s*44,338,-94),(s*44,500,-98),34,35,'Rubber')
    shaft('chest__ranger',(s*44,464,-97),(s*44,485,-97),39,39,'Core')
    shaft('chest__ranger',(s*44,356,-96),(s*44,460,-96),36,36,'Cloth')

def rail_point(x,y,z):
    return V(((x+209)*.8,y-222,144+z*.85))

remap(j,rail_point)
shaft(j,(0,-77,94),(0,82,94),19,20,'Rubber')
shaft(j,(0,-83,94),(0,-68,94),26,25,'Core')

# Rivals use the same limb rig with a different head, silhouettes and teeth.
def maskz(x,y):return 108+(y-620)*.09
mask=[(-139,658),(-112,711),(97,711),(139,671),(117,561),(55,512),(-53,512),(-120,563)]
loft('head__enemy',[contour(scale(mask,.81),-107),contour(mask,-68),contour(mask,maskz),
        contour(scale(mask,.85),lambda x,y:maskz(x,y)+10)],('Core',1.,lambda v:max(0,1.-(v.y-510)*.011)),cap='Rubber',line=5.6)
for s in (-1,1):
    plaque('head__enemy',[(x*s,y) for x,y in [(104,675),(63,604),(9,593),(16,631)]],
        lambda x,y:maskz(x,y)+14,'Neon',line=3)
    shaft('hand%s__enemy'%('R' if s<0 else 'L'),(s*12,0,122),(s*9,0,204),29,1,'Core',5)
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

# Wick, Binder and Shellac drop the mask for their own heads, back pieces
# and fists. Facet 1 of an oval faces forward.
def oval(y,rx,rz,cz=0,n=8):
    return [(rx*cos((k+.5)*2*pi/n),y,cz+rz*sin((k+.5)*2*pi/n)) for k in range(n)]
def tube(j,path,paint,n=6,line=2.4):
    # Sections stay square to a cord that bends in the YZ plane.
    pts=[V(p[:3]) for p in path]
    secs=[]
    for i,p in enumerate(pts):
        d=(pts[min(i+1,len(pts)-1)]-pts[max(i-1,0)]).normalized()
        x=(V((1,0,0))-d*d.x).normalized()
        y=d.cross(x)
        secs.append([p+(x*cos(t*2*pi/n)+y*sin(t*2*pi/n))*path[i][3] for t in range(n)])
    loft(j,secs,paint,line=line)
def star(j,c,normal,outer,inner,n,paint,d=6):
    c,nrm=V(c),V(normal).normalized()
    x=(V((1,0,0))-nrm*nrm.x).normalized()
    y=nrm.cross(x)
    pts=[(x*cos(k*pi/n)+y*sin(k*pi/n))*(outer if k%2==0 else inner) for k in range(2*n)]
    loft(j,[[c+p-nrm*d/2 for p in pts],[c+p+nrm*d/2 for p in pts]],paint,line=0)

# Wick. Four lit panes between dark posts under a crimson cap, a face cut
# into the front pane and a lit fuse rising from the finial. Nothing
# overhangs the glass, so the high camera still sees it burn.
j='head__wick'
def lantern(r,i):
    if r==0: return 'Rubber'
    if r==2: return ('Neon',[1.,0,.86,0,.72,0,.86,0][i],0) if i%2==0 else 'Rubber'
    tone=[1.14,.92,.82,.66,.56,.66,.82,.92][i]
    return ('Core',tone*(.78 if r==1 else 1),lambda v:max(0.,.5-(v.y-690)/60) if i in (3,4,5) else 0)
block(j,[(0,516,0,74,70),(0,536,0,104,98),(0,548,0,112,106),(0,676,0,112,106),(0,690,0,80,76),(0,740,0,22,21)],
      lantern,cap='Rubber',line=4.2)
for s in (-1,1):
    plaque(j,mirror([(12,630),(60,654),(64,634),(20,614)],s),107,'Ink',3)
plaque(j,[(-48,598),(-32,587),(-16,598),(0,587),(16,598),(32,587),(48,598),(36,574),(0,567),(-36,574)],107,'Ink',3)
tube(j,[(0,734,0,15),(6,774,-4,14),(4,812,-22,13),(-10,840,-48,12),(-28,854,-72,11)],
     lambda r,i:'Rubber' if r==3 else ('Sole',[1.1,.86,.7,.82,1.,1.16][i],.3 if r==2 else 0))
star(j,(-28,854,-72),(0,.8,.6),74,22,5,'Neon')
star(j,(-28,854,-72),(0,.8,.6),36,12,4,'Flash',d=12)

# Binder. A pointed hood that droops back over a dark face, a cowl on the
# shoulders, a spool of lit thread across the back and a needle in one fist.
def hood(r,i):
    if r<2 and i==1: return 'Visor'
    return ('Cloth',[1.04,1.14,1.,.84,.68,.6,.68,.84][i],.34 if i in (4,5,6) else 0)
loft('head__binder',[oval(500,122,118,6),oval(596,142,134,4),oval(684,124,118,6),
                     oval(748,80,76,-44),oval(788,30,30,-104),oval(794,3,3,-146)],hood,line=4.4)
for s in (-1,1):
    plaque('head__binder',mirror([(12,578),(44,592),(46,582),(16,568)],s),lambda x,y:117+(y-500)*.133,'Neon',2)
loft('chest__binder',[oval(424,152,108,-4),oval(470,128,98,-6),oval(516,84,76,-4)],
     lambda r,i:('Cloth',[1.,1.1,1.,.86,.7,.62,.7,.86][i]*(.82 if r else 1),0),line=3.6)
# Slung corner to corner so the upper flange shows beside the hood.
j='chest__binder'
low,high=V((-100,392,-190)),V((126,686,-176))
axis=(high-low).normalized()
for a,b in [(low-axis*22,low+axis*10),(high-axis*10,high+axis*22)]:
    shaft(j,a,b,74,74,lambda r,i:('Core',[1.2,1.,.8,.62,.55,.62,.8,1.][i],0),8,3)
shaft(j,low+axis*10,high-axis*10,54,54,lambda r,i:('Neon',1. if i%2 else .72,0),8,2)
shaft('handR__binder',(-8,0,70),(-8,0,318),12,2,'Steel',4,line=2)

# Shellac. A bucket helm with a lit slit and a keel, a lacquered dome across
# the back and shoulders, and plated fists.
j='head__shellac'
block(j,[(0,500,4,114,108),(0,530,4,150,142),(0,700,4,154,146),(0,744,4,124,118)],
      lambda r,i:'Rubber' if r==0 else ('Core',[1.12,.95,.82,.68,.55,.68,.82,.95][i]*(1.18 if r==2 else 1),0),
      cap=('Core',1.32,0),line=4.6)
def visor(x,y): return 147+(y-530)*.0235
plaque(j,[(-104,598),(104,598),(104,646),(-104,646)],visor,'Visor',5)
plaque(j,[(-90,614),(90,614),(82,630),(-82,630)],lambda x,y:visor(x,y)+5,'Neon',2)
loft(j,[[(-20,744,z),(0,744+h,z),(20,744,z)] for z,h in [(124,6),(40,44),(-116,12)]],
     lambda r,i:('Steel',[1.24,.8,1.][i],0),line=3)
# Painted shine on the lacquer, where the high camera looks.
for pts in [[(-108,36),(-92,26),(-46,98),(-62,108)],[(-108,-4),(-98,-12),(-88,6),(-98,14)]]:
    loft(j,[[(x,y,z) for x,z in pts] for y in (744,747)],'Flash',line=0)
plaque(j,[(-104,688),(-90,694),(-58,656),(-72,650)],visor,'Flash',2)
# The yoke runs from behind the neck over both shoulders and down the back.
half=[(150,26),(214,8),(226,-92),(150,-196)]
yoke=[(0,-66)]+half+[(0,-230)]+mirror(half[::-1],-1)
loft('chest__shellac',[[(x*k,y,z*k+dz) for x,z in yoke] for y,k,dz in
                       [(300,.5,-70),(400,.9,-20),(500,1,0),(590,.84,-26),(640,.42,-96)]],
     lambda r,i:('Steel',[1.2,1.,.8,.62,.55,.55,.62,.8,1.,1.2][i],0) if r==0 else
        ('Core',[1.12,1.2,.92,.74,.6,.6,.74,.92,1.2,1.12][i]*[1,.86,1.1,1.25][r],.28 if r==1 and i in (3,4,5,6) else 0),
     cap=('Core',1.3,0),base='Rubber',line=4.4)
for s,tag in [(-1,'R'),(1,'L')]:
    loft('hand'+tag+'__shellac',[[(s*u,v,z) for u,_,v in rect(0,0,0,w,h,.36)] for z,w,h in [(52,64,70),(150,48,54)]],
         lambda r,i:('Core',[1.1,.92,.76,.6,.52,.6,.76,.92][i]*(1.15 if r else 1),0),cap=('Core',.9,.3),line=3.6)

# A flat band swept around a loop, tilted about X then Z.
def hoop(j,c,R,w,h,tilt,paint,n=14,line=3.):
    q=Quaternion((0,0,1),tilt[1])@Quaternion((1,0,0),tilt[0])
    secs=[]
    for k in range(n+1):
        out=V((cos(k*2*pi/n),0,sin(k*2*pi/n)))
        secs.append([V(c)+q@(out*(R+dr)+V((0,dy,0))) for dr,dy in [(-w,-h),(w,-h),(w,h),(-w,h)]])
    loft(j,secs,paint,line=line)
def facets(paint,tones,dots=0):
    return lambda r,i:(paint,tones[i%len(tones)],dots)
turn8=[1.16,1.,.86,.72,.62,.72,.86,1.]

# Overprint. Two misregistered rings circle the helm, the way its volleys
# lay a second ring across the gaps of the first.
hoop('chest__overprint',(0,612,-10),232,15,10,(.3,.05),lambda r,i:('Cloth',[.7,1.05,1.3,.8][i],0),10)
hoop('chest__overprint',(18,642,-26),220,10,7,(.2,-.16),'Neon',10,0)

# Dynamo. A Tesla coil for a head, ribbed insulators on the shoulders, a
# capacitor pack on the back and plug prongs out of each fist.
hex6=[1.2,1.,.78,.62,.78,1.]
j='head__dynamo'
block(j,[(0,514,4,88,78),(0,610,4,92,80),(0,622,4,72,64)],
      lambda r,i:'Steel' if r else ('Core',turn8[i],.2 if i in (3,4,5) else 0),cap='Rubber',line=4.4)
def dial(x,y): return 85-(y-514)*.012
plaque(j,[(-64,542),(64,542),(70,596),(-70,596)],dial,'Visor',4,2)
for s in (-1,1):
    plaque(j,mirror([(12,562),(54,576),(52,588),(12,576)],s),lambda x,y:dial(x,y)+5,'Neon')
shaft(j,(0,618,0),(0,756,0),33,29,facets('Rubber',hex6),6,2.4)
for k in range(3):
    y=634+k*36
    shaft(j,(0,y,0),(0,y+20,0),64-6*k,62-6*k,facets('Cloth',[1.25,1.02,.8,.66,.8,1.02]),6,1.8)
loft(j,[ring((0,y,0),r) for y,r in [(748,38),(770,82),(792,36)]],
     lambda r,i:('Steel',turn8[i]*(1.3 if r else .85),0),cap=('Steel',1.3,0),line=3.4)
loft(j,[ring((0,y,0),r,6) for y,r in [(790,12),(808,26),(834,4)]],'Neon',line=0)
j='chest__dynamo'
block(j,[(0,296,0,96,76),(0,404,0,112,84,.26),(0,470,0,118,86,.26),(0,494,0,90,70)],
      lambda r,i:'Steel' if r==2 else ('Core',turn8[i]*(1.1 if r==1 else .95),.25 if r==0 and i in (3,4,5) else 0),
      cap='Rubber',line=4.4)
plaque(j,[(x*1.3,404+y*1.3) for x,y in bolt],lambda x,y:3+(76+(y-296)*.074 if y<404 else 84+(y-404)*.03),'Neon',4)
for s in (-1,1):
    shaft(j,(s*48,318,-116),(s*48,546,-116),34,34,facets('Steel',hex6),6,3)
    shaft(j,(s*48,546,-116),(s*48,566,-116),18,13,'Neon',6,0)
for s,tag in [(-1,'R'),(1,'L')]:
    loft('arm'+tag+'__dynamo',[ring((s*126,y,0),r,6) for y,r in [(434,32),(446,62),(460,28),(474,50),(488,16)]],
         lambda r,i:('Sole',hex6[i]*(.8 if r%2 else 1),.3 if r%2 else 0),cap='Neon',line=3)
    shaft('thigh'+tag+'__dynamo',(s*50,334,0),(s*70,206,0),42,35,facets('Core',hex6),6,3.2)
    for y in (-26,26):
        shaft('hand'+tag+'__dynamo',(0,y,116),(0,y,220),11,8,'Steel',4,2.2)

# Bake the glove frame into the hanging bind pose for every fitted part.
def forearm(s,x,y,z):
    return V((.8*x+s*.6*z,s*.6*x-.8*z,y))

tips={'handR__warrior':blade_point(-510,821,63),'handR__ranger':rail_point(-209,348,317)}
for joint in parts:
    if joint.startswith('hand'):
        s=-1 if joint.startswith('handR') else 1
        remap(joint,lambda x,y,z:V((162*s,357,8))+forearm(s,x,y,z))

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

# A pointed leaf with a raised midrib, arched between its root and tip.
def leaf(j,root,tip,width,paint='Cloth',line=3.,arch=.12):
    a,d=V(root),V(tip)-V(root)
    side=d.cross(V((0,1,0)))
    side=side.normalized() if side.length>1e-3 else V((1,0,0))
    up=side.cross(d).normalized()
    secs=[]
    for t,w in [(0,.3),(.42,1),(1,.03)]:
        c=a+d*t+up*d.length*arch*4*t*(1-t)
        rib=up*width*.28*w
        secs.append([c-side*width*w,c+rib,c+side*width*w,c-rib*.4])
    loft(j,secs,lambda r,i:(paint,[1.22,.9,.55,.62][i],.3 if i>1 else 0),line=line)

# Kiln. A squat brick furnace on cast-iron feet. The belly door and the
# chimney mouth are lit, so heat can brighten them.
j='chest__kiln'
def course(r,i):
    if r==0: return 'Rubber'
    if r in (1,6): return ('Cloth',turn8[i],0)
    return ('Core',turn8[i]*(1.1 if (r+i)%2 else .88),.24 if r%2 and i in (3,4,5) else 0)
block(j,[(0,112,0,150,128),(0,124,0,172,148),(0,152,0,174,150),(0,232,0,186,160),
         (0,322,0,190,163),(0,410,0,180,155),(0,436,0,170,147),(0,472,0,156,134)],course,cap='Cloth',line=4.6)
def belly(x,y): return 150+min(1,(y-152)/80)*10+max(0,y-232)*.03
door=[(-60,170),(60,170),(60,282),(50,307),(28,325),(0,332),(-28,325),(-50,307),(-60,282)]
plaque(j,[(x*1.24,250+(y-250)*1.16) for x,y in door],belly,('Cloth',.8,0),6,2.6)
plaque(j,door,lambda x,y:belly(x,y)+5,('Neon',lambda v:1.2-(v.y-170)/420,0),3)
for x in (-30,0,30):
    plaque(j,[(x-6,172),(x+6,172),(x+6,326-abs(x)*.25),(x-6,326-abs(x)*.25)],lambda x,y:belly(x,y)+9,'Rubber')
plaque(j,[(-62,226),(62,226),(62,236),(-62,236)],lambda x,y:belly(x,y)+10,'Rubber')
# A flat brick crown with lit slits and one tall stack at the back corner,
# whose mouth glows toward the high camera.
j='head__kiln'
block(j,[(0,458,0,152,130),(0,476,0,146,126),(0,536,0,132,114)],
      lambda r,i:('Cloth',turn8[i],0) if r==0 else ('Core',turn8[i]*(1.1 if i%2 else .9),.2 if i in (3,4,5) else 0),
      cap=('Core',1.18,.16),line=4.4)
def lid(x,y): return 128-(y-476)*.2
for s in (-1,1):
    plaque(j,mirror([(18,494),(76,508),(74,522),(20,510)],s),lid,'Visor',4)
    plaque(j,mirror([(26,499),(68,509),(66,516),(28,508)],s),lambda x,y:lid(x,y)+4,'Neon')
block(j,[(-74,530,-52,38,38,.18),(-80,772,-62,34,34,.18),(-80,780,-62,47,47,.18),(-80,814,-62,47,47,.18)],
      lambda r,i:('Core',turn8[i]*(1.1 if i%2 else .88),.2 if i in (3,4,5) else 0) if r==0 else ('Cloth',turn8[i],0),
      cap=('Neon',1.15,0),line=4.2)
iron6=[1.15,.92,.72,.6,.72,.92]
for s,tag in [(-1,'R'),(1,'L')]:
    shaft('arm'+tag+'__kiln',(s*168,404,0),(s*230,272,22),46,40,facets('Cloth',iron6),6,3.6)
    block('hand'+tag+'__kiln',[(s*238,270,30,44,42),(s*244,214,34,62,56),(s*240,150,38,50,46)],
          lambda r,i:('Cloth',turn8[i]*(.9 if r else 1.1),.2 if r and i in (3,4,5) else 0),cap='Rubber',line=4)
    shaft('shin'+tag+'__kiln',(s*92,134,4),(s*100,58,4),40,34,facets('Cloth',iron6),6,3)
    block('foot'+tag+'__kiln',[(s*100,2,24,60,80),(s*100,58,6,42,48)],('Cloth',1.05,0),cap='Rubber',line=3.6)

# Thicket. A bark stump under a leafy crown with one blossom, walking on
# roots and reaching with twigs.
def bark(y,r,n=8,seed=0.):
    return [(r*(1+.07*sin(k*2.3+seed))*cos(k*2*pi/n),y,r*(1+.07*sin(k*2.3+seed))*sin(k*2*pi/n)) for k in range(n)]
grain=[1.15,.68,1.,.6,1.1,.72,.95,.58]
j='chest__thicket'
loft(j,[bark(y,r) for y,r in [(112,150),(146,158),(232,132),(362,128),(446,142),(472,128)]],
     lambda r,i:('Core',grain[i]*(.85 if r==0 else 1),.32 if grain[i]<.8 else 0),cap=('Cloth',.6,0),line=4.6)
def trunk(x,y): return (max(0,128**2-x*x))**.5+2
for s in (-1,1):
    plaque(j,mirror([(22,368),(44,394),(76,392),(84,364),(62,348),(34,350)],s),trunk,'Visor',5)
    plaque(j,mirror([(46,366),(58,376),(68,366),(58,358)],s),lambda x,y:trunk(x,y)+6,'Neon')
plaque(j,[(-50,300),(-22,312),(0,300),(24,314),(54,298),(30,292),(0,288),(-26,292)],trunk,'Visor',4)
# Six broad leaves at alternating heights give the crown a ragged star
# outline from above, around one big blossom.
j='head__thicket'
loft(j,[bark(y,r,7,1.) for y,r in [(462,112),(524,162),(596,128),(632,24)]],
     lambda r,i:('Cloth',[1.18,.9,1.05,.76,1.12,.84,.98][i]*(.8 if r==0 else 1),.3 if r<2 else 0),line=5)
for k in range(6):
    a=k*pi/3+.35
    rise=k%2*92
    leaf(j,(96*cos(a),552+rise*.4,96*sin(a)),(286*cos(a+.1),536+rise,286*sin(a+.1)),78,arch=.16)
bloom=V((26,648,54))
face=V((.14,1,.36)).normalized()
star(j,bloom-face*4,face,116,52,5,'Ink',d=4)
star(j,bloom,face,106,44,5,('Neon',1.08,0),d=8)
star(j,bloom+face*6,face,30,20,5,'Sole',d=6)
for s,tag in [(-1,'R'),(1,'L')]:
    shaft('arm'+tag+'__thicket',(s*140,414,0),(s*246,300,46),40,28,facets('Core',grain),6,3.4)
    hand='hand'+tag+'__thicket'
    for dx,dz in [(-34,10),(8,36),(40,-6)]:
        shaft(hand,(s*248,300,46),(s*(262+dx),196,46+dz),20,4,facets('Core',grain),3,2)
    shaft('shin'+tag+'__thicket',(s*82,146,6),(s*92,54,4),44,38,facets('Core',grain),6,3)
    foot='foot'+tag+'__thicket'
    for dx,dz in [(-56,40),(10,74),(64,26)]:
        shaft(foot,(s*92,58,6),(s*(92+dx),6,6+dz),30,6,facets('Core',grain),3,2.4)

# Pylon. Dynamo's post: an insulator stack on a plinth under a copper coil
# and a lit terminal, the bright thing worth breaking. Drawn at fighter size,
# then raised so it stands over the bodies around it.
def tall(p,u=1.35): return tuple(c*u for c in p)
j='chest__pylon'
block(j,[tall(s) for s in [(0,0,0,94,94),(0,18,0,100,100),(0,60,0,66,66)]],
      lambda r,i:'Rubber' if r==0 else ('Steel',turn8[i],0),cap='Rubber',line=4)
shaft(j,tall((0,58,0)),tall((0,432,0)),40,35,facets('Core',[1.1,.92,.76,.64,.76,.92]),6,3)
for k in range(3):
    y=132+k*96
    shaft(j,tall((0,y,0)),tall((0,y+20,0)),(68-6*k)*1.35,40,facets('Core',[1.25,1.05,.85,.7,.85,1.05],.1),6,2.6)
j='head__pylon'
shaft(j,tall((0,424,0)),tall((0,528,0)),54,49,facets('Rubber',[1.1,.92,.76,.64,.76,.92]),6,2.6)
for k in range(2):
    y=440+k*40
    shaft(j,tall((0,y,0)),tall((0,y+22,0)),73,70,facets('Cloth',[1.25,1.05,.88,.74,.66,.74,.88,1.05]),8,1.6)
loft(j,[ring(tall((0,y,0)),r*1.35,7) for y,r in [(520,26),(548,60),(598,58),(634,8)]],
     lambda r,i:('Neon',[1.15,1.,.9][r],0),line=4)

# Pod. A bulb on a short stem among three ground leaves. The bulb swells
# about its base and its tip lights as it ripens. Raised like the pylon.
def pod(p): return tall(p,1.7)
j='chest__pod'
shaft(j,(0,0,0),pod((0,112,0)),34,26,facets('Cloth',[1.1,.9,.7,.6,.7,.9]),6,2.6)
for k in range(3):
    a=k*2*pi/3+.5
    leaf(j,pod((20*cos(a),8,20*sin(a))),pod((168*cos(a),16,168*sin(a))),92,arch=.18)
j='head__pod'
loft(j,[ring(pod((0,y,0)),r*1.7,7) for y,r in [(98,22),(134,76),(190,94),(246,78),(284,34),(302,4)]],
     lambda r,i:('Neon',1.05 if i%2 else .85,0) if r>=3 else ('Core',[1.15,.92][i%2]*[.8,1.,1.08][r],.25 if r==0 else 0),
     line=3.6)
for k in range(3):
    a=k*2*pi/3+1.5
    leaf(j,pod((30*cos(a),112,30*sin(a))),pod((150*cos(a),150,150*sin(a))),40,line=2)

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

# One uninterrupted weave so the central bolt can bend across the spine.
def cape(u,t):
    x=2*u-1
    return (x*(77+153*t),452-t*(360-22*x*x),
            -150-103*t+14*t*cos(4*pi*u)+28*x*x*t)
panel('panel__BoltCape',10,10,cape)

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
                -154-(244+26*side)*t+w*side*.22+24*t**5*(1-abs(2*u-1)))
    panel('panel'+label+'__Scarf',4,10,streamer)
    # Each half tapers to a long outside corner. U runs spine to tip.
    def swallow(u,t):
        return (side*(2+u*75+t*(37+145*u)),452-t*(228+155*u),
                -150-99*t+19*u*t+15*t*sin(2*pi*u))
    panel('panel'+label+'__SplitCape',5,9,swallow)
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
    if joint in glyphs: obj['glyph']=glyphs[joint]
    if joint in tips: obj['tip']=list(forearm(-1,*tips[joint])/375)
    bpy.context.collection.objects.link(obj)
bpy.ops.export_scene.gltf(filepath=str(root/'public'/'fighter.glb'),export_format='GLB',
                          export_animations=False,export_extras=True)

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
        collection.hide_viewport = collection.hide_render = name not in ('Body','Classic','player','Pulse','Jacket','Grin')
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
