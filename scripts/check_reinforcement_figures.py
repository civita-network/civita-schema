"""Rebuild fixture-driven sources in isolation. No TeX installation required."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
TIKZ = Path("libraries/reinforcements/figures/tikz")
JOBS = {
    "single_straight_parameters.tex": "build_bar_paths.py --bend-location straight",
    "straight_layer_parameters.tex": "build_bar_paths.py --bend-location straight",
    "single_bend_bar_paths.tex": "build_bar_paths.py --bend-location start",
    "bent_bar_paths.tex": "build_bar_paths.py --bend-location both",
    "crosstie_set.tex": "build_crosstie_paths.py",
    "open_u_paths.tex": "build_open_u.py",
    "stirrup_paths.tex": "build_closed_stirrup.py",
}


def main():
    with tempfile.TemporaryDirectory() as work:
        source = Path(work) / TIKZ
        source.mkdir(parents=True)
        for script in (ROOT / TIKZ).glob("*.py"):
            shutil.copy(script, source)
        shutil.copytree(ROOT / "tests/fixtures", Path(work) / "tests/fixtures")
        for job in dict.fromkeys(JOBS.values()):
            subprocess.run([sys.executable, "-B", *job.split()], cwd=source, check=True)
        stale = [name for name in JOBS if (source / name).read_text(encoding="utf-8")
                 != (ROOT / TIKZ / name).read_text(encoding="utf-8")]
        if stale:
            raise SystemExit("Regenerate " + ", ".join(stale))
        print(f"Verified {len(JOBS)} reinforcement figure sources.")


if __name__ == "__main__":
    main()
