"""Generate four-view CIVITA reference drawings for the three planar profiles."""
from math import atan2, cos, degrees, hypot, pi, sin, sqrt, tan
from pathlib import Path


def add(a, b):
    return tuple(x + y for x, y in zip(a, b, strict=True))


def sub(a, b):
    return tuple(x - y for x, y in zip(a, b, strict=True))


def mul(a, k):
    return tuple(x * k for x in a)


def unit(a):
    return mul(a, 1 / hypot(*a))


def left(a):
    return (-a[1], a[0])


def cross(a, b):
    return a[0]*b[1] - a[1]*b[0]


D = 6
R = D / 2
PITCH = 35
STATIONS = (34, 34+PITCH, 34+2*PITCH)
HOST = (146, 104, 110)
S = .82
CORNERS = (8, 8, 8)


def tail_end(q, direction, radius, angle, tail):
    return add(q, mul(unit(direction), radius*tan(abs(angle)*pi/360) + tail))


def round_path(vertices, radii):
    """Sample the centerline and its continuous tangent at ordinary and hook bends."""
    samples = [(vertices[0], unit(sub(vertices[1], vertices[0])))]
    marks = []
    for i, radius in enumerate(radii, 1):
        a, b, c = vertices[i-1:i+2]
        t, w = unit(sub(b, a)), unit(sub(c, b))
        delta = atan2(cross(t,w), sum(x*y for x,y in zip(t,w)))
        sign = 1 if delta > 0 else -1
        trim = radius * tan(abs(delta)/2)
        start = sub(b,mul(t,trim))
        end = add(b,mul(w,trim))
        center = add(start,mul(left(t),sign*radius))
        if sum(x*y for x,y in zip(sub(start,samples[-1][0]),t)) < -1e-8:
            raise ValueError(f"Adjacent bends consume the straight segment at {b}")
        angle = atan2(start[1]-center[1],start[0]-center[0])
        for j in range(25):
            q = angle + delta*j/24
            samples.append((add(center,mul((cos(q),sin(q)),radius)),
                            mul((-sin(q),cos(q)),sign)))
        middle = samples[-13][0]
        marks.append((b,start,end,center,middle,degrees(delta)))
    final_direction = unit(sub(vertices[-1],vertices[-2]))
    if sum(x*y for x,y in zip(sub(vertices[-1],samples[-1][0]),final_direction)) < -1e-8:
        raise ValueError("The final hook tail is too short")
    samples.append((vertices[-1],final_direction))
    return samples,marks


def make_profile(name):
    if name == "closed_rectangular":
        yl,yh,zl,zh = 20,84,20,84
        setback = D/sqrt(2)
        q1,q2 = (yh-setback,zh),(yh,zh-setback)
        e1=tail_end(q1,(-1,-1),6,135,17)
        e2=tail_end(q2,(-1,-1),6,135,17)
        assert abs(abs(cross(sub(q1,q2),unit((-1,-1))))-D) < 1e-10
        assert abs(sum(x*y for x,y in zip(sub(q1,q2),unit((-1,-1))))) < 1e-10
        vertices=[e1,q1,(yl,zh),(yl,zl),(yh,zl),q2,e2]
        return ((52,52),vertices, [6,*CORNERS,6])
    if name == "open_u":
        yl,yh,zl = 20,84,22
        q1,q2=(yl,79),(yh,91)
        e1=tail_end(q1,(1,0),6,90,12)
        e2=tail_end(q2,(-1,0),6,90,12)
        return ((52,zl),[e1,q1,(yl,zl),(yh,zl),q2,e2],[6,8,8,6])
    q1,q2=(18,49),(87,49)
    e1=tail_end(q1,(0,1),6,90,14)
    e2=tail_end(q2,(-1,1),6,135,18)
    return ((52.5,49),[e1,q1,q2,e2],[6,6])


def coord(p):
    return f"({p[0]:.4f},{p[1]:.4f})"


