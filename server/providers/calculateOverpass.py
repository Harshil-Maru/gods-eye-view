"""
ARGUS Satellite Overpass CLI Helper
Called directly by Node.js server or standalone CLI to compute overpasses
using the ORION Propagation Engine.
"""
import sys
import json
import os

# Ensure paths
SATELLITE_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
PROP_ENGINE = os.path.join(SATELLITE_ROOT, "propagation engine")

if SATELLITE_ROOT not in sys.path:
    sys.path.insert(0, SATELLITE_ROOT)
if PROP_ENGINE not in sys.path:
    sys.path.insert(0, PROP_ENGINE)

from api.routes import _resolve_tle_for_norad
from orion_propagation_engine.overpass import predict_overpass


def main():
    if len(sys.argv) < 4:
        print(json.dumps({"error": "Usage: python calculateOverpass.py <norad_id> <lat> <lon> [hours] [min_el]"}))
        sys.exit(1)

    try:
        norad_id = int(sys.argv[1])
        lat = float(sys.argv[2])
        lon = float(sys.argv[3])
        hours = float(sys.argv[4]) if len(sys.argv) > 4 else 48.0
        min_el = float(sys.argv[5]) if len(sys.argv) > 5 else 5.0

        tle1, tle2 = _resolve_tle_for_norad(norad_id)
        if not tle1 or not tle2:
            print(json.dumps({"error": f"TLE not found for satellite {norad_id}", "passes": [], "total_passes": 0}))
            return

        passes = predict_overpass(
            tle1, tle2,
            lat=lat, lon=lon,
            hours_ahead=hours,
            min_elevation_deg=min_el,
        )

        output = {
            "norad_id": norad_id,
            "latitude": lat,
            "longitude": lon,
            "hours_ahead": hours,
            "min_elevation_deg": min_el,
            "passes": passes,
            "total_passes": len(passes),
        }
        print(json.dumps(output))
    except Exception as e:
        print(json.dumps({"error": str(e), "passes": [], "total_passes": 0}))
        sys.exit(1)


if __name__ == "__main__":
    main()
