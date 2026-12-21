"""Runs HomeCore on a development computer with a throwaway database: python dev.py [port]"""
import os
import sys
import tempfile

os.environ['STATE_DIRECTORY'] = tempfile.mkdtemp()
import uvicorn

import homecore

homecore.system.health = lambda: {'temp_c': 0, 'memory_used_pct': 0, 'disk_free_gb': 0, 'uptime_s': 0}   # /proc exists on the Pi only
uvicorn.run(homecore.app, host='127.0.0.1', port=int(sys.argv[1]) if len(sys.argv) > 1 else 8000, log_level='warning')