def path(points, style, closed=False):
    return r"\path["+style+"] "+" -- ".join(map(coord,points))+(" -- cycle;" if closed else ";")


def named(name, point):
    return rf"\coordinate ({name}) at {coord(point)};"


def label(point, words, anchor="center", extra=""):
    return rf"\node[civita/label,anchor={anchor}{extra}] at {coord(point)} {{\CivitaParameter{{{words}}}}};"


def leader(start, elbow, text, anchor="west"):
    return [rf"\draw[civita/callout] {coord(elbow)} -- {coord(start)};",
            label(elbow,text,anchor,",fill=white")]


def projected_solid(samples, station, projection):
    a,b = [],[]
    centerlines=[]
    for (y,z), (ty,tz) in samples:
        point = projection(station,y,z)
        along = sub(projection(station,y+ty,z+tz),point)
        ex = sub(projection(station+1,y,z),point)
        transverse = left((ty,tz))
        ev = sub(projection(station,y+transverse[0],z+transverse[1]),point)
        j,k = cross(along,ex),cross(along,ev)
        norm = hypot(j,k)
        offset = mul(add(mul(ex,j),mul(ev,k)),R/norm)
        a.append(add(point,offset))
        b.append(sub(point,offset))
        centerlines.append(point)
    return a+b[::-1],centerlines


def end_disk(sample, station, projection):
    (y,z), tangent = sample
    ny,nz=left(tangent)
    return [projection(station+R*cos(a),y+R*ny*sin(a),z+R*nz*sin(a))
            for a in (2*pi*i/32 for i in range(32))]


def axes(projection, names):
    o=projection(0,0,0)
    lines=[named("origin",o)]
    for j,key in enumerate("xyz"):
        if key in names:
            vector=[0,0,0]
            vector[j]=15
            p=projection(*vector)
            alignment={"x":"north west","y":"south west","z":"west"}[key]
            lines.extend([named("axis-"+key,p),rf"\CivitaAxis{{origin}}{{axis-{key}}}{{{alignment}}}{{{key}}}"])
    return lines+[r"\CivitaOrigin{origin}{north east}"]


def panel(title,row,column,lines):
    return rf"\begin{{CivitaPanel}}{{{row}}}{{{column}}}{{{title}}}"+"\n  "+"\n  ".join(lines)+"\n"+r"\end{CivitaPanel}"


def dim(a,b,level,name,vertical=False,placement="left=1pt,rotate=90,anchor=south"):
    t=[named("dim-a",a), named("dim-b",b)]
    param=rf"{{\CivitaParameter{{{name}}}}}"
    if vertical:
        t.append(rf"\CivitaVerticalDimension{{dim-a}}{{dim-b}}{{{level}}}{{{placement}}}"+param)
    else:
        t.append(rf"\CivitaHorizontalDimension{{dim-a}}{{dim-b}}{{{level}}}"+param)
    return t


def panel_3d(name,samples,reference):
    def project(x,y,z):
        return (116-.48*x+.46*y, 62-.135*(x+y)+.58*z)
    edges=[]
    for axis in range(3):
        others=[j for j in range(3) if j!=axis]
        for j in (0,1):
            for k in (0,1):
                p=[0,0,0]
                p[others[0]]=HOST[others[0]]*j
                p[others[1]]=HOST[others[1]]*k
                q=p.copy()
                q[axis]=HOST[axis]
                edges.append((p,q,"civita/far host" if not any(p) else "civita/host"))
    lines=[path([project(*p),project(*q)],style,False) for p,q,style in edges]
    for station in STATIONS:
        solid,_=projected_solid(samples,station,project)
        lines.append(path(solid,"civita/bar",True))
        for endpoint,sign in [(samples[0],-1),(samples[-1],1)]:
            ty,tz=endpoint[1]
            # The positive x direction is toward the observer. The null
            # direction of this axonometric projection also has positive y,z.
            ny=.48/.46
            nz=.135*(1+ny)/.58
            if sign*(ny*ty+nz*tz)>0:
                lines.append(path(end_disk(endpoint,station,project),"civita/tip",True))
        lines.append(rf"\fill[CivitaBar] {coord(project(station,*reference))} circle[radius=.85pt];")
    return panel("(a) 3D View",1,1,lines+axes(project,"xyz")+
        [label((106,23),"profile = "+name),label((106,11),"piece_count = 3")])


