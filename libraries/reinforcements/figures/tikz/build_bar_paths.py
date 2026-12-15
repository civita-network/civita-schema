"""Generate TikZ projections for the CIVITA bent-bar layer figures."""
from argparse import ArgumentParser
from math import cos, sin, pi, hypot
from pathlib import Path
from figure_inputs import HERE, example, macros

parser = ArgumentParser(description=__doc__)
parser.add_argument("--bend-location", choices=("both", "start", "straight"), default="both")
location = parser.parse_args().bend_location
if location == "straight":
    for variant in ["single_straight", "straight_layer"]:
        single = variant == "single_straight"
        data = example("longitudinal_bar_layer_" + variant, bar_direction="x", rebar_bent=False,
                       **({"bar_count": 1} if single else {"spacing_direction": "y"}))
        interval, = data["unbonded_segments"]
        params = dict(BarLength=data["bar_length"], BarDiameter=data["bar_nominal_diameter"],
                      StartX=data["start_x"], StartY=data["start_y"], StartZ=data["start_z"],
                      UnbondedStart=interval["start_distance"], UnbondedLength=interval["unbonded_length"])
        if not single:
            params.update(BarCount=data["bar_count"], BarSpacing=data["bar_spacing"])
        (HERE / (variant + "_parameters.tex")).write_text(macros(params), encoding="utf-8")
    raise SystemExit(0)

bend_at_end = location == "both"
variant = "bent_layer" if bend_at_end else "single_bend_layer"
data = example("longitudinal_bar_layer_" + variant, bar_direction="x", spacing_direction="y",
               bend_direction="+z", bend_location=location, rebar_bent=True)
length, thickness, depth = 150, 68, 74
count, spacing, diameter = data["bar_count"], data["bar_spacing"], data["bar_nominal_diameter"]
x0, y0, z0 = (data["start_"+axis] for axis in "xyz")
x1 = x0 + data["bar_length"]
bend_length, bend_radius = data["bend_length"], data["bend_radius"]
interval, = data["unbonded_segments"]
unbonded_start, unbonded_length = interval["start_distance"], interval["unbonded_length"]
r = diameter / 2
R = bend_radius
zt = z0 + bend_length
ys = [y0 + i * spacing for i in range(count)]
assert spacing > diameter and R > r and R <= bend_length and (1 + bend_at_end) * R <= x1-x0
assert x0 > r and x1 + r < length and ys[0] > r and ys[-1] + r < thickness
assert z0 > r and zt < depth
assert R <= unbonded_start and unbonded_start + unbonded_length <= x1-x0-bend_at_end*R

# (x,z, tangent-x,tangent-z) from left tip to right tip.
def arc(cx, cz, theta0):
    for i in range(25):
        theta = theta0 + pi/2 * i/24
        yield (cx+R*cos(theta), cz+R*sin(theta), -sin(theta), cos(theta))

spine = [(x0,zt,0,-1), *arc(x0+R,z0+R,pi)]
if bend_at_end:
    spine.extend([*arc(x1-R,z0+R,1.5*pi), (x1,zt,0,1)])
else:
    spine.append((x1,z0,1,0))
h, d, u = .63/2**.5, .13, .67

def iso(x,y,z):
    return 111 + h*(y-x), 68 - d*(x+y) + u*z

def yz_disk3(x,y,z):
    # The tips are flat disks in x-y planes.
    return [iso(x+r*cos(t), y+r*sin(t), z) for t in (2*pi*i/56 for i in range(56))]

def straight_end_disk3(y):
    # The unbent end is a flat disk in the y-z plane.
    return [iso(x1,y+r*cos(t),z0+r*sin(t)) for t in (2*pi*i/56 for i in range(56))]

def tube3(y):
    left, right = [], []
    for x,z,tx,tz in spine:
        # Project the two disk basis vectors. Their support points in the
        # direction perpendicular to the projected tangent define the silhouette.
        sx, sy = -h*tx, -d*tx+u*tz
        qy = sx*(-d) - sy*h
        qn = sx*(d*tz+u*tx) - sy*h*tz
        norm = hypot(qy,qn)
        for side,points in [(1,left),(-1,right)]:
            p = side*r*qn/norm
            points.append(iso(x-tz*p, y+side*r*qy/norm, z+tx*p))
    return left + right[::-1]

scale = .81
def profile(x,z):
    return 48+scale*x, 42+scale*z

side_a = [profile(x-tz*r,z+tx*r) for x,z,tx,tz in spine]
side_b = [profile(x+tz*r,z-tx*r) for x,z,tx,tz in spine]

def path(points, style, close=True):
    coords = ' -- '.join(f'({x:.4f},{y:.4f})' for x,y in points)
    return rf'\path[{style}] {coords}' + (' -- cycle;' if close else ';')

def radial(cx,cy,a0,a1):
    return [(cx+r*cos(t),cy+r*sin(t)) for t in
            (a0+(a1-a0)*i/28 for i in range(29))]

def define(name, lines):
    return '\\newcommand{\\'+name+'}{%\n  '+'\n  '.join(lines)+'\n}\n'

parts = []
constants = {
    'HostLength':length,'HostThickness':thickness,'HostDepth':depth,
    'BarCount':count,'BarLength':x1-x0,'BarSpacing':spacing,'BarDiameter':diameter,
    'StartX':x0,'EndX':x1,'StartY':y0,'StartZ':z0,'LastY':ys[-1],
    'TipZ':zt,'BendRadius':R,'UnbondedStart':unbonded_start,
    'UnbondedLength':unbonded_length,'OrthoScale':scale,
    'IsoHorizontal':h,'IsoDown':d,'IsoUp':u,
}
parts.extend(rf'\newcommand{{\{k}}}{{{v}}}' for k,v in constants.items())
view3 = []
for y in ys:
    view3.append(path(tube3(y),'civita/bar'))
    view3.append(path(yz_disk3(x0,y,zt),'civita/bar tip'))
    end_disk = yz_disk3(x1,y,zt) if bend_at_end else straight_end_disk3(y)
    view3.append(path(end_disk,'civita/bar tip'))
parts.append(define('BentViewThree',view3))
top = []
for y in ys:
    far_end = radial(x1,y,-pi/2,pi/2) if bend_at_end else [(x1,y-r),(x1,y+r)]
    perimeter = radial(x0,y,pi/2,1.5*pi)+far_end
    top.append(path([(48+scale*x,42+scale*q) for x,q in perimeter],'civita/bar'))
    top.append(path([(48+scale*x,42+scale*y) for x in [x0,x1]],'civita/centerline',False))
parts.append(define('BentViewTop',top))
side = [path(side_a+side_b[::-1],'civita/bar'),
        path([profile(x,z) for x,z,_,_ in spine],'civita/centerline',False)]
parts.append(define('BentViewSide',side))
end = []
for y in ys:
    perimeter = radial(y,z0,pi,2*pi)+[(y+r,zt),(y-r,zt)]
    end.append(path([(51+scale*q,44+scale*z) for q,z in perimeter],'civita/bar'))
    end.append(path([(51+scale*y,44+scale*z) for z in [z0,zt]],'civita/centerline',False))
    if not bend_at_end:
        disk = radial(y,z0,0,2*pi)
        end.append(path([(51+scale*q,44+scale*z) for q,z in disk],'civita/bar tip'))
parts.append(define('BentViewEnd',end))
output = 'bent_bar_paths.tex' if bend_at_end else 'single_bend_bar_paths.tex'
Path(__file__).with_name(output).write_text('\n'.join(parts)+'\n')
