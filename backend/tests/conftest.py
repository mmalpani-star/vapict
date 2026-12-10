import os
import tempfile

# Isolated data dir + offline news BEFORE the app is imported.
os.environ["VAPICT_DATA_DIR"] = tempfile.mkdtemp(prefix="vapict-test-")
os.environ["VAPICT_OFFLINE"] = "1"