def projected_station(samples,station,which,project):
    # At axial offset dx, the projected ordinate extends by the remaining
    # disk radius times the relevant transverse normal component.
    lo,hi=[],[]
    for i in range(25):
        dx=R*cos(pi*i/24)
        radial=sqrt(max(0,R**2-dx**2))
        bounds=[(point[which]-radial*abs(left(tangent)[which]),
                 point[which]+radial*abs(left(tangent)[which]))
                for point,tangent in samples]
        x=station+dx
        lo.append(project(x,min(p for p,q in bounds)))
        hi.append(project(x,max(q for p,q in bounds)))
    return lo+hi[::-1]


def panel_side(samples, reference, which):
    host=HOST[which+1]
    def points(x,ordinate):
        return (44+S*x,38+S*ordinate)
    def project(x,y,z):
        return points(x,(y,z)[which])
    lines=[path([points(0,0),points(HOST[0],0),points(HOST[0],host),points(0,host)],"civita/host",True)]
    lines.extend(path(projected_station(samples,x,which,points),"civita/bar",True) for x in STATIONS)
    p=points(STATIONS[0],reference[which])
    lines.append(rf"\fill[CivitaBar] {coord(p)} circle[radius=1.3pt];")
    lines+=dim(points(0,0),p,23,"start_y" if which==0 else "start_z",True,placement="left=2pt")
    if which==0:
        lines+=dim(points(0,0),p,29,"start_x")
        top=max(point[which]+R*abs(left(t)[which]) for point,t in samples)
        lines+=dim(points(STATIONS[0],top),points(STATIONS[1],top),145,"piece_spacing")
        lines.append(label((122,15),"spacing_direction = x",extra=",text=CivitaAxes"))
        title,position="(b) x-y View",(1,2)
    else:
        x=STATIONS[-1]
        bottom=min(point[1]-R*abs(left(t)[1]) for point,t in samples)
        a,b=points(x-R,bottom),points(x+R,bottom)
        lines += [named("bar-left",a),named("bar-right",b),named("diam-level",(0,29)),
            r"\draw[civita/dimension extension] (bar-left) -- (bar-left |- diam-level) (bar-right) -- (bar-right |- diam-level);",
            r"\draw[civita/extension] (bar-left |- diam-level) -- (bar-right |- diam-level);",
            r"\draw[civita/dimension,arrows=-CivitaArrow] ([xshift=-8pt]bar-left |- diam-level) -- (bar-left |- diam-level);",
            r"\draw[civita/dimension,arrows=-CivitaArrow] ([xshift=8pt]bar-right |- diam-level) -- (bar-right |- diam-level);",
            label((132,15),"bar_nominal_diameter")]
        title,position="(c) x-z View",(2,1)
    return panel(title,*position,lines+axes(project,"xy" if which==0 else "xz"))


