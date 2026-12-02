"""Write the FastAPI OpenAPI schema to stdout.

Run this from the backend directory so the generated contract is deterministic
and does not depend on a live API process:

    python scripts/dump_openapi.py > ../contracts/openapi.json
"""

from __future__ import annotations

import json
import sys
from pathlib import Path


def main() -> None:
    backend_root = Path(__file__).resolve().parents[1]
    sys.path.insert(0, str(backend_root))

    from app.main import app

    json.dump(app.openapi(), sys.stdout, indent=2)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
