"""Read the same synthetic component records used by the validator tests."""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
FIXTURES = HERE.parents[3] / "tests" / "fixtures"


def example(name, **view):
    data = json.loads((FIXTURES / (name + ".json")).read_text(encoding="utf-8"))
    p = data["parameters"]
    # Fixed projections have a limited domain. Never silently mislabel a
    # changed orientation or profile with the original figure's annotations.
    for key, value in view.items():
        if p[key] != value:
            raise ValueError(f"{name}: update view and labels for {key}={p[key]}")
    return p


def macros(values):
    return "".join(rf"\newcommand{{\{k}}}{{{v:g}}}" + "\n" for k,v in values.items())


def stirrup_dimensions(p):
    """Coordinates for the shared 0.8 pt/mm orthographic annotations."""
    closed = p["profile"] == "closed_rectangular"
    x,y,z = (p["start_"+axis] for axis in "xyz")
    d,b = p["bar_nominal_diameter"], p["longitudinal_bar_nominal_diameter"]
    w = p["width"] if closed else p["base_width"]
    height = p["height"] if closed else p["leg_length"]
    pitch, count = p["piece_spacing"], p["piece_count"]
    first = 48+.8*x
    last = first+.8*(count-1)*pitch
    branch = last-(.4*d if closed else 0)
    half = .8*d if closed else .4*d
    bottom = 25+.8*(z-height/2 if closed else z)
    top = bottom+.8*height
    left,right = 48+.8*(y-w/2),48+.8*(y+w/2)
    radius = .4*(d+b)
    return macros(dict(PieceCount=count, FirstX=first, SecondX=first+.8*pitch,
        NearX=first-half, FarX=last+half, BranchX=branch, BranchLeft=branch-.4*d,
        BranchRight=branch+.4*d, LeftY=left, RightY=right, BottomZ=bottom,
        TopZ=top, AxisY=48+.8*y, AxisZ=25+.8*z, InnerLeft=left+radius,
        InnerRight=right-radius, CrownCenter=top-radius, BaseCenter=bottom+radius,
        HookR=radius, LongR=.4*b, OuterR=radius+.4*d, BarD=.8*d,
        TailRun=.8*p["hook_tail_length"], BarOneLeft=left+radius-.4*b,
        BarOneRight=left+radius+.4*b, BarTwoLeft=right-radius-.4*b,
        BarTwoRight=right-radius+.4*b))