def panel_end(name,samples,reference,vertices,marks):
    def points(y,z):
        return (58+S*y,38+S*z)
    def project(x,y,z):
        return points(y,z)
    lines=[path([points(0,0),points(HOST[1],0),points(HOST[1],HOST[2]),points(0,HOST[2])],"civita/host",True)]
    outline,centerline=projected_solid(samples,STATIONS[0],project)
    lines += [path(outline,"civita/bar",True),path(centerline,"civita/centerline",False)]
    for q,start,end,_,_,_ in marks:
        lines.append(path([points(*start),points(*q),points(*end)],"civita/construction"))
    lines.append(rf"\fill[CivitaBar] {coord(points(*reference))} circle[radius=1.35pt];")
    if name=="closed_rectangular":
        lines+=dim(points(20,20),points(84,20),27,"width")
        lines+=dim(points(84,20),points(84,84),155,"height",True,"right=1pt,rotate=90,anchor=north")
        c=points(84,84)
        lines += [rf"\fill[CivitaBar] {coord(c)} circle[radius=1.1pt];"]
        lines += leader(c,(143,134),"closure_corner")
        lines += leader(points(67,66),(159,109),"135 deg hooks")
        lines += leader(points(*marks[2][4]),(15,72),"corner_radius")
        lines += [label((107,13),"width_direction = y",extra=",text=CivitaAxes")]
        lines += [label((123,146),"Tail centerline separation = bar_nominal_diameter")]
    elif name=="open_u":
        lines+=dim(points(20,22),points(84,22),26,"base_width")
        lines+=dim(points(20,22),points(20,79),64,"leg_1_length",True)
        lines+=dim(points(84,22),points(84,91),152,"leg_2_length",True,"right=1pt,rotate=90,anchor=north")
        lines+=leader(points(*marks[2][4]),(168,43),"corner_radius")
        lines += [label((74,116),"end_1"),label((125,126),"end_2"),
                  label((105,13),"opening_direction = +z",extra=",text=CivitaAxes")]
    else:
        q1,q2 = vertices[1:3]
        lines+=dim(points(*q1),points(*q2),53,"span")
        lines+=leader(points(*marks[0][4]),(32,111),"end_1")
        lines+=leader(points(*marks[-1][4]),(151,115),"end_2")
        lines+=leader(points(*marks[-1][3]),(152,92),"hook_radius")
        a,b=points(*marks[-1][2]),points(*vertices[-1])
        q=mul(add(a,b),.5)
        lines+=leader(q,(135,137),"hook_tail_length")
        lines += [label((111,23),"span_direction = +y",extra=",text=CivitaAxes"),
                  label((111,11),"End hooks shown at 90 and 135 degrees")]
    return panel("(d) y-z View",2,2,lines+axes(project,"yz"))


def generate(name):
    reference,vertices,radii=make_profile(name)
    samples,marks=round_path(vertices,radii)
    for (y,z),t in samples:
        assert R<y<HOST[1]-R and R<z<HOST[2]-R
    preamble=r"""% Generated by build_stirrup_paths.py. All dimensions in the source are illustrative.
\documentclass[border=1pt]{standalone}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\usepackage{tikz}
\input{civita_geometry_style.tex}
\pdfmapfile{+lm.map}
\pdfinfoomitdate=1
\renewcommand{\CivitaPanelWidth}{227}
\renewcommand{\CivitaPanelHeight}{170}
\definecolor{CivitaBar}{HTML}{263D4C}
\tikzset{
  civita/host/.style={draw=CivitaConstruction,line width=.35pt,dash pattern=on 2pt off 2pt},
  civita/far host/.style={civita/host,draw=CivitaConstruction!55!white},
  civita/bar/.style={draw=CivitaBar,fill=CivitaBar!16!white,line width=.7pt},
  civita/tip/.style={civita/bar,fill=CivitaBar!28!white},
  civita/callout/.style={civita/extension,arrows=-CivitaArrow}
}
\begin{document}
\begin{tikzpicture}[civita/figure]
\CivitaCanvas
"""
    # Path outlines are closed before a separate centerline is drawn.
    text="\n".join([preamble,panel_3d(name,samples,reference),
                    panel_side(samples,reference,0),panel_side(samples,reference,1),
                    panel_end(name,samples,reference,vertices,marks),
                    r"\end{tikzpicture}",r"\end{document}"])+"\n"
    Path(__file__).with_name(f"stirrup_or_crosstie_set_{name}.tex").write_text(text)


if __name__=="__main__":
    for profile in ("closed_rectangular","open_u","crosstie"):
        generate(profile)
